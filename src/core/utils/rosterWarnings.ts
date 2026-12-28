import type { Datasheet, RosterList } from '@/types'
import { attachmentKind, resolveWarlord } from '@/core/utils/roster'

/** Things the player probably still has to sort out before playing this list. Advisory only:
 *  nothing here blocks an edit, a save or an export. A new check goes here. */
export function rosterWarnings(
  roster: Pick<RosterList, 'factionId' | 'entries'>,
  datasheetById: Map<string, Datasheet>,
): string[] {
  if (roster.entries.length === 0) return []

  const warnings: string[] = []
  if (resolveWarlord(roster.entries, datasheetById, roster.factionId).warlordId === null) {
    warnings.push('La lista no tiene Warlord.')
  }

  const ids = new Set(roster.entries.map(e => e.id))
  const loose = new Map<string, number>()
  for (const entry of roster.entries) {
    const datasheet = datasheetById.get(entry.datasheetId)
    if (!datasheet || attachmentKind(datasheet) !== 'support') continue
    if (entry.attachedToEntryId && ids.has(entry.attachedToEntryId)) continue
    loose.set(datasheet.name, (loose.get(datasheet.name) ?? 0) + 1)
  }
  for (const [name, count] of loose) {
    warnings.push(`${name}${count > 1 ? ` (×${count})` : ''}: apoyo sin unir a ninguna unidad.`)
  }
  return warnings
}
