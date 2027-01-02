/** The mortal wounds that active rules inflict apart from the attacks, as a distribution. */
import type { Datasheet, MortalWounds } from '@/types'
import type { ModifierRule } from '../types'
import { dicePmf } from './mathhammer'

/** `[mortal wounds, probability]`, adding up to 1. */
export type MortalPmf = [number, number][]

function add(x: Map<number, number>, y: Map<number, number>, max = Infinity): Map<number, number> {
  const out = new Map<number, number>()
  for (const [a, p] of x) for (const [b, q] of y) {
    const n = Math.min(max, a + b)
    out.set(n, (out.get(n) ?? 0) + p * q)
  }
  return out
}

function oneDie(table: MortalWounds['table']): Map<number, number> {
  const out = new Map<number, number>()
  for (let roll = 1; roll <= 6; roll++) {
    const entry = [...table].reverse().find(([min]) => roll >= min)
    const values: Iterable<[number, number]> = entry ? dicePmf(entry[1]) : [[0, 1]]
    for (const [v, p] of values) out.set(v, (out.get(v) ?? 0) + p / 6)
  }
  return out
}

/** Models in the attacking unit: its smallest size, or more when more copies of a weapon are fired. */
export function unitModels(unit: Datasheet | null, copies: number[]): number {
  if (!unit) return 1
  return Math.max(unit.modelCountMin, Math.min(unit.modelCountMax, Math.max(0, ...copies)))
}

/** null when no active rule inflicts any. */
export function mortalWounds(
  activeIds: string[], rules: ModifierRule[], models: number, targetModels: number,
): MortalPmf | null {
  let total = new Map([[0, 1]])
  let any = false
  for (const id of new Set(activeIds)) {
    const m = rules.find(r => r.id === id)?.mortals
    if (!m) continue
    any = true
    const dice = m.rolls === 'models' ? models : m.rolls === 'targetModels' ? targetModels : m.rolls
    const die = oneDie(m.table)
    let own = new Map([[0, 1]])
    for (let i = 0; i < dice; i++) own = add(own, die, m.max)
    total = add(total, own)
  }
  return any ? [...total] : null
}

/** Two independent sources of mortal wounds, together. */
export function addMortals(a: MortalPmf | null, b: MortalPmf): MortalPmf {
  if (!a) return b
  const out = new Map<number, number>()
  for (const [x, px] of a) for (const [y, py] of b) out.set(x + y, (out.get(x + y) ?? 0) + px * py)
  return [...out]
}
