import type { GameData, Datasheet, Stratagem, Enhancement } from '@/types'
import type { PanelSelection } from '../types'
import { ENHANCEMENT_ATTACHMENTS } from '@/core/constants/enhancementAttachments'
import { datasheetBelongsToFaction } from '@/core/constants/factionFamily'
import { isBarredFromEnhancements, canBearUnmappedEnhancement } from '@/core/utils/roster'

// Qué personajes, estratagemas y mejoras puede usar una selección. Funciones puras: las usan el
// panel de Mathhammer (usePanelState) y el chat del backend.

export function charactersFor(
  gameData: GameData,
  selectedUnit: Datasheet | null,
  detachmentIds: string[],
  rosterIds: string[] | null,
): { datasheet: Datasheet; viaEnhancement: boolean }[] {
  if (!selectedUnit) return []
  const factionId = selectedUnit.factionId
  const unitId = selectedUnit.id
  const leaderIds = new Set(
    Object.entries(gameData.leaderMap)
      .filter(([, followerIds]) => followerIds.includes(unitId))
      .map(([leaderId]) => leaderId)
  )
  // Enhancements that unlock attaching to this unit, only if the detachment granting
  // them is actually selected — collect which datasheets are eligible to take one.
  const enhancementLeaderIds = new Set<string>()
  for (const e of gameData.enhancements) {
    if (!detachmentIds.includes(e.detachmentId)) continue
    if (!(ENHANCEMENT_ATTACHMENTS[e.id] ?? []).includes(unitId)) continue
    for (const [dsId, enhIds] of Object.entries(gameData.datasheetEnhancements)) {
      if (enhIds.includes(e.id)) enhancementLeaderIds.add(dsId)
    }
  }
  return [...new Set([...leaderIds, ...enhancementLeaderIds])]
    .map(id => gameData.datasheets.find(ds => ds.id === id && datasheetBelongsToFaction(ds, factionId)))
    .filter((ds): ds is Datasheet => ds !== undefined)
    .filter(ds => rosterIds === null || rosterIds.includes(ds.id))
    .map(ds => ({ datasheet: ds, viaEnhancement: !leaderIds.has(ds.id) }))
    .sort((a, b) => a.datasheet.name.localeCompare(b.datasheet.name))
}

export function stratagemsFor(gameData: GameData, selectedUnit: Datasheet | null, detachmentIds: string[]): Stratagem[] {
  if (!selectedUnit) return []
  const unitStratIds = new Set(gameData.datasheetStratagems[selectedUnit.id] ?? [])
  return gameData.stratagems
    .filter(s =>
      unitStratIds.has(s.id) &&
      (s.detachmentId === '' || detachmentIds.includes(s.detachmentId)),
    )
    .sort((a, b) => a.cpCost - b.cpCost || a.phase.localeCompare(b.phase))
}

export function enhancementsFor(
  gameData: GameData,
  selectedUnit: Datasheet | null,
  selection: Pick<PanelSelection, 'characterId' | 'detachmentIds'>,
): Enhancement[] {
  // A led unit can bear an Enhancement either on the attached character or on the unit
  // itself (some Enhancements are "UNIT only" and don't require a character at all), so
  // the eligible list is the union of both — attaching a character must not hide
  // Enhancements the base unit already qualified for.
  // Epic Heroes can never bear an Enhancement, so they are dropped as bearers.
  const targetIds = [selection.characterId, selectedUnit?.id]
    .filter((id): id is string => id != null)
    .filter(id => {
      const ds = gameData.datasheets.find(d => d.id === id)
      return !(ds && isBarredFromEnhancements(ds))
    })
  if (targetIds.length === 0) return []
  const validEnhancementIds = new Set(targetIds.flatMap(id => gameData.datasheetEnhancements[id] ?? []))
  // Some enhancements have no rows in any datasheet's enhancementIds at all (a scrape gap,
  // e.g. every Space Marines chapter enhancement added in the 2026-09-22 detachment pass) —
  // without this fallback they'd never be selectable for any unit. Same rule RosterEditPage
  // already applies; keep both in sync.
  const mappedEnhancementIds = new Set(Object.values(gameData.datasheetEnhancements).flat())
  const detachmentIds = new Set(selection.detachmentIds)
  // Same rule as RosterEditPage (see `canBearUnmappedEnhancement`).
  const bearers = targetIds
    .map(id => gameData.datasheets.find(d => d.id === id))
    .filter((d): d is NonNullable<typeof d> => d != null)
  return gameData.enhancements.filter(e =>
    detachmentIds.has(e.detachmentId) &&
    (validEnhancementIds.has(e.id) ||
      (!mappedEnhancementIds.has(e.id) && bearers.some(d => canBearUnmappedEnhancement(e, d)))),
  )
}
