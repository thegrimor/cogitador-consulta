/**
 * One throw of the attack, die by die: what the "Simular" screen shows. The rules are not written
 * again here: faces, thresholds and thresholds of re-rolls come from `weaponAttack`, and which
 * group takes each wound from `allocationContext`. `scripts/mathhammer/rollSimulation.test.mjs`
 * checks that many throws add up to the exact distribution.
 */
import { allocationContext, saveThreshold, type AllocationInput } from './allocation'
import type { AllocationRequest } from './allocationRequest'
import type { Face, WeaponAttack } from './mathhammer'

export type Rng = () => number

/** One die as it ended up. `from` = the face it showed before being re-rolled. */
export interface RolledDie {
  face: number
  result: Face
  from?: number
  /** Turned into an unmodified 6 by a rule. */
  changed?: boolean
}

export interface SaveRoll { face: number; saved: boolean; group: number; critical: boolean }

export interface DamageEvent {
  group: number
  /** Which model of the group (0-based). */
  model: number
  mortal: boolean
  /** Damage of the attack, after modifiers. */
  damage: number
  /** The Damage dice, when Damage is rolled. */
  dice: number[]
  /** What the Damage dice showed before being re-rolled (or turned into 6s). */
  diceFrom?: number[]
  /** Feel No Pain dice; one saves its wound on `fnpOn`+. */
  fnp: number[]
  fnpOn: number | null
  lost: number
  /** Damage left over once the model died. */
  wasted: number
  /** "Change the Damage of one attack to 0" used on this one. */
  zeroed: boolean
  killed: boolean
  /** Wounds the model has left. */
  left: number
}

export interface WeaponRoll {
  name: string
  copies: number
  attacks: number
  attackDice: number[]
  /** The same dice as first thrown, and which of them were re-rolled. */
  attackFirst: number[]
  attackRerolled: number[]
  /** Attacks with no Hit roll ([TORRENT]). */
  autoHits: number
  hits: RolledDie[]
  /** Extra hits from [SUSTAINED HITS]. */
  extraHits: number
  /** Critical hits that wounded without rolling ([LETHAL HITS]). */
  autoWounds: number
  wounds: RolledDie[]
  saves: SaveRoll[]
  damage: DamageEvent[]
  /** Critical wounds that became mortal wounds ([DEVASTATING WOUNDS]). */
  devastating: number
  /** Wounds of this weapon left with no model to take them. */
  unassigned: number
  /** What the hit and wound rolls needed, for the captions. */
  hitOn: number | null
  woundOn: number | null
}

export interface RollResult {
  weapons: WeaponRoll[]
  /** Mortal wounds from rules, after the attacks. */
  ruleMortals: DamageEvent[]
  /** Wounds lost by each group at the end. */
  lost: number[]
  kills: number
  totalLost: number
  /** What was never thrown or assigned because no model was left: weapons (copies), the entries
   *  they came in, and wounds. */
  skipped: { weapons: number; entries: number; wounds: number }
}

export interface RollInput extends AllocationRequest {
  /** The orders the exact calculation chose. */
  orders: string[][]
  mortalOrder: string[]
}

const d = (faces: number, rng: Rng) => 1 + Math.floor(rng() * faces)

/** "D6+6", "2D3", "4": the dice thrown and the flat bonus. */
function parseDice(expr: string): { count: number; faces: number; bonus: number } {
  const m = expr.trim().toUpperCase().match(/^(\d*)D(\d+)([+-]\d+)?$/)
  if (m) return { count: m[1] ? Number(m[1]) : 1, faces: Number(m[2]), bonus: m[3] ? Number(m[3]) : 0 }
  return { count: 0, faces: 0, bonus: Number.parseInt(expr, 10) || 0 }
}

function throwDice(expr: string, rng: Rng) {
  const { count, faces, bonus } = parseDice(expr)
  const dice = Array.from({ length: count }, () => d(faces, rng))
  return { dice, total: dice.reduce((s, x) => s + x, bonus), mean: count * (faces + 1) / 2 + bonus, faces, bonus }
}

