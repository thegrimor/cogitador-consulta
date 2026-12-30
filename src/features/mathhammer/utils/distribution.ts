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
import { copyOutcome, weaponAttack } from './mathhammer'
import type { AttackOptions, WeaponAttack } from './mathhammer'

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
type Packets = Map<number, number> // normal * 4096 + mortal

function convolve(x: Packets, y: Packets): Packets {
  const out: Packets = new Map()
  for (const [a, p] of x) for (const [b, q] of y) {
    const pq = p * q
    if (pq > NEGLIGIBLE) out.set(a + b, (out.get(a + b) ?? 0) + pq)
  }
  return out
}

/** Sum of `times` independent copies, by repeated squaring. */
function repeat(one: Packets, times: number): Packets {
  let out: Packets = new Map([[0, 1]])
  let power = one
  for (let t = times; t > 0; t = Math.floor(t / 2)) {
    if (t % 2) out = convolve(out, power)
    if (t > 1) power = convolve(power, power)
  }
  return out
}

/** Applies one failed save (or one mortal Devastating wound) to every defender state. States are
 * `[unused damage re-rolls][destroyed models * W + wounds lost on the current one]`. */
function packetStep(a: WeaponAttack, fnp: number, models: number, wounds: number, budgets: number) {
  const size = models * wounds + 1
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
      const budget = Math.floor(i / size), at = i % size
      if (at === size - 1) { to[i] += p; continue } // unit destroyed: the rest is lost
      const current = at % wounds
      const left = wounds - current
      const inflict = (value: number, weight: number, toBudget: number) => {
        const row = pastFnp(value)
        for (let l = 0; l < row.length; l++) {
          to[toBudget * size + at + Math.min(l, left)] += weight * row[l]
        }
      }
      for (const roll of a.damage.rolls) {
        if (budgets > 0 && budget > 0 && roll.fresh && expected(roll.value, left) < rerollWorth[left] - 1e-12) {
          for (const again of a.damage.base) inflict(again.value, p * roll.p * again.p, budget - 1)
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
  options: Omit<AttackOptions, 'extraAttacks' | 'targetModels'> = {},
): DamageDistribution {
  const M = Math.max(1, models)
  const W = Math.max(1, Number(defender.W) || 1)
  const size = M * W + 1
  let state: Float64Array = new Float64Array(size)
  state[0] = 1

  /** The defender's states after suffering `all` with `budgets` unused damage re-rolls. */
  function resolve(a: WeaponAttack, from: Float64Array, all: Packets, budgets: number): Float64Array<ArrayBuffer> {
    const start = new Float64Array(size * (budgets + 1))
    start.set(from, size * budgets)
    const normalStep = packetStep(a, a.fnp, M, W, budgets)
    const mortalStep = packetStep(a, a.mortalFnp, M, W, budgets)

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

    const out = new Float64Array(size)
    for (let i = 0; i < total.length; i++) out[i % size] += total[i]
    return out
  }

  for (const g of groups) {
    if (g.qty < 1) continue
    const a = weaponAttack(g.weapon, defender, g.mods, { ...options, targetModels: M, extraAttacks: g.extraAttacks })
    const one: Packets = new Map(copyOutcome(a).packets.map(([n, m, p]) => [n * 4096 + m, p]))

    // A single "re-roll one Damage roll" per copy. Copy by copy that is exact; with mortal wounds
    // (which wait for all the normal damage) the re-rolls stay pooled over the group.
    const hasMortals = [...one.keys()].some(k => k % 4096 > 0)
    if (a.rerollOneDamage && !hasMortals) {
      for (let c = 0; c < g.qty; c++) state = resolve(a, state, one, 1)
    } else {
      state = resolve(a, state, repeat(one, g.qty), a.rerollOneDamage ? g.qty : 0)
    }
  }

  // Pruned tails lose a negligible amount of probability; renormalise.
  const mass = state.reduce((s, p) => s + p, 0)
  const damage = Array.from(state, p => p / mass)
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
