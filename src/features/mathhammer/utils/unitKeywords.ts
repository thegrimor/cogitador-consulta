import type { Datasheet } from '../../../types'

/**
 * The keywords of the unit as fielded: an attached character's count for the whole unit. The
 * datasheet's name counts as one too, since rules address units by title.
 */
export function unitKeywords(unit: Datasheet, character?: Datasheet | null): string[] {
  return [unit, ...(character ? [character] : [])]
    .flatMap(sheet => [...sheet.keywords, ...sheet.factionKeywords, sheet.name])
}
