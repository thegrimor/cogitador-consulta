/**
 * Damage allocation across a defending unit made of different models (core rules 05.02.01, 05.03,
 * 05.04, 06.02 and 24.28). The defender declares a priority order of its groups for each weapon;
 * the rules (wounded models first, CHARACTERs last) apply on top. Two strategies are computed, the
 * best single order for the whole attack and the best order weapon by weapon, and the one that is
 * better for the defender is kept.
 *
 * Saves of one pool are resolved from the lowest die to the highest against the save of whichever
 * group is current, so the dice are walked face band by face band.
 */
import type { CombatModifiers } from '../types'
import { copyOutcome, weaponAttack, woundCount } from './mathhammer'
import { addMortals, type MortalPmf } from './mortals'
import type { WeaponAttack } from './mathhammer'
import { repeat } from './distribution'
import type { DamageDistribution, Packets, WeaponGroup } from './distribution'

export interface DefenderGroup {
  id: string
  label: string
  count: number
  T: number
  W: number
  Sv: string
  invSv: string
  invSvRangedOnly?: boolean
  character: boolean
  /** Counts for the unit's Toughness while alive (attached units use the bodyguard's). */
  bodyguard: boolean
  /** The squad's leader model (Nob, Sergeant...), as opposed to a CHARACTER. */
  boss?: boolean
  /** The defender keeps it until the other non-CHARACTER groups are gone. */
  last?: boolean
}

export interface AllocationWeapon extends WeaponGroup {
  /** [PRECISION] used: the attacker sends this weapon to a CHARACTER group first. */
  precision?: boolean
}

export interface GroupResult {
  id: string
  label: string
  count: number
  character: boolean
  /** A squad's leader model. */
  leader: boolean
  expectedKills: number
  pWiped: number
}

export interface AllocationResult extends DamageDistribution {
  groups: GroupResult[]
  /** Group ids in the order the defender chose for the first weapon. */
  order: string[]
  /** The order chosen for each weapon of the input (they may differ). */
  orders: string[][]
  /** The order for the mortal wounds that rules inflict after the attacks. */
  mortalOrder: string[]
}

export interface AllocationInput {
  weapons: AllocationWeapon[]
  groups: DefenderGroup[]
  /** Every modifier that applies to weapon `w` when its attacks are allocated to group `g`. */
  modsFor: (w: number, g: number) => CombatModifiers
  defenderKeywords?: string[]
  /** Mortal wounds inflicted by rules, after the attacks. */
  mortals?: MortalPmf | null
  /** A fixed order (group ids) instead of the best one. */
  order?: string[] | null
}

const NEGLIGIBLE = 1e-13
type Dist = Map<number, number>
const add = (d: Dist, k: number, p: number) => { if (p > NEGLIGIBLE) d.set(k, (d.get(k) ?? 0) + p) }

/** P(exactly k of n dice land in a band of probability q), k = 0..n. */
function binomial(n: number, q: number): number[] {
  if (q >= 1) return Array.from({ length: n + 1 }, (_, k) => (k === n ? 1 : 0))
  const out = [Math.pow(1 - q, n)]
  for (let k = 1; k <= n; k++) out[k] = (out[k - 1] * (n - k + 1) * q) / (k * (1 - q))
  return out
}

/** Lowest die that saves (7 = never). */
export function saveThreshold(pFail: number): number {
  return Math.round(pFail * 6) + 1
}

/** With more than three kinds of model only the first two places are searched (the ones that
 * matter); the rest keep the datasheet's order. */
export function legalOrders(groups: DefenderGroup[]): number[][] {
  const permute = (ids: number[]): number[][] => ids.length < 2 ? [ids]
    : ids.flatMap(i => permute(ids.filter(j => j !== i)).map(rest => [i, ...rest]))
  const all = groups.map((_, i) => i)
  const ranks = all.filter(i => !groups[i].character && !groups[i].last)
  const kept = all.filter(i => !groups[i].character && groups[i].last)
  const rank = ranks.length <= 3 ? permute(ranks)
    : ranks.flatMap(i => ranks.filter(j => j !== i).map(j => [i, j, ...ranks.filter(k => k !== i && k !== j)]))
  const chars = permute(all.filter(i => groups[i].character))
  return rank.flatMap(a => chars.map(b => [...a, ...kept, ...b]))
}