const pick = (pmf: Iterable<[number, number]>, rng: Rng) => {
  let r = rng(), last = 0
  for (const [value, p] of pmf) { last = value; if ((r -= p) < 0) break }
  return last
}

/** The lowest face that is not a miss, for the captions. */
const needed = (faces: Face[]) => {
  const i = faces.findIndex(f => f !== 'miss')
  return i < 0 ? null : i + 1
}

/** A hit or wound die with its re-rolls and once-only changes. */
function rollDie(faces: Face[], rerollUpTo: number, once: { six: boolean; reroll: boolean }, rng: Rng): RolledDie {
  let face = d(6, rng), from: number | undefined
  if (faces[face - 1] === 'miss' && face <= rerollUpTo) { from = face; face = d(6, rng) }
  if (faces[face - 1] === 'miss') {
    if (once.six) { once.six = false; return { face: 6, result: 'crit', from: face, changed: true } }
    if (once.reroll && from === undefined) { once.reroll = false; from = face; face = d(6, rng) }
  }
  return { face, result: faces[face - 1], from }
}

/** The Damage roll of one attack, with the re-rolls the rules give to every die. */
function damageRoll(a: WeaponAttack, rng: Rng) {
  const { damage, rerollAllDamage, rerollDamageOf1 } = a.rolls
  const first = throwDice(damage, rng)
  if (first.dice.length && rerollAllDamage && first.total < first.mean) {
    return { ...throwDice(damage, rng), fresh: false, from: first.dice }
  }
  if (first.dice.length && !rerollAllDamage && rerollDamageOf1 && first.dice.includes(1)) {
    const dice = first.dice.map(x => (x === 1 ? d(first.faces, rng) : x))
    return { ...first, dice, total: dice.reduce((s, x) => s + x, first.bonus), fresh: false, from: first.dice }
  }
  return { ...first, fresh: true, from: undefined as number[] | undefined }
}

