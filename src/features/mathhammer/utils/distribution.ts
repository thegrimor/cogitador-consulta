/**
 * What the defending unit actually loses: an exact distribution over (models destroyed, wounds
 * lost by the model being damaged), walking the weapons in the order given.
 *
 * Rules used: excess damage of an attack is lost and the wounded model keeps taking damage
 * (assumption: core-rules.json does not spell either out); Devastating Wounds are inflicted after
 * the normal damage of those attacks and reach one model each (WA009).
 */
import type { ModelProfile, Weapon } from '@/types'
import type { CombatModifiers } from '../types'
import { copyOutcome, weaponAttack, woundCount } from './mathhammer'
import type { AttackOptions, WeaponAttack } from './mathhammer'
import { addMortals, type MortalPmf } from './mortals'

export interface WeaponGroup {
  weapon: Weapon
  mods: CombatModifiers
  /** Copies of the weapon in the attacking unit. */
  qty: number
  extraAttacks?: string
}

export interface DamageDistribution {
  models: number
  wounds: number
  /** P(exactly k models destroyed), k = 0..models. */
  kills: number[]
  /** P(exactly k wounds lost by the unit), k = 0..models × wounds. */
  damage: number[]
  expectedKills: number
  /** Wounds the unit loses on average (overkill already discarded). */
  expectedDamage: number
  pWipe: number
  pNoDamage: number
}

const NEGLIGIBLE = 1e-13
export type Packets = Map<number, number> // normal * 4096 + mortal

function convolve(x: Packets, y: Packets): Packets {
  const out: Packets = new Map()
  for (const [a, p] of x) for (const [b, q] of y) {
    const pq = p * q
    if (pq > NEGLIGIBLE) out.set(a + b, (out.get(a + b) ?? 0) + pq)
  }
  return out
}

/** Sum of `times` independent copies, by repeated squaring. */
export function repeat(one: Packets, times: number): Packets {
  let out: Packets = new Map([[0, 1]])
  let power = one
  for (let t = times; t > 0; t = Math.floor(t / 2)) {
    if (t % 2) out = convolve(out, power)
    if (t > 1) power = convolve(power, power)
  }
  return out
}

/** Applies one failed save (or one mortal Devastating wound) to every defender state. States are
 * `[unused damage re-rolls][unused "damage to 0"][destroyed models * W + wounds lost on the current one]`,
 * the middle one only when `tokens` is 2. `zeroFrom`: the least damage worth zeroing here, or null. */
function packetStep(a: WeaponAttack, fnp: number, models: number, wounds: number, budgets: number,
  tokens: number, zeroFrom: number | null) {
  const size = models * wounds + 1
  const block = size * tokens
  // lost[v][l]: P(a damage result of `v` gets `l` wounds past Feel No Pain)
  const lost = new Map<number, number[]>()
  const pastFnp = (value: number) => {
    let row = lost.get(value)
    if (!row) {
      row = [1]
      for (let i = 0; i < a.dealt(value); i++) {
        const next = new Array<number>(row.length + 1).fill(0)
        row.forEach((p, l) => { next[l] += p * fnp; next[l + 1] += p * (1 - fnp) })
        row = next
      }
      lost.set(value, row)
    }
    return row
  }
  const expected = (value: number, left: number) =>
    pastFnp(value).reduce((s, p, l) => s + p * Math.min(l, left), 0)
  const rerollWorth: number[] = []
  for (let left = 1; left <= wounds; left++) {
    rerollWorth[left] = a.damage.base.reduce((s, r) => s + r.p * expected(r.value, left), 0)
  }

  return (from: Float64Array): Float64Array => {
    const to = new Float64Array(from.length)
    for (let i = 0; i < from.length; i++) {
      const p = from[i]
      if (p <= NEGLIGIBLE) continue
      const budget = Math.floor(i / block), token = Math.floor(i / size) % tokens, at = i % size
      if (at === size - 1) { to[i] += p; continue } // unit destroyed: the rest is lost
      const current = at % wounds
      const left = wounds - current
      const inflict = (value: number, weight: number, toBudget: number) => {
        if (token === 1 && zeroFrom !== null && a.dealt(value) >= zeroFrom) {
          to[toBudget * block + at] += weight
          return
        }
        const row = pastFnp(value)
        for (let l = 0; l < row.length; l++) {
          to[toBudget * block + token * size + at + Math.min(l, left)] += weight * row[l]
        }
      }
      for (const roll of a.damage.rolls) {
        if (budgets > 0 && budget > 0 && roll.fresh && expected(roll.value, left) < rerollWorth[left] - 1e-12) {
          for (const again of a.damageAgain) inflict(again.value, p * roll.p * again.p, budget - 1)
        } else {
          inflict(roll.value, p * roll.p, budget)
        }
      }
    }
    return to
  }
}