/** Work that does not depend on the order, shared by every order tried. */
interface Shared { attacks: Map<string, WeaponAttack>; packets: Map<string, Packets> }
const memo = <V>(map: Map<string, V>, key: string, make: () => V): V => {
  let v = map.get(key)
  if (v === undefined) map.set(key, v = make())
  return v
}

/**
 * The state of a defending unit and the rules that read it (which group takes the next wound, the
 * unit's Toughness...). Shared by the exact calculation and the dice simulation.
 * A unit state is the wounds lost by each group, in mixed radix.
 */
export function allocationContext(input: AllocationInput, shared: Shared = { attacks: new Map(), packets: new Map() }) {
  const { groups, weapons, modsFor, defenderKeywords = [] } = input
  const n = groups.length
  const cap = groups.map(g => g.count * g.W)
  const stride: number[] = []
  let states = 1
  for (let g = 0; g < n; g++) { stride[g] = states; states *= cap[g] + 1 }
  const lostOf = (s: number, g: number) => Math.floor(s / stride[g]) % (cap[g] + 1)
  const alive = (s: number, g: number) => lostOf(s, g) < cap[g]
  const wounded = (s: number, g: number) => alive(s, g) && lostOf(s, g) % groups[g].W > 0
  const total = groups.reduce((t, g) => t + g.count, 0)

  const current = (s: number, order: number[], first: number | null): number => {
    if (first !== null && alive(s, first)) return first
    for (const character of [false, true]) {
      const hurt = order.find(g => groups[g].character === character && wounded(s, g))
      if (hurt !== undefined) return hurt
      const next = order.find(g => groups[g].character === character && alive(s, g))
      if (next !== undefined) return next
    }
    return -1
  }
  const toughness = (s: number) => {
    const living = groups.map((_, g) => g).filter(g => alive(s, g))
    const guard = living.filter(g => groups[g].bodyguard)
    return Math.max(0, ...(guard.length ? guard : living).map(g => groups[g].T))
  }

  const profile = (g: number, T: number) => ({ ...groups[g], line: 0, name: '', M: '', Ld: '', OC: 0, baseSize: '', T }) as never
  const attackOn = (w: number, g: number, T: number): WeaponAttack => memo(shared.attacks, `${w}|${g}|${T}`, () => weaponAttack(
    weapons[w].weapon, profile(g, T), modsFor(w, g),
    { defenderKeywords, targetModels: total, extraAttacks: weapons[w].extraAttacks },
  ))

  const meanDealt = weapons.map((_, w) => groups.map((_, g) => {
    const a = attackOn(w, g, groups[g].T)
    return a.meanDealt(a.damage.base)
  }))
  const hardest = (w: number, g: number) => Math.max(...meanDealt.slice(w).map(row => row[g]))

  /** The CHARACTER the attacker picks with [PRECISION] (24.28): the living one closest to death. */
  const target = (s: number): number | null => {
    const left = (g: number) => cap[g] - lostOf(s, g)
    const living = groups.map((_, g) => g).filter(g => groups[g].character && alive(s, g))
    return living.length ? living.reduce((a, b) => (left(b) < left(a) ? b : a)) : null
  }

  return { n, cap, stride, states, total, lostOf, alive, current, toughness, attackOn, meanDealt, hardest, target }
}

