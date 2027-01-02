import type { CombatModifiers, CombatType, WeaponTrait } from '@/types'
import type { ModifierRule } from '../types'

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

  if (effects.mortalPerWound)      parts.push('[+1 herida mortal por herida]')
  if (effects.sixOneHit)           parts.push('[Un impacto pasa a 6]')
  if (effects.sixOneWound)         parts.push('[Una herida pasa a 6]')
  if (effects.sixOneDamage)        parts.push('[Un daño pasa a 6]')
  if (effects.oneWeaponAttacks)    parts.push(`[${signed(effects.oneWeaponAttacks)}A a un arma]`)
  if (effects.critWoundApMod)      parts.push(`[+${effects.critWoundApMod} PA en heridas críticas]`)
  if (effects.critWoundAp != null) parts.push(`[PA ${effects.critWoundAp} en heridas críticas]`)
  if (effects.rerollWoundsOf1And2) parts.push('[RR heridas 1 y 2]')
  if (effects.hitFailUpTo)         parts.push(`[Impactos 1-${effects.hitFailUpTo} fallan]`)
  if (effects.hitFailFace)         parts.push(`[Impactos de ${effects.hitFailFace} fallan]`)
  if (effects.successfulHitsCritical) parts.push('[Todo impacto es crítico]')
  if (effects.attacksSet != null)  parts.push(`[Ataques ${effects.attacksSet}]`)
  if (effects.damageSet != null)   parts.push(`[Daño ${effects.damageSet}]`)
  if (effects.bsWsSet != null)     parts.push(`[BS/WS ${effects.bsWsSet}+]`)
  if (effects.rerollAttacks)       parts.push('[RR tirada de Ataques]')
  if (parts.length === 0) return ''
  const suffix = combatType === 'melee' ? ' (CaC)' : combatType === 'ranged' ? ' (Disparo)' : ''
  return parts.join(' ') + suffix
}

const ROLLS = { models: 'un D6 por miniatura propia', targetModels: 'un D6 por miniatura del objetivo' }
const TRAIT_NAMES: Record<WeaponTrait, string> = {
  torrent: 'Torrent', blast: 'Blast', melta: 'Melta', heavy: 'Heavy', rapidFire: 'Rapid Fire', pistol: 'Pistol',
  psychic: 'psíquicas', extraAttacks: 'Extra Attacks', devastating: 'Devastating Wounds', assault: 'Assault', firingDeck: 'de Firing Deck',
}

/** The effect line of a rule, with the weapons it reaches and the mortal wounds it inflicts. */
export function describeRule(rule: ModifierRule): string {
  const parts = [describeEffects(rule.effects, rule.combatType)]
  const m = rule.mortals
  if (m) {
    const dice = typeof m.rolls === 'number' ? `${m.rolls}D6` : ROLLS[m.rolls]
    const table = m.table.map(([min, dmg]) => `${min}+: ${dmg}`).join(', ')
    parts.push(`[Heridas mortales, ${dice}, ${table}${m.max ? `, máx. ${m.max}` : ''}]`)
  }
  const w = rule.weapons
  if (w) {
    const only = [...(w.names ?? []), ...(w.has ?? []).map(t => TRAIT_NAMES[t])].join(' / ')
    const except = [...(w.notNames ?? []), ...(w.lacks ?? []).map(t => TRAIT_NAMES[t])].join(' / ')
    if (only) parts.push(`solo armas: ${only}`)
    if (except) parts.push(`menos: ${except}`)
  }
  return parts.filter(Boolean).join(' · ')
}
