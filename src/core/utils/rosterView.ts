// How the roster screen arranges and shows a list. Pure functions, tested by `npm run roster-test`.
import type { Datasheet, RosterEntry, WargearCost } from '@/types'
import {
  attachmentKind, resolveSquadWeaponSplit, resolveWeaponQuantities, wargearRuleCoverage, weaponKeyResolver,
  type SquadWeaponSplit,
} from '@/core/utils/roster'

export interface RosterBlock<T> {
  /** The unit that heads the block when nothing is attached to it, or the one joined otherwise. */
  unit: T
  /** Characters attached to it (leaders first), drawn above it. */
  attached: T[]
  /** Role the block is grouped under: a block led by characters lives with the characters. */
  role: string
}

type Item = { entry: RosterEntry; datasheet: Datasheet }

/** The entry `item` ultimately hangs from, following attachments; itself when it isn't attached,
 * its target is gone, or the chain loops. */
function rootOf<T extends Item>(item: T, byId: Map<string, T>): T {
  const seen = new Set([item.entry.id])
  let current = item
  while (current.entry.attachedToEntryId) {
    const next = byId.get(current.entry.attachedToEntryId)
    if (!next) break
    if (seen.has(next.entry.id)) return item
    seen.add(next.entry.id)
    current = next
  }
  return current
}

/** One block per list unit, keeping `items`' order; with `nest`, attached characters join the
 * block of the unit they hang from instead of having their own. */
export function buildRosterBlocks<T extends Item>(items: T[], nest: boolean): RosterBlock<T>[] {
  const byId = new Map(items.map(i => [i.entry.id, i]))
  const attached = new Map<string, T[]>()
  const units: T[] = []
  for (const item of items) {
    const root = nest ? rootOf(item, byId) : item
    if (root === item) units.push(item)
    else attached.set(root.entry.id, [...(attached.get(root.entry.id) ?? []), item])
  }
  const order = (i: T) => (attachmentKind(i.datasheet) === 'support' ? 1 : 0)
  return units.map(unit => {
    const heads = [...(attached.get(unit.entry.id) ?? [])].sort((a, b) => order(a) - order(b))
    return { unit, attached: heads, role: heads.length > 0 ? 'Characters' : unit.datasheet.role }
  })
}

export interface CarriedLoadout {
  /** Weapon quantities, as `resolveWeaponQuantities`, plus paid weapons no option rule grants. */
  quantities: Map<string, number>
  /** Gear the unit carries that has no weapon profile (vox-caster, banner...), so the weapon
   * tables can't show it. */
  extras: { name: string; qty: number }[]
  /** `resolveSquadWeaponSplit` with the paid weapons counted among the normal models. */
  split: SquadWeaponSplit | null
}

export function resolveCarriedLoadout(
  datasheet: Datasheet,
  entry: RosterEntry,
  wargearCosts: WargearCost[],
): CarriedLoadout {
  const key = weaponKeyResolver(datasheet)
  const profiles = new Set(datasheet.weapons.map(w => key(w.name)))
  const quantities = resolveWeaponQuantities(datasheet, entry)
  const paid: { name: string; qty: number }[] = []
  for (const wc of wargearCosts) {
    const qty = entry.wargearSelections?.[wc.name] ?? 0
    if (qty <= 0 || wargearRuleCoverage(wc, datasheet, entry).covered) continue
    const name = wc.name.replace(/^per\s+/i, '')
    const weaponName = key(name.replace(/\s*\([^)]*\)\s*$/, ''))
    if (profiles.has(weaponName)) quantities.set(weaponName, (quantities.get(weaponName) ?? 0) + qty)
    else paid.push({ name, qty })
  }
  const extras = [...quantities]
    .filter(([name, qty]) => qty > 0 && !profiles.has(name))
    .map(([name, qty]) => ({ name: name.replace(/\s*\([^)]*\)\s*$/, ''), qty }))
  const split = resolveSquadWeaponSplit(datasheet, entry)
  if (split) {
    for (const [name, qty] of quantities) {
      const missing = qty - (split.boss.get(name) ?? 0) - (split.normal.get(name) ?? 0)
      if (missing > 0) split.normal.set(name, (split.normal.get(name) ?? 0) + missing)
    }
  }
  return { quantities, extras: [...extras, ...paid], split }
}

/** True when the edit view draws this datasheet's weapons inside its option groups (with their stats), so the
 * plain weapon table above them would only repeat them. Battle view keeps the table. */
export function hasGroupedLoadout(datasheet: Datasheet): boolean {
  return datasheet.weaponOptionRules.some(r => r.scope !== 'unparsed' && r.choices.length > 0)
}