function simulate(input: AllocationInput, candidates: number[][], shared: Shared): AllocationResult {
  const { groups, weapons, modsFor } = input
  const { n, cap, stride, states, total, lostOf, current, toughness, attackOn, hardest, target } =
    allocationContext(input, shared)

  // The full state also carries the unused "damage to 0" and damage re-rolls:
  // state + states * (token + 2 * rerolls).
  const tokens = weapons.some((_, w) => groups.some((_, g) => modsFor(w, g).zeroOneDamage)) ? 1 : 0
  let dist: Dist = new Map([[states * tokens, 1]])
  /** What the defender is left with, in the order they care about it. */
  const score = (d: Dist): number[] => {
    let characters = 0, dead = 0, lost = 0, mass = 0
    for (const [key, p] of d) {
      const s = key % states
      mass += p
      groups.forEach((g, i) => {
        const k = lostOf(s, i)
        lost += p * k
        dead += p * Math.floor(k / g.W)
        if (g.character) characters += p * Math.floor(k / g.W)
      })
    }
    return [characters / mass, dead / mass, lost / mass]
  }

  const chosen: number[][] = []
  /** The unit after weapon `w`, with the defender's groups in `order`. */
  const shoot = (entry: AllocationWeapon, w: number, order: number[]): Dist => {
    const precise = entry.precision && entry.weapon.isPrecision
    // Hit and wound rolls come before allocation: they use the unit's Toughness and are taken
    // against the group that would be current.
    const byClass = new Map<string, Dist>()
    for (const [key, p] of dist) {
      const s = key % states
      // Picked as the pool starts: if that model dies, the rest follows the defender's order.
      const first = precise ? target(s) : null
      const g = current(s, order, first)
      const cls = g < 0 ? 'dead' : `${toughness(s)}|${g}|${first ?? ''}`
      if (!byClass.has(cls)) byClass.set(cls, new Map())
      byClass.get(cls)!.set(key, p)
    }
    const next: Dist = new Map()
    for (const [cls, from] of byClass) {
      if (cls === 'dead') { for (const [k, p] of from) add(next, k, p); continue }
      const [T, g] = cls.split('|').map(Number)
      const picked = cls.split('|')[2]
      const first = picked === '' ? null : Number(picked)
      const lead = attackOn(w, g, T)
      const attacks = groups.map((_, i) => attackOn(w, i, T))
      // Saves come later: every wound is counted, apart those whose AP is better on some group.
      const separateCrits = attacks.some(x => x.pFailCrit !== x.pFailSave)
      const one = memo(shared.packets, `${w}|${T}|${g}`, () =>
        new Map(copyOutcome({ ...lead, pFailSave: 1, pFailCrit: 1, separateCrits }).packets
          .map(([a, b, p, c]) => [(c * 4096 + a) * 4096 + b, p])))
      const hasMortals = [...one.keys()].some(k => k % 4096 > 0)
      // Copy by copy is exact for one group; with several it would break lowest-to-highest
      // across the pool, so the re-rolls are pooled there.
      const copyByCopy = n === 1 && lead.rerollOneDamage && !hasMortals
      const rounds = copyByCopy ? entry.qty : 1
      const packets = copyByCopy ? one : memo(shared.packets, `${w}|${T}|${g}|all`, () => repeat(one, entry.qty))
      const rerolls = lead.rerollOneDamage ? (copyByCopy ? 1 : entry.qty) : 0
      let state = from
      for (let c = 0; c < rounds; c++) state = pool(state, packets, attacks, rerolls, w, order, first)
      for (const [k, p] of state) add(next, k, p)
    }
    return next
  }

  weapons.forEach((entry, w) => {
    chosen[w] = candidates[0]
    if (entry.qty < 1) return
    let best: Dist | null = null, bestScore: number[] = []
    for (const order of candidates) {
      const after = shoot(entry, w, order)
      const mine = score(after)
      if (best === null || compare(mine, bestScore) < 0) { best = after; bestScore = mine; chosen[w] = order }
    }
    dist = best!
  })

  let mortalOrder = candidates[0]
  let mortals = input.mortals ?? null
  weapons.forEach((entry, w) => {
    const g = Math.max(0, groups.findIndex(x => x.bodyguard))
    const a = entry.qty >= 1 ? attackOn(w, g, groups[g].T) : null
    if (a?.mortalPerWound) mortals = addMortals(mortals, woundCount(a, entry.qty))
  })
  if (mortals && weapons.length) {
    const one = { value: 1, p: 1, fresh: false }
    const T = (s: number) => toughness(s) || groups[0].T
    const attacks = groups.map((_, g): WeaponAttack => (
      { ...attackOn(0, g, T(0)), dealt: () => 1, damage: { rolls: [one], base: [one] }, damageAgain: [one], zeroOneDamage: null }))
    const packets: Packets = new Map(mortals)
    let best: Dist | null = null, bestScore: number[] = []
    for (const order of candidates) {
      const after = pool(dist, packets, attacks, 0, 0, order, null)
      const mine = score(after)
      if (best === null || compare(mine, bestScore) < 0) { best = after; bestScore = mine; mortalOrder = order }
    }
    dist = best!
  }

  /** One pool of wounds (normal dice not yet saved, mortal wounds) against the unit. */
  function pool(from: Dist, packets: Packets, attacks: WeaponAttack[], rerolls: number, w: number, order: number[], first: number | null): Dist {
    const block = states * 2
    const normal = attacks.map(a => saveThreshold(a.pFailSave))
    const critical = attacks.map(a => saveThreshold(a.pFailCrit))
    const cache = new Map<string, Array<[number, number]>>()

    /** Where one failed save (or mortal wound) takes a state. */
    const hit = (key: number, mortal: boolean): Array<[number, number]> => {
      const id = `${key}|${mortal ? 1 : 0}`
      let out = cache.get(id)
      if (out) return out
      const s = key % states
      const g = current(s, order, first)
      if (g < 0) { out = [[key, 1]]; cache.set(id, out); return out }
      const a = attacks[g]
      const fnp = mortal ? a.mortalFnp : a.fnp
      const W = groups[g].W
      const left = W - (lostOf(s, g) % W)
      const token = Math.floor(key / states) % 2
      const budget = Math.floor(key / block)
      const mode = a.zeroOneDamage
      const zeroFrom = mode === null ? null : mortal
        ? (mode === 'highestAny' ? hardest(w, g) - 1e-9 : null)
        : mode === 'firstSave' ? 0 : hardest(w, g) - 1e-9
      const pastFnp = (value: number) => {
        let row = [1]
        for (let i = 0; i < a.dealt(value); i++) {
          const more = new Array<number>(row.length + 1).fill(0)
          row.forEach((p, l) => { more[l] += p * fnp; more[l + 1] += p * (1 - fnp) })
          row = more
        }
        return row
      }
      const expected = (value: number) => pastFnp(value).reduce((t, p, l) => t + p * Math.min(l, left), 0)
      const worth = a.damage.base.reduce((t, r) => t + r.p * expected(r.value), 0)
      const to: Dist = new Map()
      const inflict = (value: number, weight: number, toBudget: number) => {
        if (token === 1 && zeroFrom !== null && a.dealt(value) >= zeroFrom) {
          add(to, s + block * toBudget, weight)
          return
        }
        pastFnp(value).forEach((p, l) => add(to, s + Math.min(l, left) * stride[g] + states * token + block * toBudget, weight * p))
      }
      for (const roll of a.damage.rolls) {
        if (budget > 0 && roll.fresh && expected(roll.value) < worth - 1e-12) {
          for (const again of a.damageAgain) inflict(again.value, roll.p * again.p, budget - 1)
        } else {
          inflict(roll.value, roll.p, budget)
        }
      }
      out = [...to]
      cache.set(id, out)
      return out
    }
    const step = (d: Dist, mortal: boolean): Dist => {
      const out: Dist = new Map()
      for (const [k, p] of d) for (const [to, q] of hit(k, mortal)) add(out, to, p * q)
      return out
    }

    /** Saves of `layers[r]` states with r dice left, from the lowest die up. */
    const saves = (layers: Dist[], thresholds: number[]): Dist => {
      const most = layers.length - 1
      const cuts = [...new Set([1, 7, ...thresholds.map(t => Math.max(2, Math.min(7, t)))])].sort((a, b) => a - b)
      for (let c = 0; c + 1 < cuts.length; c++) {
        const lo = cuts[c], hi = cuts[c + 1]
        const q = (hi - lo) / (7 - lo)
        const after: Dist[] = Array.from({ length: most + 1 }, () => new Map())
        for (let r = 0; r <= most; r++) {
          if (!layers[r].size) continue
          const ways = binomial(r, q)
          let d = layers[r]
          for (let k = 0; k <= r; k++) {
            if (ways[k] > NEGLIGIBLE) for (const [key, p] of d) add(after[r - k], key, p * ways[k])
            if (k === r) break
            // The current group decides whether this die saves.
            const out: Dist = new Map()
            for (const [key, p] of d) {
              const g = current(key % states, order, first)
              if (g >= 0 && lo < thresholds[g]) for (const [to, t] of hit(key, false)) add(out, to, p * t)
              else add(out, key, p)
            }
            d = out
          }
        }
        layers = after
      }
      return layers[0]
    }

    // Group the pools by what waits for later: mortal wounds and the dice with their own AP.
    const later = new Map<number, Array<[number, number]>>()
    for (const [k, p] of packets) {
      if (p < 1e-9) continue
      const id = Math.floor(k / 16777216) * 4096 + (k % 4096)
      if (!later.has(id)) later.set(id, [])
      later.get(id)!.push([Math.floor(k / 4096) % 4096, p])
    }
    const result: Dist = new Map()
    for (const [id, list] of later) {
      const crits = Math.floor(id / 4096), mortals = id % 4096
      const most = Math.max(...list.map(([d]) => d))
      const layers: Dist[] = Array.from({ length: most + 1 }, () => new Map())
      for (const [dice, p] of list) {
        for (const [k, q] of from) add(layers[dice], k + block * rerolls, p * q)
      }
      let d = saves(layers, normal)
      if (crits) d = saves(Array.from({ length: crits + 1 }, (_, r) => (r === crits ? d : new Map())), critical)
      for (let m = 0; m < mortals; m++) d = step(d, true)
      for (const [k, p] of d) add(result, k % block, p)
    }
    return result
  }

  const mass = [...dist.values()].reduce((t, p) => t + p, 0)
  const damage = new Array<number>(cap.reduce((t, c) => t + c, 0) + 1).fill(0)
  const kills = new Array<number>(total + 1).fill(0)
  const results: GroupResult[] = groups.map(g => ({
    id: g.id, label: g.label, count: g.count, character: g.character, leader: !!g.boss, expectedKills: 0, pWiped: 0,
  }))
  for (const [key, raw] of dist) {
    const p = raw / mass
    const s = key % states
    let lost = 0, dead = 0
    groups.forEach((g, i) => {
      const k = lostOf(s, i)
      lost += k
      dead += Math.floor(k / g.W)
      results[i].expectedKills += p * Math.floor(k / g.W)
      if (k === cap[i]) results[i].pWiped += p
    })
    damage[lost] += p
    kills[dead] += p
  }
  return {
    models: total,
    wounds: Math.max(...groups.map(g => g.W)),
    kills,
    damage,
    expectedKills: kills.reduce((t, p, k) => t + p * k, 0),
    expectedDamage: damage.reduce((t, p, d) => t + p * d, 0),
    pWipe: kills[total],
    pNoDamage: damage[0],
    groups: results,
    order: chosen[0]?.map(g => groups[g].id) ?? [],
    orders: chosen.map(o => o.map(g => groups[g].id)),
    mortalOrder: mortalOrder.map(g => groups[g].id),
  }
}

/** Negative when `a` is better for the defender: characters lost, then models, then wounds. */
function compare(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 1e-9) return a[i] - b[i]
  return 0
}

export function allocationDistribution(input: AllocationInput): AllocationResult {
  const groups = input.groups.map(g => ({ ...g, count: Math.max(1, g.count), W: Math.max(1, g.W) }))
  const data = { ...input, groups }
  const shared: Shared = { attacks: new Map(), packets: new Map() }
  const orders = legalOrders(groups)
  if (input.order) {
    const fixed = orders.find(o => o.length === input.order!.length && o.every((g, i) => groups[g].id === input.order![i]))
    if (fixed) return simulate(data, [fixed], shared)
  }
  const score = (r: AllocationResult) => [
    r.groups.reduce((t, g) => t + (g.character ? g.expectedKills : 0), 0), r.expectedKills, r.expectedDamage,
  ]
  let best = simulate(data, orders, shared)
  if (orders.length > 1) {
    for (const order of orders) {
      const r = simulate(data, [order], shared)
      if (compare(score(r), score(best)) < 0) best = r
    }
  }
  return best
}
