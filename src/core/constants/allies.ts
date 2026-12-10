import { parentFactionOf } from '@/core/constants/factionFamily'

/** Agents of the Imperium are allies any Imperium roster can take. The other kind of ally is the
 *  Deathwatch, further down, which needs a detachment. */
export const ALLY_FACTION_ID = 'imperial-agents'

/** The `deathwatch-support` detachment lets a Space Marines army (or a chapter's) field
 *  Deathwatch units, up to a points cap. A Deathwatch army fields them natively. */
export const DEATHWATCH_FACTION_ID = 'deathwatch'
export const DEATHWATCH_SUPPORT_DETACHMENT_ID = 'deathwatch-support'
export const DEATHWATCH_ALLY_POINTS_CAP = 500

export function canHostDeathwatchAllies(factionId: string): boolean {
  if (factionId === DEATHWATCH_FACTION_ID) return false
  return factionId === 'space-marines' || parentFactionOf(factionId) === 'space-marines'
}

/** Whether `datasheet` is a Deathwatch unit that is an ally in a roster of `rosterFactionId`. */
export function isDeathwatchAlly(datasheet: { factionId: string }, rosterFactionId: string): boolean {
  return datasheet.factionId === DEATHWATCH_FACTION_ID && canHostDeathwatchAllies(rosterFactionId)
}

// Keyed by the slug id from public/data/catalog/factions.json (also RosterList.factionId),
// NOT src/themes/themes.ts's `faction` field — that one holds GW short codes ("SM", "AoI")
// and is only a display label for ThemePicker, so matching a factionId against it silently
// never hits. Deriving this from THEMES was exactly that bug: `canTakeAllies` was always
// false and the allied-Agents picker never rendered for any faction. Mirrors the 13 themes
// grouped as `imperium` in themes.ts; Adeptus Titanicus is deliberately out (grouped
// `otros`, and it fields no Agents).
const IMPERIUM_FACTION_IDS = new Set([
  'adepta-sororitas',
  'adeptus-custodes',
  'adeptus-mechanicus',
  'astra-militarum',
  'black-templars',
  'blood-angels',
  'dark-angels',
  'deathwatch',
  'grey-knights',
  'imperial-agents',
  'imperial-knights',
  'space-marines',
  'space-wolves',
])

export function canTakeImperialAgents(factionId: string): boolean {
  return factionId !== ALLY_FACTION_ID && IMPERIUM_FACTION_IDS.has(factionId)
}
