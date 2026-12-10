import type { Datasheet, Enhancement, PointsCost, RosterEntry, RosterList, WargearCost } from '@/types'
import {
  DEATHWATCH_ALLY_POINTS_CAP, DEATHWATCH_SUPPORT_DETACHMENT_ID, isDeathwatchAlly,
} from '@/core/constants/allies'
import { resolveRosterTotalPoints } from '@/core/utils/roster'

type RosterShape = Pick<RosterList, 'factionId' | 'detachmentIds' | 'entries'>

function allyEntries(roster: RosterShape, byId: Map<string, Datasheet>): RosterEntry[] {
  return roster.entries.filter(e => {
    const ds = byId.get(e.datasheetId)
    return !!ds && isDeathwatchAlly(ds, roster.factionId)
  })
}

/** Points the roster's allied Deathwatch units add up to (base + wargear + enhancement).
 *  Only Deathwatch datasheets count: a Marine character attached to a Kill Team does not. */
export function resolveDeathwatchAllyPoints(
  roster: RosterShape,
  datasheets: Datasheet[],
  pointsCostMap: Record<string, PointsCost[]>,
  wargearCostMap: Record<string, WargearCost[]>,
  enhancements: Enhancement[],
): number {
  const byId = new Map(datasheets.map(d => [d.id, d]))
  // Tier pricing counts copies of one datasheet, so it is unaffected by dropping the others.
  const entries = allyEntries(roster, byId)
  return resolveRosterTotalPoints(
    { ...roster, entries } as RosterList, datasheets, pointsCostMap, wargearCostMap, enhancements,
  )
}

/** Whether `entry` is, or is attached to, an allied Kill Team: such a unit can only take
 *  Enhancements from Deathwatch Support. */
export function isKillTeamAllyEntry(
  entry: RosterEntry,
  entries: RosterEntry[],
  byId: Map<string, Datasheet>,
  rosterFactionId: string,
): boolean {
  const isKillTeam = (candidate: RosterEntry | undefined) => {
    const ds = candidate && byId.get(candidate.datasheetId)
    // A Kill Team is always a Deathwatch datasheet, so the ally check also covers the army.
    return !!ds && isDeathwatchAlly(ds, rosterFactionId) && ds.keywords.some(k => k.toUpperCase() === 'KILL TEAM')
  }
  return isKillTeam(entry) || isKillTeam(entries.find(e => e.id === entry.attachedToEntryId))
}

/** What breaks the Deathwatch ally rules in this roster, as messages for the player. */
export function deathwatchAllyProblems(
  roster: RosterShape,
  datasheets: Datasheet[],
  pointsCostMap: Record<string, PointsCost[]>,
  wargearCostMap: Record<string, WargearCost[]>,
  enhancements: Enhancement[],
): string[] {
  const byId = new Map(datasheets.map(d => [d.id, d]))
  if (allyEntries(roster, byId).length === 0) return []

  const problems: string[] = []
  if (!roster.detachmentIds.includes(DEATHWATCH_SUPPORT_DETACHMENT_ID)) {
    problems.push('Las unidades Deathwatch necesitan el destacamento Deathwatch Support.')
  }
  const points = resolveDeathwatchAllyPoints(roster, datasheets, pointsCostMap, wargearCostMap, enhancements)
  if (points > DEATHWATCH_ALLY_POINTS_CAP) {
    problems.push(`Aliados Deathwatch: ${points} / ${DEATHWATCH_ALLY_POINTS_CAP} pts.`)
  }
  for (const entry of roster.entries) {
    const enhancement = enhancements.find(e => e.id === entry.enhancementId)
    if (!enhancement || enhancement.detachmentId === DEATHWATCH_SUPPORT_DETACHMENT_ID) continue
    if (!isKillTeamAllyEntry(entry, roster.entries, byId, roster.factionId)) continue
    problems.push(
      `${byId.get(entry.datasheetId)?.name}: una unidad Kill Team solo puede llevar mejoras de Deathwatch Support (quita ${enhancement.name}).`,
    )
  }
  return problems
}