export function rollVolley(request: RollInput, rng: Rng = Math.random): RollResult {
  const groups = request.groups.map(g => ({ ...g, count: Math.max(1, g.count), W: Math.max(1, g.W) }))
  const input: AllocationInput = { ...request, groups, modsFor: (w, g) => request.mods[w][g] }
  const { n, cap, stride, lostOf, current, toughness, attackOn, hardest, target } = allocationContext(input)
  const indexes = (order: string[] | undefined) => {
    const out = (order ?? []).map(id => groups.findIndex(g => g.id === id)).filter(i => i >= 0)
    return out.length === n ? out : groups.map((_, i) => i)
  }

  let state = 0
  let zeroToken = request.weapons.some((_, w) => groups.some((_, g) => input.modsFor(w, g).zeroOneDamage))

  /** One failed save (or mortal wound) against whoever takes it now. */
  function inflict(
    attacks: WeaponAttack[], order: number[], first: number | null, mortal: boolean,
    budget: { rerolls: number }, zeroWeapon: number,
  ): DamageEvent | null {
    const g = current(state, order, first)
    if (g < 0) return null
    const a = attacks[g]
    const fnpChance = mortal ? a.mortalFnp : a.fnp
    const fnpOn = fnpChance > 0 ? 7 - Math.round(fnpChance * 6) : null
    const W = groups[g].W
    const before = lostOf(state, g)
    const left = W - (before % W)
    /** Wounds an attack of this Damage takes off the model on average. */
    const expected = (value: number) => {
      let row = [1]
      for (let i = 0; i < a.dealt(value); i++) {
        const more = new Array<number>(row.length + 1).fill(0)
        row.forEach((p, l) => { more[l] += p * fnpChance; more[l + 1] += p * (1 - fnpChance) })
        row = more
      }
      return row.reduce((s, p, l) => s + p * Math.min(l, left), 0)
    }
    let roll = damageRoll(a, rng)
    if (budget.rerolls > 0 && roll.fresh
      && expected(roll.total) < a.damage.base.reduce((s, r) => s + r.p * expected(r.value), 0) - 1e-12) {
      budget.rerolls--
      // A die turned into a 6, or else thrown again.
      const from = roll.dice
      roll = a.rolls.sixOneDamage
        ? { ...roll, dice: roll.dice.map(() => roll.faces), total: roll.bonus + roll.dice.length * roll.faces, fresh: false, from }
        : { ...throwDice(a.rolls.damage, rng), fresh: false, from }
    }
    const damage = a.dealt(roll.total)
    const event: DamageEvent = {
      group: g, model: Math.floor(before / W), mortal, damage, dice: roll.dice, diceFrom: roll.from, fnp: [], fnpOn,
      lost: 0, wasted: 0, zeroed: false, killed: false, left,
    }
    const mode = a.zeroOneDamage
    const zeroFrom = mode === null ? null : mortal
      ? (mode === 'highestAny' ? hardest(zeroWeapon, g) - 1e-9 : null)
      : mode === 'firstSave' ? 0 : hardest(zeroWeapon, g) - 1e-9
    if (zeroToken && zeroFrom !== null && damage >= zeroFrom) {
      zeroToken = false
      return { ...event, zeroed: true }
    }
    let used = 0
    for (; used < damage && event.lost < left; used++) {
      if (fnpOn === null) { event.lost++; continue }
      const face = d(6, rng)
      event.fnp.push(face)
      if (face < fnpOn) event.lost++
    }
    event.wasted = damage - used
    event.left = left - event.lost
    event.killed = event.left === 0
    state += event.lost * stride[g]
    return event
  }

  const weaponRolls: WeaponRoll[] = []
  const woundsByWeapon: number[] = request.weapons.map(() => 0)
  const skipped = { weapons: 0, entries: 0, wounds: 0 }

  request.weapons.forEach((entry, w) => {
    if (entry.qty < 1) return
    const order = indexes(request.orders[w])
    const first = entry.precision && entry.weapon.isPrecision ? target(state) : null
    const g = current(state, order, first)
    const out: WeaponRoll = {
      name: entry.weapon.name, copies: entry.qty, attacks: 0, attackDice: [], attackFirst: [], attackRerolled: [], autoHits: 0, hits: [], extraHits: 0,
      autoWounds: 0, wounds: [], saves: [], damage: [], devastating: 0, unassigned: 0, hitOn: null, woundOn: null,
    }
    if (g < 0) { skipped.weapons += entry.qty; skipped.entries++; return }
    const T = toughness(state)
    const lead = attackOn(w, g, T)
    const attacks = groups.map((_, i) => attackOn(w, i, T))
    const separateCrits = attacks.some(x => x.pFailCrit !== x.pFailSave)
    out.hitOn = lead.torrent ? null : needed(lead.hitFaces)
    out.woundOn = needed(lead.woundFaces)
    const canMortal = lead.devastating && (lead.woundDie.crit > 0 || lead.sixOneWound)
    // Same pooling as the exact calculation, which decides how "one Damage roll" re-rolls are shared.
    const copyByCopy = n === 1 && lead.rerollOneDamage && !canMortal

    let pool = { saves: 0, crits: 0, mortals: 0 }
    const saveAndDamage = (rerolls: number) => {
      const budget = { rerolls }
      for (const [count, critical] of [[pool.saves, false], [pool.crits, true]] as const) {
        // Lowest die first, against the save of whoever is current.
        const dice = Array.from({ length: count }, () => d(6, rng)).sort((x, y) => x - y)
        for (const [i, face] of dice.entries()) {
          const at = current(state, order, first)
          if (at < 0) { out.unassigned += dice.length - i; break }
          const saved = face >= saveThreshold(critical ? attacks[at].pFailCrit : attacks[at].pFailSave)
          out.saves.push({ face, saved, group: at, critical })
          if (saved) continue
          const event = inflict(attacks, order, first, false, budget, w)
          if (event) out.damage.push(event)
        }
      }
      for (let m = 0; m < pool.mortals; m++) {
        const event = inflict(attacks, order, first, true, budget, w)
        if (event) out.damage.push(event)
        else out.unassigned++
      }
      pool = { saves: 0, crits: 0, mortals: 0 }
    }

    const wound = (once: { six: boolean; reroll: boolean }) => {
      const die = rollDie(lead.woundFaces, lead.woundRerollUpTo, once, rng)
      out.wounds.push(die)
      if (die.result === 'miss') return
      woundsByWeapon[w]++
      if (die.result === 'crit' && lead.devastating) { pool.mortals++; out.devastating++ }
      else if (die.result === 'crit' && separateCrits) pool.crits++
      else pool.saves++
    }

    for (let copy = 0; copy < entry.qty; copy++) {
      const { rolls } = lead
      let thrown = throwDice(rolls.attacks, rng)
      const firstDice = thrown.dice
      const again = rolls.rerollAttacks && thrown.dice.length > 0 && thrown.total < thrown.mean
      if (again) {
        thrown = throwDice(rolls.attacks, rng)
        out.attackRerolled.push(...thrown.dice.map((_, i) => out.attackDice.length + i))
      }
      const extra = rolls.extraAttacks ? throwDice(rolls.extraAttacks, rng) : null
      const own = Math.max(rolls.attacksMod < 0 ? 1 : 0, Math.round(thrown.total + (extra?.total ?? 0) + rolls.attacksMod))
      const count = Math.max(0, own + lead.blastBonus + lead.cleaveBonus)
      out.attackDice.push(...thrown.dice, ...(extra?.dice ?? []))
      out.attackFirst.push(...(again ? firstDice : thrown.dice), ...(extra?.dice ?? []))
      out.attacks += count

      const onceHit = { six: lead.sixOneHit, reroll: lead.rerollOneHit }
      const onceWound = { six: lead.sixOneWound, reroll: lead.rerollOneWound }
      for (let i = 0; i < count; i++) {
        let critical = false
        if (lead.torrent) out.autoHits++
        else {
          const die = rollDie(lead.hitFaces, lead.hitRerollUpTo, onceHit, rng)
          out.hits.push(die)
          if (die.result === 'miss') continue
          critical = die.result === 'crit'
        }
        if (critical && lead.autoWound) { out.autoWounds++; woundsByWeapon[w]++; pool.saves++ }
        else wound(onceWound)
        if (critical) {
          const more = lead.sustainedPmf.length > 1
            ? pick(lead.sustainedPmf.map(r => [r.value, r.p] as [number, number]), rng)
            : lead.sustainedPmf[0].value
          out.extraHits += more
          for (let x = 0; x < more; x++) wound(onceWound)
        }
      }
      if (copyByCopy) saveAndDamage(1)
    }
    if (!copyByCopy) saveAndDamage(lead.rerollOneDamage ? entry.qty : 0)
    skipped.wounds += out.unassigned
    weaponRolls.push(out)
  })

  // Mortal wounds from rules, after the attacks. "1 mortal wound per successful wound" counts the
  // wounds actually rolled here (the exact figure treats them as a roll of their own).
  const ruleMortals: DamageEvent[] = []
  if (request.weapons.length) {
    const guard = Math.max(0, groups.findIndex(x => x.bodyguard))
    let count = request.mortals?.length ? pick(request.mortals, rng) : 0
    request.weapons.forEach((entry, w) => {
      if (entry.qty >= 1 && attackOn(w, guard, groups[guard].T).mortalPerWound) count += woundsByWeapon[w]
    })
    const order = indexes(request.mortalOrder)
    for (let i = 0; i < count; i++) {
      const T = toughness(state) || groups[0].T
      const attacks = groups.map((_, g): WeaponAttack => {
        const a = attackOn(0, g, T)
        return {
          ...a, dealt: () => 1, zeroOneDamage: null,
          rolls: { ...a.rolls, damage: '1', rerollAllDamage: false, rerollDamageOf1: false },
        }
      })
      const event = inflict(attacks, order, null, true, { rerolls: 0 }, 0)
      if (!event) { skipped.wounds += count - i; break }
      ruleMortals.push(event)
    }
  }

  const lost = groups.map((_, i) => lostOf(state, i))
  const kills = groups.reduce((s, g, i) => s + Math.floor(Math.min(cap[i], lost[i]) / g.W), 0)
  return { weapons: weaponRolls, ruleMortals, lost, kills, totalLost: lost.reduce((s, x) => s + x, 0), skipped }
}
