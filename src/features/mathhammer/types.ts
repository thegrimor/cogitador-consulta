import type { CombatType, CombatModifiers, WeaponFilter, MortalWounds } from '@/types'

// CombatModifiers now lives in @/types (it's stored directly on abilities/stratagems/
// enhancements as part of CombatEffect, not just used within mathhammer) — re-exported here
// so existing imports from this module keep working unchanged.
export type { CombatModifiers }

export interface ModifierRule {
  mortals?: MortalWounds
  /** Only these weapons get the effects. */
  weapons?: WeaponFilter
  id: string
  label: string
  description?: string
  factionId?: string
  detachmentId?: string
  enhancementId?: string      // solo aplica si esta Mejora está seleccionada en el panel
  datasheetId?: string        // ability de esta unidad concreta
  leaderDatasheetId?: string  // ability de un líder adjunto a la unidad
  followerDatasheetIds?: string[] // restricción: solo aparece para estas unidades (si ausente = toda la facción)
  sourceDatasheetId?: string  // aura de una unidad de soporte (no adjunta)
  sourceUnitName?: string     // nombre de esa unidad líder/de soporte, para mostrarlo en el panel
  /** true = el efecto solo aplica a las armas propias del portador, no al resto de la unidad
   * a la que esté adjunto (p.ej. "this model's melee attacks have +1 A"). */
  bearerOnly?: boolean
  perModel?: boolean
  /** True when this rule is one of several mutually-exclusive options on the same ability
   * (e.g. the Ka'tah stances under Martial Ka'tah) — they all share the parent's
   * `description` text, so the panel needs another way to show what each one actually does. */
  isOption?: boolean
  /** Never turned on automatically (see `CombatEffect.optIn`). */
  optIn?: boolean
  combatType?: CombatType
  target?: 'attacker' | 'defender'
  isStratagem?: boolean
  cpCost?: number
  effects: Partial<CombatModifiers>
  requiresAntiKeyword?: string      // regla solo aparece si el arma tiene ANTI-<keyword>
  requiresTargetKeyword?: string    // regla solo aparece si el defensor tiene esta keyword
  excludesTargetKeywords?: string[] // regla NO aparece si el defensor tiene alguna de estas keywords
  requiresAttackerKeyword?: string  // regla solo aparece si la unidad atacante tiene esta keyword
  excludesAttackerKeywords?: string[] // regla NO aparece si la unidad propia tiene alguna de estas
  characterAlone?: boolean          // defensor: solo alcanza al modelo Personaje
  bearerModel?: boolean             // defensor: solo los modelos que llevan ese equipo
  othersOnly?: boolean              // aura de Mejora para "otro modelo": nunca para quien la lleva
  onMarkedEnemy?: boolean           // penalizador que el defensor pone al atacante
  auraEnhancementId?: string        // aura de una Mejora de otra unidad: oculta a quien la lleva
}

export interface PanelSelection {
  factionId: string | null
  detachmentIds: string[]
  datasheetId: string | null
  characterId: string | null
  enhancementId: string | null
  /** Unidades embarcadas que prestan armas por Firing Deck. */
  passengerIds?: string[]
}

export interface DamageBreakdown {
  weaponName: string
  avgAttacks: number
  blastBonusAttacks?: number
  cleaveBonusAttacks?: number
  hitProbability: number
  expectedHits: number
  sustainedExtraHits: number
  /** Extra expected hits from a Hit-roll reroll (of 1s or all) — 0 if none is active. */
  rerollExtraHits: number
  woundProbability: number
  expectedWounds: number
  autoWoundsFromCrits: number
  antiCritWounds: number
  /** Extra expected wounds from a Wound-roll reroll (of 1s, all, or Twin-linked) — 0 if none is active. */
  rerollExtraWounds: number
  saveFailProbability: number
  expectedFailedSaves: number
  /** Wounds that auto-fail the save outright thanks to Devastating Wounds — 0 if it's not active. */
  devastatingWoundsSaved: number
  avgDamagePerWound: number
  /** Extra expected total damage from a Damage-roll reroll — 0 for fixed damage or no reroll. */
  rerollExtraDamage: number
  damageBeforeFNP: number
  feelNoPainThreshold: number | null
  fnpProbability: number
  expectedTotalDamage: number
  effectiveAP: number
}
