/** The screens of one simulation, in order. */
import type { RollResult } from '../../utils/rollSimulation'

export type Stage = 'attacks' | 'hit' | 'wound' | 'save' | 'damage'
export type Frame =
  /** `weapon` -1 = the mortal wounds from rules. `upto` = damage events shown so far. */
  /** `again` = the dice of that roll being thrown a second time. */
  | { stage: Stage; weapon: number; upto: number; again?: boolean }
  | { stage: 'summary' }

/** Most screens the damage of one weapon takes: a big volley shows several attacks per step. */
const MAX_DAMAGE_STEPS = 5

function damageSteps(weapon: number, events: number): Frame[] {
  const size = Math.max(1, Math.ceil(events / MAX_DAMAGE_STEPS))
  const out: Frame[] = []
  for (let upto = size; upto < events + size; upto += size) out.push({ stage: 'damage', weapon, upto: Math.min(upto, events) })
  return out
}

export function buildFrames(result: RollResult): Frame[] {
  const frames: Frame[] = result.weapons.flatMap((w, i) => {
    const out: Frame[] = [{ stage: 'attacks', weapon: i, upto: 0 }]
    const again = (stage: Stage) => out.push({ stage, weapon: i, upto: 0, again: true })
    if (w.attackRerolled.length) again('attacks')
    if (w.hits.length) out.push({ stage: 'hit', weapon: i, upto: 0 })
    if (w.hits.some(x => x.from !== undefined)) again('hit')
    if (w.wounds.length) out.push({ stage: 'wound', weapon: i, upto: 0 })
    if (w.wounds.some(x => x.from !== undefined)) again('wound')
    if (w.saves.length) out.push({ stage: 'save', weapon: i, upto: 0 })
    return [...out, ...damageSteps(i, w.damage.length)]
  })
  return [...frames, ...damageSteps(-1, result.ruleMortals.length), { stage: 'summary' }]
}
