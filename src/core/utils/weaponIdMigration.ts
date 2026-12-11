import type { RosterEntry } from '@/types'

/** datasheet id → [N of its first `wor-N`, its new ids in order, space-separated]. */
export type LegacyWeaponIdTable = Record<string, [number, string]>

type Roster = { entries: RosterEntry[] }

/** Weapon option ids used to be `wor-N`, numbered across every faction file, so any data change
 * shifted them. */
const LEGACY_ID = /^wor-(\d+)$/

export function hasLegacyWeaponIds(roster: Roster): boolean {
  return roster.entries.some(e => Object.keys(e.weaponOptionSelections ?? {}).some(id => LEGACY_ID.test(id)))
}

/** Renames each pick to the id of the option its number meant when the table was frozen. A number
 * outside the datasheet's range was already pointing at nothing and is left alone. An old id
 * overwrites a new one: only a client still running the old code can have written it since. */
export function applyLegacyWeaponIds<T extends Roster>(roster: T, table: LegacyWeaponIdTable): T {
  let changed = false
  const entries = roster.entries.map(entry => {
    const row = table[entry.datasheetId]
    if (!row || !entry.weaponOptionSelections) return entry
    const [first, joined] = row
    const ids = joined.split(' ')

    const kept: Record<string, number[]> = {}
    const renamed: Record<string, number[]> = {}
    for (const [id, selection] of Object.entries(entry.weaponOptionSelections)) {
      const n = LEGACY_ID.exec(id)?.[1]
      const next = n === undefined ? undefined : ids[Number(n) - first]
      if (next) renamed[next] = selection
      else kept[id] = selection
    }
    if (Object.keys(renamed).length === 0) return entry
    changed = true
    return { ...entry, weaponOptionSelections: { ...kept, ...renamed } }
  })
  return changed ? { ...roster, entries } : roster
}

/** The app's entry point: loads the table only for a roster that needs it. Never throws — a failed
 * chunk load must not fail a login — and then leaves the roster to be upgraded next time. */
export async function upgradeWeaponIds<T extends Roster>(roster: T): Promise<T> {
  if (!hasLegacyWeaponIds(roster)) return roster
  try {
    const { LEGACY_WEAPON_OPTION_IDS } = await import('../constants/legacyWeaponOptionIds')
    return applyLegacyWeaponIds(roster, LEGACY_WEAPON_OPTION_IDS)
  } catch (err) {
    console.error('No se pudieron actualizar las armas de la lista:', err)
    return roster
  }
}