export function damageDistribution(
  groups: WeaponGroup[],
  defender: ModelProfile,
  models: number,
  options: Omit<AttackOptions, 'extraAttacks' | 'targetModels'> & { mortals?: MortalPmf | null } = {},
): DamageDistribution {
  const M = Math.max(1, models)
  const W = Math.max(1, Number(defender.W) || 1)
  const size = M * W + 1
  const attacks = groups.filter(g => g.qty >= 1).map(g => ({
    g, a: weaponAttack(g.weapon, defender, g.mods, { ...options, targetModels: M, extraAttacks: g.extraAttacks }),
  }))
  // "Change the Damage of one attack to 0": kept until a failed save of the hardest-hitting weapon
  // still to come. Exact for fixed Damage; with dice it goes on an average roll or better.
  const tokens = attacks.some(x => x.a.zeroOneDamage) ? 2 : 1
  const hardest = attacks.map(x => x.a.meanDealt(x.a.damage.base))
  for (let i = hardest.length - 2; i >= 0; i--) hardest[i] = Math.max(hardest[i], hardest[i + 1])
  let state: Float64Array = new Float64Array(size * tokens)
  state[(tokens - 1) * size] = 1

  /** The defender's states after suffering `all` with `budgets` unused damage re-rolls. */
  function resolve(a: WeaponAttack, from: Float64Array, all: Packets, budgets: number, hard: number): Float64Array<ArrayBuffer> {
    const block = size * tokens
    const start = new Float64Array(block * (budgets + 1))
    start.set(from, block * budgets)
    // A forced "first failed save" takes anything; mortal wounds have no save to fail.
    const mode = a.zeroOneDamage
    const onSave = mode === null ? null : mode === 'firstSave' ? 0 : hard - 1e-9
    const normalStep = packetStep(a, a.fnp, M, W, budgets, tokens, onSave)
    const mortalStep = packetStep(a, a.mortalFnp, M, W, budgets, tokens, mode === 'highestAny' ? onSave : null)

    // All normal damage first, then the mortal wounds: result = Σ P(n,m) · mortal^m(normal^n(start)).
    let maxNormal = 0, maxMortal = 0
    for (const k of all.keys()) {
      maxNormal = Math.max(maxNormal, Math.floor(k / 4096))
      maxMortal = Math.max(maxMortal, k % 4096)
    }
    const byMortal = Array.from({ length: maxMortal + 1 }, () => new Float64Array(start.length))
    let afterNormal: Float64Array = start
    for (let n = 0; n <= maxNormal; n++) {
      for (let m = 0; m <= maxMortal; m++) {
        const p = all.get(n * 4096 + m)
        if (p) for (let i = 0; i < start.length; i++) byMortal[m][i] += p * afterNormal[i]
      }
      if (n < maxNormal) afterNormal = normalStep(afterNormal)
    }
    let total: Float64Array = byMortal[maxMortal]
    for (let m = maxMortal - 1; m >= 0; m--) {
      total = mortalStep(total)
      for (let i = 0; i < total.length; i++) total[i] += byMortal[m][i]
    }

    const out = new Float64Array(block)
    for (let i = 0; i < total.length; i++) out[i % block] += total[i]
    return out
  }

  for (const [index, { g, a }] of attacks.entries()) {
    const one: Packets = new Map(copyOutcome(a).packets.map(([n, m, p]) => [n * 4096 + m, p]))

    // A single "re-roll one Damage roll" per copy. Copy by copy that is exact; with mortal wounds
    // (which wait for all the normal damage) the re-rolls stay pooled over the group.
    const hasMortals = [...one.keys()].some(k => k % 4096 > 0)
    if (a.rerollOneDamage && !hasMortals) {
      for (let c = 0; c < g.qty; c++) state = resolve(a, state, one, 1, hardest[index])
    } else {
      state = resolve(a, state, repeat(one, g.qty), a.rerollOneDamage ? g.qty : 0, hardest[index])
    }
  }

  // Mortal wounds from rules, after the attacks. Each is one point of damage and carries over.
  // "1 mortal wound per successful wound" is counted apart from what those wounds do.
  let mortals = options.mortals ?? null
  for (const { g, a } of attacks) if (a.mortalPerWound) mortals = addMortals(mortals, woundCount(a, g.qty))
  if (mortals && attacks.length) {
    const one = { value: 1, p: 1, fresh: false }
    const single: WeaponAttack = { ...attacks[0].a, dealt: () => 1, damage: { rolls: [one], base: [one] }, zeroOneDamage: null }
    state = resolve(single, state, new Map(mortals), 0, 0)
  }

  // Pruned tails lose a negligible amount of probability; renormalise.
  const mass = state.reduce((s, p) => s + p, 0)
  const damage = new Array<number>(size).fill(0)
  state.forEach((p, i) => { damage[i % size] += p / mass })
  const kills = new Array<number>(M + 1).fill(0)
  damage.forEach((p, i) => { kills[Math.floor(i / W)] += p })
  return {
    models: M,
    wounds: W,
    kills,
    damage,
    expectedKills: kills.reduce((s, p, k) => s + p * k, 0),
    expectedDamage: damage.reduce((s, p, d) => s + p * d, 0),
    pWipe: kills[M],
    pNoDamage: damage[0],
  }
}
