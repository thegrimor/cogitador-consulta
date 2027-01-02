import type { CombatModifiers, CombatType } from '@/types'

function signed(n: number): string {
  return n > 0 ? `+${n}` : `${n}`
}

/** Compact bracket-vocabulary summary of a rule's raw effect object (e.g. "[Sustained 1]",
 * "[+1 herir]"), matching the labels DamageCalculator already prints in its single-weapon
 * context panel. Used to tell apart mutually-exclusive options of the same ability (e.g. the
 * Ka'tah stances under Martial Ka'tah) whose shared `description` text is identical for every
 * option and whose GW-flavour option names (e.g. "Ka'tah Dacatarai" vs "Ka'tah Rendax") don't
 * say what they actually do. */
export function describeEffects(effects: Partial<CombatModifiers>, combatType?: CombatType): string {
  const parts: string[] = []

  if (effects.overwatchHit)        parts.push('[Overwatch]')
  if (effects.overwatchThreshold !== undefined && effects.overwatchThreshold < 6)
    parts.push(`[Overwatch ${effects.overwatchThreshold}+]`)
  if (effects.ignoresCover)        parts.push('[Ignores Cover]')
  if (effects.benefitOfCover)      parts.push('[Cobertura]')
  if (effects.stealth)             parts.push('[Stealth]')
  if (effects.hitMod)              parts.push(`[${signed(effects.hitMod)} impactar]`)
  // Stored on the target number (-1 is an improvement); shown as the cards word it ("+1 BS").
  if (effects.bsMod)                parts.push(`[${signed(-effects.bsMod)} BS]`)
  if (effects.wsMod)                parts.push(`[${signed(-effects.wsMod)} WS]`)
  if (effects.rerollHitsOf1)       parts.push('[RR impactos 1]')
  if (effects.rerollAllHits)       parts.push('[RR impactos]')
  if (effects.rerollOneHit)        parts.push('[RR un impacto]')
  if (effects.critThreshold !== undefined && effects.critThreshold !== 6)
    parts.push(`[Crítico ${effects.critThreshold}+]`)
  if (effects.strengthMod)         parts.push(`[${signed(effects.strengthMod)} F]`)
  if (effects.woundMod)            parts.push(`[${signed(effects.woundMod)} herir]`)
  if (effects.woundModIfStronger)    parts.push(`[${signed(effects.woundModIfStronger)} herir si F>R]`)
  if (effects.woundModIfNotStronger) parts.push(`[${signed(effects.woundModIfNotStronger)} herir si F≤R]`)
  if (effects.woundModIfWeaker)      parts.push(`[${signed(effects.woundModIfWeaker)} herir si F<R]`)
  if (effects.toughnessMod)          parts.push(`[${signed(effects.toughnessMod)} R objetivo]`)
  if (effects.rerollWoundsOf1)     parts.push('[RR heridas 1]')
  if (effects.rerollAllWounds)     parts.push('[RR heridas]')
  if (effects.rerollOneWound)      parts.push('[RR una herida]')
  if (effects.ignoreBsWsPenalties) parts.push('Ignora penalizadores BS/WS')
  if (effects.ignoreHitPenalties)  parts.push('Ignora penalizadores al impacto')
  if (effects.ignoreWoundPenalties) parts.push('Ignora penalizadores a la herida')
  if (effects.ignoreStrengthPenalties) parts.push('Ignora penalizadores a la F')
  if (effects.ignoreApPenalties)       parts.push('Ignora penalizadores al FP')
  if (effects.ignoreDamagePenalties)   parts.push('Ignora penalizadores al daño')
  if (effects.lethalHitsBonus)     parts.push('[Lethal Hits]')
  if (effects.sustainedHitsBonus)  parts.push(`[Sustained ${effects.sustainedHitsBonus}]`)
  if (effects.cleaveBonus)         parts.push(`[Cleave ${effects.cleaveBonus}]`)
  if (effects.devastatingWoundsBonus) parts.push('[Devastating Wounds]')
  if (effects.noBlast) parts.push('Sin [BLAST]')
  if (effects.successfulWoundsCritical) parts.push('[Toda herida es crítica]')
  if (effects.apMod)               parts.push(`[${signed(effects.apMod)} PA]`)
  if (effects.saveMod)             parts.push(`[${signed(effects.saveMod)} Salv.]`)
  if (effects.attacksMod)          parts.push(`[${signed(effects.attacksMod)}A]`)
  if (effects.damageMod)           parts.push(`[${signed(effects.damageMod)}D]`)
  if (effects.damageReduction)     parts.push(`[-${effects.damageReduction}D recibido]`)
  if (effects.rerollOneDamage)     parts.push('[RR un daño]')
  if (effects.rerollDamageOf1)     parts.push('[RR daño 1]')
  if (effects.rerollAllDamage)     parts.push('[RR daño]')
  if (effects.invulnerableSave != null) parts.push(`[InSv ${effects.invulnerableSave}+]`)
  if (effects.feelNoPainThreshold != null) parts.push(`[FNP ${effects.feelNoPainThreshold}+]`)
  if (effects.feelNoPainMortalThreshold != null) parts.push(`[FNP mortales ${effects.feelNoPainMortalThreshold}+]`)
  if (effects.feelNoPainPsychicThreshold != null) parts.push(`[FNP psíquico ${effects.feelNoPainPsychicThreshold}+]`)
  if (effects.feelNoPainDamage1Threshold != null) parts.push(`[FNP daño 1 ${effects.feelNoPainDamage1Threshold}+]`)
  if (effects.halveDamage)         parts.push('[Daño a la mitad]')
  if (effects.setDamage != null)   parts.push(`[Daño pasa a ${effects.setDamage}]`)
  if (effects.saveModDamage1)      parts.push(`[+${effects.saveModDamage1} Salv. contra daño 1]`)
  if (effects.psychicWoundMod)     parts.push(`[${signed(effects.psychicWoundMod)} herir (ataques psíquicos)]`)
  if (effects.setWounds != null)   parts.push(`[W ${effects.setWounds}]`)
  if (effects.woundsMod)           parts.push(`[${signed(effects.woundsMod)} W]`)
  if (effects.setSave != null)     parts.push(`[Salvación ${effects.setSave}+]`)
  if (effects.zeroOneDamage)       parts.push(effects.zeroOneDamage === 'firstSave'
    ? '[Daño 0: primera salvación fallada]' : '[Daño 0: un ataque, el más fuerte]')
  if (effects.woundCritThreshold !== undefined && effects.woundCritThreshold !== 6)
    parts.push(`[Crítico herir ${effects.woundCritThreshold}+]`)

  if (parts.length === 0) return ''
  const suffix = combatType === 'melee' ? ' (CaC)' : combatType === 'ranged' ? ' (Disparo)' : ''
  return parts.join(' ') + suffix
}
