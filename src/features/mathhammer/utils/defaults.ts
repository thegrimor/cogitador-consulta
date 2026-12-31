import type { Datasheet, Weapon } from '@/types'
import { defaultWeaponQuantity as loadoutQuantity } from '@/core/utils/roster'
import type { ModifierRule } from '../types'

// Qué reglas salen activadas sin que nadie las pida (página de Mathhammer y chat).

/** Ids of a datasheet's own (non-`isOption`) ability rules — these are the "habilidades
 * propias" that should be active out of the box instead of requiring a manual toggle, unlike
 * stratagems/enhancements/army rules or a mutually-exclusive option variant (e.g. a Ka'tah
 * stance) that still needs the player to pick one. */
export function ownAbilityIds(rules: ModifierRule[], key: 'datasheetId' | 'leaderDatasheetId', id: string | null): string[] {
  if (!id) return []
  return rules.filter(r => r[key] === id && !r.isOption && !r.optIn).map(r => r.id)
}

/** Every rule that turns on by itself for a side: the unit's, its character's and the enhancement's. */
export function autoIds(rules: ModifierRule[], selection: { datasheetId: string | null; characterId: string | null; enhancementId: string | null }): string[] {
  return [
    ...ownAbilityIds(rules, 'datasheetId', selection.datasheetId),
    ...ownAbilityIds(rules, 'leaderDatasheetId', selection.characterId),
    ...rules.filter(r => selection.enhancementId && r.enhancementId === selection.enhancementId && !r.optIn && !r.isOption).map(r => r.id),
  ]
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

/** Cuántas copias de `weapon` salen por defecto con `models` miniaturas: las del equipo inicial de
 * la ficha, contando quién lleva cada arma. Un arma que no está en él sale con 1. */
export function defaultWeaponQuantity(datasheet: Datasheet, weapon: Weapon, models: number): number {
  return loadoutQuantity(datasheet, weapon.name, models) || 1
}
