import type { Datasheet, Weapon } from '@/types'
import { weaponKeyResolver } from '@/core/utils/roster'
import type { ModifierRule } from '../types'

// Qué reglas salen activadas sin que nadie las pida (página de Mathhammer y chat).

/** Ids of a datasheet's own (non-`isOption`) ability rules — these are the "habilidades
 * propias" that should be active out of the box instead of requiring a manual toggle, unlike
 * stratagems/enhancements/army rules or a mutually-exclusive option variant (e.g. a Ka'tah
 * stance) that still needs the player to pick one. */
export function ownAbilityIds(rules: ModifierRule[], key: 'datasheetId' | 'leaderDatasheetId', id: string | null): string[] {
  if (!id) return []
  return rules.filter(r => r[key] === id && !r.isOption).map(r => r.id)
}

/** Whether `unit` carries an ability literally named `name` (case-insensitive) — used to check
 * for Stealth, since that ability is stored as a bare Core-rules stub with no `effect` of its
 * own — Mathhammer has no dedicated Stealth rule to toggle (the earlier `unit-stealth` universal
 * effect was removed entirely, per explicit instruction, over the same Benefit of Cover rule
 * being represented twice and double-stacking with the plain "Cobertura" toggle — see git log on
 * `public/data/catalog/core-rules.json`). A Stealth unit's benefit of cover is unconditional
 * rather than terrain-dependent, so this defaults the "cover" rule on for it instead. */
export function hasAbilityNamed(unit: Datasheet | null, name: string): boolean {
  return unit?.abilities.some(a => a.name.trim().toLowerCase() === name.toLowerCase()) ?? false
}

/** Cuántas copias de `weapon` salen por defecto con `models` miniaturas. El equipo inicial nombra
 * el arma sin el perfil («bolt rifle» para «Bolt Rifle - Focused Fire»), así que se compara por el
 * nombre base. Un arma que no está en el equipo inicial sale con 1. */
export function defaultWeaponQuantity(datasheet: Datasheet, weapon: Weapon, models: number): number {
  const keyOf = weaponKeyResolver(datasheet)
  const perModel = datasheet.defaultWeaponNames.find(d => keyOf(d.name) === keyOf(weapon.name))?.count
  return perModel !== undefined ? perModel * models : 1
}
