import type { Weapon, ModelProfile, Datasheet, KeywordCondition, WeaponFilter, WeaponTrait } from '@/types'
import type { DamageBreakdown, CombatModifiers, ModifierRule } from '../types'

const FNP_ABILITY_RE = /^Feel No Pain\s*(\d)\+$/i

/** A model's own "Feel No Pain X+" that is a bare Core ability, read by name: always applies while
 * defending. One with its own `effect` is a toggle like any rule, so it is left to the toggle. */
export function getInnateFeelNoPain(datasheet: Datasheet | null | undefined): number | null {
  if (!datasheet) return null
  let best: number | null = null
  for (const ab of datasheet.abilities) {
    const match = ab.name.match(FNP_ABILITY_RE)
    if (!match || ab.effect || ab.options) continue
    const threshold = parseInt(match[1])
    if (best === null || threshold < best) best = threshold
  }
  return best
}

/** Probability mass function of a Damage expression ("3", "D6", "D3+2", "2D6+1"), as
 * [value, probability] pairs. Falls back to a fixed value for anything unparseable. */
export function dicePmf(expr: string): Array<[number, number]> {
  const match = expr.trim().toUpperCase().match(/^(\d*)D(\d+)([+-]\d+)?$/)
  if (!match) return [[parseDiceAverage(expr), 1]]
  const coeff = match[1] ? parseInt(match[1]) : 1
  const faces = parseInt(match[2])
  const bonus = match[3] ? parseInt(match[3]) : 0
  let pmf = new Map<number, number>([[0, 1]])
  for (let i = 0; i < coeff; i++) {
    const next = new Map<number, number>()
    for (const [v, p] of pmf) for (let f = 1; f <= faces; f++) next.set(v + f, (next.get(v + f) ?? 0) + p / faces)
    pmf = next
  }
  return [...pmf].map(([v, p]) => [v + bonus, p] as [number, number])
}

/** Gross damage gained by "re-roll one Damage roll": spent on the first roll below average that has
 * not been re-rolled yet, over the failed saves of one copy (`packets`: normal, mortal, probability). */
function rerollOneDamageGain(a: WeaponAttack, packets: CopyOutcome['packets']): number {
  const mean = a.meanDealt(a.damageAgain)
  let q = 0, gain = 0
  for (const r of a.damage.rolls) {
    if (!r.fresh || a.dealt(r.value) >= mean) continue
    q += r.p
    gain += r.p * (mean - a.dealt(r.value))
  }
  if (q === 0) return 0
  const pSpent = packets.reduce((s, [n, m, p]) => s + p * (1 - Math.pow(1 - q, n + m)), 0)
  return pSpent * gain / q
}

export function getBlastBonusAttacks(targetModels: number): number {
  return Math.floor(targetModels / 5)
}

export function parseDiceAverage(expr: string): number {
  const s = expr.trim().toUpperCase()
  const match = s.match(/^(\d*)D(\d+)([+-]\d+)?$/)
  if (match) {
    const coeff = match[1] ? parseInt(match[1]) : 1
    const faces = parseInt(match[2])
    const bonus = match[3] ? parseInt(match[3]) : 0
    return coeff * ((1 + faces) / 2) + bonus
  }
  const fixed = parseFloat(s)
  return isNaN(fixed) ? 1 : fixed
}

export function parseStat(stat: string): number | null {
  if (!stat || stat.trim() === '' || stat.trim() === '-') return null
  const match = stat.trim().match(/^(\d+)\+?$/)
  return match ? parseInt(match[1]) : null
}

export function hitProbabilityWithMods(bsWs: string, mods: CombatModifiers, isMelee = false): number {
  if (bsWs.trim() === '*') return 1
  const val = parseStat(bsWs)
  if (val === null) return 0
  // Overwatch: threshold fijo; ni bsMod ni hitMod aplican.
  if (mods.overwatchHit) {
    const baseP = Math.min(5 / 6, Math.max(1 / 6, (7 - mods.overwatchThreshold) / 6))
    return baseP
  }
  // bsMod: característica BS ranged; wsMod: característica WS melee. Sin cap.
  // hitMod: modifica el dado, cap neto ±1.
  // ignore*Penalties: the player drops the penalties (WS/BS worsen = positive; Hit roll = negative)
  // and keeps whatever bonuses the attacker has.
  const rawCharMod = isMelee ? mods.wsMod : mods.bsMod
  const charMod = mods.ignoreBsWsPenalties ? Math.min(0, rawCharMod) : rawCharMod
  const hitModNet = mods.ignoreHitPenalties ? Math.max(0, mods.hitMod) : mods.hitMod
  const cappedHitMod = Math.max(-1, Math.min(1, hitModNet))
  const effectiveBs = val + charMod - cappedHitMod
  const baseP = Math.min(5 / 6, Math.max(1 / 6, (7 - effectiveBs) / 6))
  if (mods.rerollAllHits)  return baseP + (1 - baseP) * baseP
  if (mods.rerollHitsOf1)  return baseP + (1 / 6) * baseP
  return baseP
}

function woundThreshold(S: number, T: number): number {
  if (S >= T * 2) return 2
  if (S > T)      return 3
  if (S === T)    return 4
  if (S * 2 <= T) return 6
  return 5
}

export function woundProbability(S: number, T: number): number {
  return Math.min(5 / 6, Math.max(1 / 6, (7 - woundThreshold(S, T)) / 6))
}

export function woundProbabilityWithMods(S: number, T: number, mods: CombatModifiers): number {
  // strengthMod shifts which wound-chart bracket applies (2+/3+/4+/5+/6+ vs T); woundMod is a
  // modifier to the Wound roll itself, applied on top of that threshold with a capped ±1 net
  // (same rule as hitMod), since "+1 to the Wound roll" isn't the same mechanic as +1 Strength.
  const strength = S + mods.strengthMod
  const toughness = Math.max(1, T + mods.toughnessMod)
  const baseThreshold = woundThreshold(strength, toughness)
  const conditional =
    (strength > toughness ? mods.woundModIfStronger : 0) +
    (strength <= toughness ? mods.woundModIfNotStronger : 0) +
    (strength < toughness ? mods.woundModIfWeaker : 0)
  const woundModNet = (mods.ignoreWoundPenalties ? Math.max(0, mods.woundMod) : mods.woundMod)
    + (mods.ignoreWoundPenalties ? Math.max(0, conditional) : conditional)
  const cappedWoundMod = Math.max(-1, Math.min(1, woundModNet))
  const effectiveThreshold = Math.min(6, Math.max(2, baseThreshold - cappedWoundMod))
  const baseP = Math.min(5 / 6, Math.max(1 / 6, (7 - effectiveThreshold) / 6))
  if (mods.rerollAllWounds)  return baseP + (1 - baseP) * baseP
  if (mods.rerollWoundsOf1)  return baseP + (1 / 6) * baseP
  return baseP
}

export function saveFailProbability(svRaw: string, invSvRaw: string, AP: number): number {
  const svVal = parseStat(svRaw)
  const invSvVal = invSvRaw ? parseStat(invSvRaw) : null
  const degradedSv = svVal !== null ? svVal - AP : null
  let bestThreshold: number | null = null
  if (degradedSv !== null && degradedSv <= 6) bestThreshold = degradedSv
  if (invSvVal !== null && invSvVal <= 6) {
    if (bestThreshold === null || invSvVal < bestThreshold) bestThreshold = invSvVal
  }
  if (bestThreshold === null || bestThreshold > 6) return 1.0
  return Math.min(1, Math.max(1 / 6, (bestThreshold - 1) / 6))
}

/** The model's Save, or the one a rule sets when that is better. */
export function effectiveSv(svRaw: string, set: number | null): string {
  const own = parseStat(svRaw)
  return set === null || (own !== null && own <= set) ? svRaw : `${set}+`
}

/** The Feel No Pain that works against this weapon: the general one and the narrower ones that fit. */
export function applicableFnp(weapon: Weapon, mods: CombatModifiers): number | null {
  let out = mods.feelNoPainThreshold
  if (weapon.isPsychic) out = best(out, mods.feelNoPainPsychicThreshold)
  if (weapon.D.trim() === '1') out = best(out, mods.feelNoPainDamage1Threshold)
  return out
}

/** The better of the model's own invulnerable save and the one a rule grants; '' when neither. */
export function effectiveInvSv(invSvRaw: string, granted: number | null): string {
  const own = invSvRaw ? parseStat(invSvRaw) : null
  // A sheet without one writes '' or '-'.
  if (granted === null || (own !== null && own <= granted)) return own === null ? '' : invSvRaw
  return `${granted}+`
}

export const DEFAULT_MODS: CombatModifiers = {
  hitMod: 0,
  bsMod: 0,
  wsMod: 0,
  ignoreBsWsPenalties: false,
  ignoreHitPenalties: false,
  ignoreWoundPenalties: false,
  ignoreStrengthPenalties: false,
  ignoreApPenalties: false,
  ignoreDamagePenalties: false,
  rerollHitsOf1: false,
  rerollAllHits: false,
  rerollOneHit: false,
  critThreshold: 6,
  overwatchHit: false,
  overwatchThreshold: 6,
  strengthMod: 0,
  woundMod: 0,
  woundModIfStronger: 0,
  woundModIfNotStronger: 0,
  woundModIfWeaker: 0,
  toughnessMod: 0,
  rerollWoundsOf1: false,
  rerollAllWounds: false,
  rerollOneWound: false,
  lethalHitsBonus: false,
  sustainedHitsBonus: 0,
  cleaveBonus: 0,
  apMod: 0,
  saveMod: 0,
  attacksMod: 0,
  damageMod: 0,
  damageReduction: 0,
  rerollOneDamage: false,
  rerollDamageOf1: false,
  rerollAllDamage: false,
  invulnerableSave: null,
  feelNoPainThreshold: null,
  feelNoPainMortalThreshold: null,
  feelNoPainPsychicThreshold: null,
  feelNoPainDamage1Threshold: null,
  halveDamage: false,
  setDamage: null,
  setSave: null,
  zeroOneDamage: null,
  setWounds: null,
  woundsMod: 0,
  saveModDamage1: 0,
  psychicWoundMod: 0,
  woundCritThreshold: 7,
  devastatingWoundsBonus: false,
  successfulWoundsCritical: false,
  noBlast: false,
  mortalPerWound: false,
  sixOneHit: false,
  sixOneWound: false,
  sixOneDamage: false,
  oneWeaponAttacks: 0,
  critWoundApMod: 0,
  critWoundAp: null,
  rerollWoundsOf1And2: false,
  hitFailUpTo: 0,
  hitFailFace: 0,
  successfulHitsCritical: false,
  attacksSet: null,
  damageSet: null,
  bsWsSet: null,
  rerollAttacks: false,
  ignoresCover: false,
  benefitOfCover: false,
  stealth: false,
}

function applyEffects(result: CombatModifiers, e: Partial<CombatModifiers>): void {
  if (e.hitMod)              result.hitMod              += e.hitMod
  if (e.bsMod)               result.bsMod               += e.bsMod
  if (e.wsMod)               result.wsMod               += e.wsMod
  if (e.woundMod)            result.woundMod            += e.woundMod
  if (e.woundModIfStronger)    result.woundModIfStronger    += e.woundModIfStronger
  if (e.woundModIfNotStronger) result.woundModIfNotStronger += e.woundModIfNotStronger
  if (e.woundModIfWeaker)      result.woundModIfWeaker      += e.woundModIfWeaker
  if (e.toughnessMod)          result.toughnessMod          += e.toughnessMod
  if (e.apMod)               result.apMod               += e.apMod
  if (e.saveMod)             result.saveMod             += e.saveMod
  if (e.strengthMod)         result.strengthMod         += e.strengthMod
  if (e.attacksMod)          result.attacksMod          += e.attacksMod
  if (e.damageMod)           result.damageMod           += e.damageMod
  if (e.damageReduction)     result.damageReduction     += e.damageReduction
  if (e.ignoreBsWsPenalties)  result.ignoreBsWsPenalties  = true
  if (e.ignoreHitPenalties)   result.ignoreHitPenalties   = true
  if (e.ignoreWoundPenalties) result.ignoreWoundPenalties = true
  if (e.ignoreStrengthPenalties) result.ignoreStrengthPenalties = true
  if (e.ignoreApPenalties)       result.ignoreApPenalties       = true
  if (e.ignoreDamagePenalties)   result.ignoreDamagePenalties   = true
  if (e.rerollHitsOf1)       result.rerollHitsOf1        = true
  if (e.rerollAllHits)       result.rerollAllHits        = true
  if (e.rerollOneHit)        result.rerollOneHit         = true
  if (e.rerollWoundsOf1)     result.rerollWoundsOf1      = true
  if (e.rerollAllWounds)     result.rerollAllWounds      = true
  if (e.rerollOneWound)      result.rerollOneWound       = true
  if (e.rerollOneDamage)     result.rerollOneDamage      = true
  if (e.rerollDamageOf1)     result.rerollDamageOf1      = true
  if (e.rerollAllDamage)     result.rerollAllDamage      = true
  if (e.lethalHitsBonus)     result.lethalHitsBonus      = true
  if (e.devastatingWoundsBonus) result.devastatingWoundsBonus = true
  if (e.successfulWoundsCritical) result.successfulWoundsCritical = true
  if (e.noBlast) result.noBlast = true
  if (e.mortalPerWound) result.mortalPerWound = true
  if (e.sixOneHit) result.sixOneHit = true
  if (e.sixOneWound) result.sixOneWound = true
  if (e.sixOneDamage) result.sixOneDamage = true
  if (e.rerollWoundsOf1And2) result.rerollWoundsOf1And2 = true
  if (e.successfulHitsCritical) result.successfulHitsCritical = true
  if (e.rerollAttacks) result.rerollAttacks = true
  if (e.oneWeaponAttacks) result.oneWeaponAttacks += e.oneWeaponAttacks
  if (e.critWoundApMod) result.critWoundApMod += e.critWoundApMod
  result.critWoundAp = best(result.critWoundAp, e.critWoundAp)
  if (e.hitFailUpTo) result.hitFailUpTo = Math.max(result.hitFailUpTo, e.hitFailUpTo)
  if (e.hitFailFace) result.hitFailFace = e.hitFailFace
  if (e.attacksSet != null) result.attacksSet = Math.max(result.attacksSet ?? 0, e.attacksSet)
  if (e.damageSet != null) result.damageSet = Math.max(result.damageSet ?? 0, e.damageSet)
  result.bsWsSet = best(result.bsWsSet, e.bsWsSet)
  if (e.ignoresCover)        result.ignoresCover         = true
  if (e.benefitOfCover)      result.benefitOfCover       = true
  if (e.stealth)             result.stealth              = true
  if (e.sustainedHitsBonus)  result.sustainedHitsBonus   = Math.max(result.sustainedHitsBonus, e.sustainedHitsBonus)
  if (e.cleaveBonus)         result.cleaveBonus          = Math.max(result.cleaveBonus, e.cleaveBonus)
  if (e.critThreshold != null)      result.critThreshold      = Math.min(result.critThreshold, e.critThreshold)
  if (e.woundCritThreshold != null) result.woundCritThreshold = Math.min(result.woundCritThreshold, e.woundCritThreshold)
  if (e.overwatchThreshold != null) result.overwatchThreshold = Math.min(result.overwatchThreshold, e.overwatchThreshold)
  if (e.invulnerableSave != null) {
    result.invulnerableSave = result.invulnerableSave === null
      ? e.invulnerableSave
      : Math.min(result.invulnerableSave, e.invulnerableSave)
  }
  if (e.feelNoPainThreshold != null) {
    result.feelNoPainThreshold = result.feelNoPainThreshold === null
      ? e.feelNoPainThreshold
      : Math.min(result.feelNoPainThreshold, e.feelNoPainThreshold)
  }
  if (e.feelNoPainMortalThreshold != null) {
    result.feelNoPainMortalThreshold = result.feelNoPainMortalThreshold === null
      ? e.feelNoPainMortalThreshold
      : Math.min(result.feelNoPainMortalThreshold, e.feelNoPainMortalThreshold)
  }
  if (e.halveDamage) result.halveDamage = true
  if (e.setWounds != null) result.setWounds = Math.max(result.setWounds ?? 0, e.setWounds)
  if (e.woundsMod) result.woundsMod += e.woundsMod
  if (e.saveModDamage1) result.saveModDamage1 = Math.max(result.saveModDamage1, e.saveModDamage1)
  if (e.psychicWoundMod) result.psychicWoundMod += e.psychicWoundMod
  result.feelNoPainPsychicThreshold = best(result.feelNoPainPsychicThreshold, e.feelNoPainPsychicThreshold)
  result.feelNoPainDamage1Threshold = best(result.feelNoPainDamage1Threshold, e.feelNoPainDamage1Threshold)
  result.setDamage = best(result.setDamage, e.setDamage)
  result.setSave = best(result.setSave, e.setSave)
  result.zeroOneDamage = bestZero(result.zeroOneDamage, e.zeroOneDamage)
}

/** The lower of two thresholds or values, either of which may be absent. */
function best(a: number | null, b: number | null | undefined): number | null {
  if (b == null) return a
  return a === null ? b : Math.min(a, b)
}

/** Only one attack is ever zeroed: the freest way of choosing it wins. */
const ZERO_RANK = { firstSave: 1, highestSave: 2, highestAny: 3 } as const
function bestZero(a: CombatModifiers['zeroOneDamage'], b: CombatModifiers['zeroOneDamage'] | undefined) {
  if (!b) return a
  return !a || ZERO_RANK[b] > ZERO_RANK[a] ? b : a
}

export function resolveModifiers(activeIds: string[], rules: ModifierRule[]): CombatModifiers {
  const result = { ...DEFAULT_MODS }
  for (const id of new Set(activeIds)) {
    const rule = rules.find(r => r.id === id)
    if (!rule) continue
    if (rule.weapons) result.weaponRules = [...(result.weaponRules ?? []), { weapons: rule.weapons, effects: rule.effects }]
    else applyEffects(result, rule.effects)
  }
  return result
}

const TRAITS: Record<WeaponTrait, (w: Weapon) => boolean> = {
  torrent: w => w.isTorrent, blast: w => w.isBlast, melta: w => w.isMelta, heavy: w => w.isHeavy,
  rapidFire: w => w.rapidFireValue !== '', pistol: w => w.isPistol, psychic: w => w.isPsychic,
  extraAttacks: w => w.isExtraAttacks, devastating: w => w.isDevastatingWounds, assault: w => w.isAssault,
  firingDeck: w => !!w.deck,
}

export function weaponMatches(weapon: Weapon, f: WeaponFilter): boolean {
  const name = weapon.name.toLowerCase()
  if (f.names && !f.names.some(n => name.includes(n))) return false
  if (f.notNames?.some(n => name.includes(n))) return false
  if (f.has && !f.has.some(t => TRAITS[t](weapon))) return false
  return !f.lacks?.some(t => TRAITS[t](weapon))
}

/** `mods` with the effects that reach this weapon in particular. */
export function modsForWeapon(mods: CombatModifiers, weapon: Weapon): CombatModifiers {
  if (!mods.weaponRules) return mods
  const result = { ...mods, weaponRules: undefined }
  for (const rule of mods.weaponRules) if (weaponMatches(weapon, rule.weapons)) applyEffects(result, rule.effects)
  return result
}

/** Symmetrically combines two attacker-side CombatModifiers (e.g. unit-wide + bearer-only
 * effects), unlike `mergeMods` whose attacker/defender fields are deliberately asymmetric. */
export function combineAttackerMods(a: CombatModifiers, b: CombatModifiers): CombatModifiers {
  const result = { ...a }
  applyEffects(result, b)
  if (b.weaponRules) result.weaponRules = [...(a.weaponRules ?? []), ...b.weaponRules]
  return result
}

export function mergeMods(
  base: CombatModifiers,
  attackerRuleMods: CombatModifiers,
  defenderRuleMods: CombatModifiers,
  /** Penalties an enemy has put on the attacker ("suppressed": -1 to Hit). */
  debuffMods: CombatModifiers = DEFAULT_MODS,
): CombatModifiers {
  // "Ignore modifiers" drops each source's penalty before adding, so a defender's -1 cannot
  // cancel the attacker's own +1.
  const sources = [base, attackerRuleMods, defenderRuleMods, debuffMods]
  const flag = (k: 'ignoreBsWsPenalties' | 'ignoreHitPenalties' | 'ignoreWoundPenalties'
    | 'ignoreStrengthPenalties' | 'ignoreApPenalties' | 'ignoreDamagePenalties') => base[k] || attackerRuleMods[k]
  type Numeric = 'hitMod' | 'bsMod' | 'wsMod' | 'woundMod' | 'apMod' | 'strengthMod' | 'damageMod' | 'damageReduction'
  /** `penalty`: the sign of this field that is bad for the attacker. */
  const sum = (k: Numeric, ignore: boolean, penalty: 1 | -1, from = sources) =>
    from.reduce((total, x) => total + (ignore && x[k] * penalty > 0 ? 0 : x[k]), 0)

  const weaponRules = [...(base.weaponRules ?? []), ...(attackerRuleMods.weaponRules ?? [])]
  return {
    ...(weaponRules.length ? { weaponRules } : {}),
    hitMod:             sum('hitMod', flag('ignoreHitPenalties'), -1),
    bsMod:              sum('bsMod', flag('ignoreBsWsPenalties'), 1),
    wsMod:              sum('wsMod', flag('ignoreBsWsPenalties'), 1),
    woundMod:           sum('woundMod', flag('ignoreWoundPenalties'), -1),
    saveModDamage1:     Math.max(base.saveModDamage1, defenderRuleMods.saveModDamage1),
    setWounds: defenderRuleMods.setWounds ?? base.setWounds,
    woundsMod: base.woundsMod + defenderRuleMods.woundsMod,
    psychicWoundMod:    flag('ignoreWoundPenalties') ? 0 : sources.reduce((t, x) => t + x.psychicWoundMod, 0),
    woundModIfStronger:    sources.reduce((t, x) => t + x.woundModIfStronger, 0),
    woundModIfNotStronger: sources.reduce((t, x) => t + x.woundModIfNotStronger, 0),
    woundModIfWeaker:      sources.reduce((t, x) => t + x.woundModIfWeaker, 0),
    toughnessMod:          sources.reduce((t, x) => t + x.toughnessMod, 0),
    apMod:              sum('apMod', flag('ignoreApPenalties'), -1),
    saveMod:            base.saveMod            + attackerRuleMods.saveMod            + defenderRuleMods.saveMod,
    strengthMod:        sum('strengthMod', flag('ignoreStrengthPenalties'), -1),
    attacksMod:         base.attacksMod         + attackerRuleMods.attacksMod + debuffMods.attacksMod,
    damageMod:          sum('damageMod', flag('ignoreDamagePenalties'), -1),
    damageReduction:    sum('damageReduction', flag('ignoreDamagePenalties'), 1),
    ignoreStrengthPenalties: flag('ignoreStrengthPenalties'),
    ignoreApPenalties:       flag('ignoreApPenalties'),
    ignoreDamagePenalties:   flag('ignoreDamagePenalties'),
    ignoreBsWsPenalties:  base.ignoreBsWsPenalties  || attackerRuleMods.ignoreBsWsPenalties,
    ignoreHitPenalties:   base.ignoreHitPenalties   || attackerRuleMods.ignoreHitPenalties,
    ignoreWoundPenalties: base.ignoreWoundPenalties || attackerRuleMods.ignoreWoundPenalties,
    overwatchHit:       base.overwatchHit       || attackerRuleMods.overwatchHit,
    overwatchThreshold: Math.min(base.overwatchThreshold, attackerRuleMods.overwatchThreshold),
    rerollHitsOf1:      base.rerollHitsOf1      || attackerRuleMods.rerollHitsOf1,
    rerollAllHits:      base.rerollAllHits      || attackerRuleMods.rerollAllHits,
    rerollOneHit:       base.rerollOneHit       || attackerRuleMods.rerollOneHit,
    rerollWoundsOf1:    base.rerollWoundsOf1    || attackerRuleMods.rerollWoundsOf1,
    rerollAllWounds:    base.rerollAllWounds    || attackerRuleMods.rerollAllWounds,
    rerollOneWound:     base.rerollOneWound     || attackerRuleMods.rerollOneWound,
    rerollOneDamage:    base.rerollOneDamage    || attackerRuleMods.rerollOneDamage,
    rerollDamageOf1:    base.rerollDamageOf1    || attackerRuleMods.rerollDamageOf1,
    rerollAllDamage:    base.rerollAllDamage    || attackerRuleMods.rerollAllDamage,
    lethalHitsBonus:    base.lethalHitsBonus    || attackerRuleMods.lethalHitsBonus,
    devastatingWoundsBonus: base.devastatingWoundsBonus || attackerRuleMods.devastatingWoundsBonus,
    successfulWoundsCritical: base.successfulWoundsCritical || attackerRuleMods.successfulWoundsCritical,
    noBlast: base.noBlast || attackerRuleMods.noBlast || defenderRuleMods.noBlast,
    mortalPerWound: base.mortalPerWound || attackerRuleMods.mortalPerWound,
    sixOneHit: base.sixOneHit || attackerRuleMods.sixOneHit,
    sixOneWound: base.sixOneWound || attackerRuleMods.sixOneWound,
    sixOneDamage: base.sixOneDamage || attackerRuleMods.sixOneDamage,
    rerollWoundsOf1And2: base.rerollWoundsOf1And2 || attackerRuleMods.rerollWoundsOf1And2,
    successfulHitsCritical: base.successfulHitsCritical || attackerRuleMods.successfulHitsCritical,
    rerollAttacks: base.rerollAttacks || attackerRuleMods.rerollAttacks,
    oneWeaponAttacks: base.oneWeaponAttacks + attackerRuleMods.oneWeaponAttacks,
    critWoundApMod: base.critWoundApMod + attackerRuleMods.critWoundApMod,
    critWoundAp: attackerRuleMods.critWoundAp ?? base.critWoundAp,
    hitFailUpTo: Math.max(base.hitFailUpTo, defenderRuleMods.hitFailUpTo),
    hitFailFace: defenderRuleMods.hitFailFace || base.hitFailFace,
    attacksSet: attackerRuleMods.attacksSet ?? base.attacksSet,
    damageSet: attackerRuleMods.damageSet ?? base.damageSet,
    bsWsSet: attackerRuleMods.bsWsSet ?? base.bsWsSet,
    sustainedHitsBonus: Math.max(base.sustainedHitsBonus, attackerRuleMods.sustainedHitsBonus),
    cleaveBonus:        Math.max(base.cleaveBonus, attackerRuleMods.cleaveBonus),
    ignoresCover:       base.ignoresCover       || attackerRuleMods.ignoresCover,
    benefitOfCover:     base.benefitOfCover     || attackerRuleMods.benefitOfCover || defenderRuleMods.benefitOfCover,
    stealth:            base.stealth            || attackerRuleMods.stealth        || defenderRuleMods.stealth,
    critThreshold:      Math.min(base.critThreshold, attackerRuleMods.critThreshold),
    woundCritThreshold: Math.min(base.woundCritThreshold, attackerRuleMods.woundCritThreshold),
    invulnerableSave: defenderRuleMods.invulnerableSave ?? base.invulnerableSave,
    feelNoPainThreshold:
      defenderRuleMods.feelNoPainThreshold !== null
        ? defenderRuleMods.feelNoPainThreshold
        : base.feelNoPainThreshold,
    feelNoPainMortalThreshold:
      defenderRuleMods.feelNoPainMortalThreshold !== null
        ? defenderRuleMods.feelNoPainMortalThreshold
        : base.feelNoPainMortalThreshold,
    feelNoPainPsychicThreshold: defenderRuleMods.feelNoPainPsychicThreshold ?? base.feelNoPainPsychicThreshold,
    feelNoPainDamage1Threshold: defenderRuleMods.feelNoPainDamage1Threshold ?? base.feelNoPainDamage1Threshold,
    setSave: defenderRuleMods.setSave ?? base.setSave,
    // These lower the Damage, so "ignore penalties to Damage" drops them too.
    halveDamage: !flag('ignoreDamagePenalties') && (base.halveDamage || defenderRuleMods.halveDamage),
    setDamage: flag('ignoreDamagePenalties') ? null : defenderRuleMods.setDamage ?? base.setDamage,
    zeroOneDamage: flag('ignoreDamagePenalties') ? null : defenderRuleMods.zeroOneDamage ?? base.zeroOneDamage,
  }
}

/** "monster/vehicle" = either; "non-monster/vehicle" = neither of them. */
export function antiApplies(keyword: string, defenderKeywords: string[]): boolean {
  const negated = keyword.startsWith('non-')
  const any = (negated ? keyword.slice(4) : keyword).split('/').some(k => defenderKeywords.includes(k))
  return negated ? !any : any
}

const clamp = (p: number) => Math.min(5 / 6, Math.max(1 / 6, p))
const d6Threshold = (threshold: number | null) => threshold === null ? 0 : clamp((7 - threshold) / 6)

/** Final odds of one hit or wound die, after any "re-roll all"/"re-roll 1s". `fail` cannot be
 * re-rolled again; `open` is a failure never re-rolled, so a single "re-roll one" may still use it. */
interface Die { crit: number; hit: number; fail: number; open: number; baseCrit: number; baseHit: number }

function die(success: number, crit: number, rerollAll: boolean, rerollOf1: boolean | number): Die {
  const c = Math.min(1, crit)
  const s = Math.max(success, c) // a critical always succeeds
  const miss = 1 - s
  const rerolled = rerollAll ? miss : Math.min(miss, Number(rerollOf1) / 6)
  return {
    crit: c * (1 + rerolled),
    hit: (s - c) * (1 + rerolled),
    fail: rerolled * miss,
    open: miss - rerolled,
    baseCrit: c,
    baseHit: s - c,
  }
}

/** One face value of the Damage roll; `fresh` = not re-rolled yet, so it still may be. */
export interface DamageRoll { value: number; p: number; fresh: boolean }

/** The Damage roll after "re-roll 1s" / "re-roll all" (taken when below average), before modifiers. */
function damageRolls(expr: string, rerollAll: boolean, rerollOf1: boolean): { rolls: DamageRoll[]; base: DamageRoll[] } {
  const base = dicePmf(expr).map(([value, p]) => ({ value, p, fresh: true }))
  const match = expr.trim().toUpperCase().match(/^(\d*)D(\d+)([+-]\d+)?$/)
  if (!match || (!rerollAll && !rerollOf1)) return { rolls: base, base }
  const dice = match[1] ? parseInt(match[1]) : 1
  const bonus = match[3] ? parseInt(match[3]) : 0
  const mean = base.reduce((s, r) => s + r.value * r.p, 0)
  // With several dice, "re-roll 1s" re-rolls each die showing a 1; "re-roll all" re-rolls the roll.
  if (!rerollAll && dice > 1) {
    const one = damageRolls(`D${match[2]}`, false, true).rolls
    let sums: DamageRoll[] = [{ value: bonus, p: 1, fresh: true }]
    for (let i = 0; i < dice; i++) {
      const next = new Map<string, DamageRoll>()
      for (const x of sums) for (const y of one) {
        const value = x.value + y.value, fresh = x.fresh && y.fresh
        const found = next.get(`${value}:${fresh}`)
        if (found) found.p += x.p * y.p
        else next.set(`${value}:${fresh}`, { value, p: x.p * y.p, fresh })
      }
      sums = [...next.values()]
    }
    return { rolls: sums, base }
  }
  const again = (value: number) => rerollAll ? value < mean : value - bonus === 1
  const mass = base.filter(r => again(r.value)).reduce((s, r) => s + r.p, 0)
  return {
    rolls: [
      ...base.filter(r => !again(r.value)),
      ...base.map(r => ({ value: r.value, p: r.p * mass, fresh: false })),
    ],
    base,
  }
}

export interface AttackOptions {
  defenderKeywords?: string[]
  /** Models in the target unit, for [BLAST] / [CLEAVE]. */
  targetModels?: number
  /** [RAPID FIRE X] dice within half range, rolled with the Attacks ("1", "D3"). */
  extraAttacks?: string
}

export type Face = 'crit' | 'hit' | 'miss'

/** What each face (1..6, index 0..5) of a hit or wound die does: what the dice simulation reads.
 * `success` and `crit` are the chances before any re-roll and before `failed` (a face the target
 * makes fail) is taken out. */
function dieFaces(success: number, crit: number, failed: number = 0, critFails: boolean = false): Face[] {
  const top = (chance: number, lost: boolean) => {
    const count = Math.round(chance * 6) + (lost ? 1 : 0)
    return (f: number) => f > 6 - count && !(lost && f === failed)
  }
  const inTop = (chance: number) => failed > 6 - Math.round(chance * 6) - 1
  const isCrit = top(crit, critFails)
  const isHit = top(success, !!failed && inTop(success))
  return [1, 2, 3, 4, 5, 6].map(f => (isCrit(f) ? 'crit' : isHit(f) ? 'hit' : 'miss'))
}

/** The attack sequence of ONE copy of a weapon: what it can inflict and with what probability. */
export function weaponAttack(
  weapon: Weapon,
  defenderModel: ModelProfile,
  general: CombatModifiers = DEFAULT_MODS,
  { defenderKeywords = [], targetModels = 0, extraAttacks = '' }: AttackOptions = {},
) {
  const mods = modsForWeapon(general, weapon)
  const blastBonus = weapon.isBlast && !mods.noBlast ? getBlastBonusAttacks(targetModels) * (weapon.blastValue || 1) : 0
  // The same ability from two sources does not add up (confirmed by the user, not in core-rules): the best one applies.
  const cleaveTotal = Math.max(weapon.cleaveValue, mods.cleaveBonus)
  const cleaveBonus = cleaveTotal > 0 ? cleaveTotal * getBlastBonusAttacks(targetModels) : 0
  const flat = blastBonus + cleaveBonus
  const attacks = new Map<number, number>()
  let rolledA = dicePmf(weapon.A)
  if (mods.attacksSet !== null) rolledA = [[mods.attacksSet, 1]]
  else if (mods.rerollAttacks && rolledA.length > 1) {
    const mean = rolledA.reduce((s, [v, p]) => s + v * p, 0)
    const low = rolledA.filter(([v]) => v < mean).reduce((s, [, p]) => s + p, 0)
    rolledA = rolledA.map(([v, p]) => [v, (v < mean ? 0 : p) + low * p] as [number, number])
  }
  for (const [a, pa] of rolledA) {
    for (const [x, px] of extraAttacks ? dicePmf(extraAttacks) : [[0, 1]]) {
      // A penalty never takes the Attacks characteristic below 1; Blast and Cleave come on top.
      const own = Math.max(mods.attacksMod < 0 ? 1 : 0, Math.round(a + x + mods.attacksMod))
      const n = Math.max(0, own + flat)
      attacks.set(n, (attacks.get(n) ?? 0) + pa * px)
    }
  }
  const avgAttacks = [...attacks].reduce((s, [n, p]) => s + n * p, 0)

  const isMelee = weapon.range.trim().toLowerCase() === 'melee'
  // Cover and Stealth do the same and never add up; only cover can be ignored (WA016).
  const ignoresCover = weapon.isIgnoresCover || mods.ignoresCover
  const covered = !isMelee && (mods.stealth || (mods.benefitOfCover && !ignoresCover))
  const noReroll = {
    ...mods,
    // Cover is a BS penalty, so "ignore penalties to BS" drops it too.
    bsMod: mods.bsMod + (covered && !mods.ignoreBsWsPenalties ? 1 : 0),
    rerollAllHits: false,
    rerollHitsOf1: false,
  }
  // Snap shooting and Torrent allow no Hit re-rolls; Torrent has no Hit roll, so no criticals.
  const canRerollHits = !weapon.isTorrent && !mods.overwatchHit
  const critThreshold = mods.overwatchHit ? Math.max(mods.critThreshold, mods.overwatchThreshold) : mods.critThreshold
  const bsWs = mods.bsWsSet !== null && weapon.bsWs.trim() !== '*' ? `${mods.bsWsSet}+` : weapon.bsWs
  // A weapon that cannot hit at all (no BS/WS value) has no criticals either.
  const canHit = bsWs.trim() === '*' || parseStat(bsWs) !== null
  const face = mods.hitFailFace
  // Hit rolls the target makes fail, whatever the BS: "on 1-3", or one face.
  let success = Math.min(hitProbabilityWithMods(bsWs, noReroll, isMelee), (6 - mods.hitFailUpTo) / 6)
  let crit = canHit ? (7 - critThreshold) / 6 : 0
  if (face) {
    if (success >= (7 - face) / 6 - 1e-9) success -= 1 / 6
    if (face >= critThreshold) crit -= 1 / 6
  }
  if (mods.successfulHitsCritical) crit = success
  const hitDie = weapon.isTorrent
    ? die(1, 0, false, false)
    : die(success, crit, canRerollHits && mods.rerollAllHits, canRerollHits && mods.rerollHitsOf1)

  const failedFace = face && success < 1 && (7 - face) / 6 <= success + 1 / 6 + 1e-9 ? face : 0
  const critFails = !!face && face >= critThreshold && canHit && !mods.successfulHitsCritical
  const hitFaces = dieFaces(success, crit, failedFace, critFails)
  if (mods.successfulHitsCritical) hitFaces.forEach((x, i) => { if (x === 'hit') hitFaces[i] = 'crit' })
  /** Misses with a face up to this are re-rolled (6 = every miss). */
  const hitRerollUpTo = !canRerollHits ? 0 : mods.rerollAllHits ? 6 : mods.rerollHitsOf1 ? 1 : 0

  const defKw = defenderKeywords.map(k => k.toLowerCase())
  const conditionMet = (c?: KeywordCondition) =>
    !c || ((!c.anyOf?.length || c.anyOf.some(k => defKw.includes(k))) && !(c.noneOf ?? []).some(k => defKw.includes(k)))
  const cond = weapon.keywordConditions
  const isLethal = (weapon.isLethalHits && conditionMet(cond?.lethalHits)) || mods.lethalHitsBonus
  const ownSustained = conditionMet(cond?.sustainedHits)
  // A rule granting a fixed value of at least the dice's average is taken instead of the dice.
  const dice = ownSustained && weapon.sustainedHitsDice ? dicePmf(weapon.sustainedHitsDice).map(([value, p]) => ({ value, p })) : null
  const diceMean = dice ? dice.reduce((s, r) => s + r.value * r.p, 0) : 0
  const sustainedPmf = dice && mods.sustainedHitsBonus < diceMean
    ? dice
    : [{ value: Math.max(ownSustained && !dice ? weapon.sustainedHitsValue : 0, mods.sustainedHitsBonus), p: 1 }]
  const sustained = sustainedPmf.reduce((s, r) => s + r.value * r.p, 0)
  const devastating = (weapon.isDevastatingWounds && conditionMet(cond?.devastatingWounds)) || mods.devastatingWoundsBonus

  let critOn = mods.woundCritThreshold
  if (devastating) critOn = Math.min(critOn, 6)
  for (const entry of weapon.antiEntries) {
    if (antiApplies(entry.keyword, defKw)) critOn = Math.min(critOn, entry.threshold)
  }
  const rerollAllWounds = weapon.isTwinLinked || mods.rerollAllWounds
  const woundSuccess = woundProbabilityWithMods(weapon.S, defenderModel.T, {
    ...mods, rerollAllWounds: false, rerollWoundsOf1: false,
    woundMod: mods.woundMod + (weapon.isPsychic ? mods.psychicWoundMod : 0),
  })
  const allCritical = mods.successfulWoundsCritical
    || !!cond?.successfulWoundsCritical && conditionMet(cond.successfulWoundsCritical)
  // A 6 is always a Critical Wound: it only needs counting apart when something depends on it.
  if (allCritical || mods.critWoundApMod || mods.critWoundAp !== null) critOn = Math.min(critOn, 6)
  const woundDie = die(
    woundSuccess,
    Math.max(critOn <= 6 ? clamp((7 - critOn) / 6) : 0, allCritical ? woundSuccess : 0),
    rerollAllWounds,
    mods.rerollWoundsOf1And2 ? 2 : mods.rerollWoundsOf1,
  )

  const woundFaces = dieFaces(woundDie.baseCrit + woundDie.baseHit, woundDie.baseCrit)
  const woundRerollUpTo = rerollAllWounds ? 6 : mods.rerollWoundsOf1And2 ? 2 : mods.rerollWoundsOf1 ? 1 : 0

  const effectiveAP = Math.min(0, weapon.AP - mods.apMod) + mods.saveMod
    + (weapon.D.trim() === '1' ? mods.saveModDamage1 : 0)
  const ownInvSv = defenderModel.invSvRangedOnly && weapon.type === 'Melee' ? '' : defenderModel.invSv
  const pFailSave = saveFailProbability(effectiveSv(defenderModel.Sv, mods.setSave), effectiveInvSv(ownInvSv, mods.invulnerableSave), effectiveAP)

  const critAP = Math.min(
    effectiveAP,
    effectiveAP - mods.critWoundApMod,
    mods.critWoundAp === null ? effectiveAP : mods.critWoundAp + mods.saveMod,
  )
  const pFailCrit = critAP === effectiveAP ? pFailSave
    : saveFailProbability(effectiveSv(defenderModel.Sv, mods.setSave), effectiveInvSv(ownInvSv, mods.invulnerableSave), critAP)

  const damage = damageRolls(mods.damageSet === null ? weapon.D : String(mods.damageSet), mods.rerollAllDamage, mods.rerollDamageOf1)
  /** What "one Damage roll" becomes: a new roll, or an unmodified 6 (the highest face). */
  const damageAgain: DamageRoll[] = mods.sixOneDamage
    ? [{ value: Math.max(...damage.base.map(r => r.value)), p: 1, fresh: false }]
    : damage.base
  const dealt = (raw: number) => {
    // Changing or halving the characteristic comes before adding to or taking from it.
    const characteristic = mods.setDamage ?? (mods.halveDamage ? Math.ceil(raw / 2) : raw)
    const d = characteristic + mods.damageMod
    return Math.max(0, mods.damageReduction > 0 ? Math.max(d - mods.damageReduction, 1) : d)
  }
  const fnpThreshold = applicableFnp(weapon, mods)
  const fnp = d6Threshold(fnpThreshold)
  // Devastating Wounds inflict mortal wounds: the better of the two Feel No Pain covers them.
  const mortalFnp = Math.max(fnp, d6Threshold(mods.feelNoPainMortalThreshold))
  const meanDealt = (rolls: DamageRoll[]) => rolls.reduce((s, r) => s + dealt(r.value) * r.p, 0)

  // [LETHAL HITS] is optional: with Devastating Wounds, rolling to wound may be worth more.
  const cap = (raw: number, f: number) => Math.min(dealt(raw) * (1 - f), defenderModel.W || 1)
  const worth = (f: number) => damage.rolls.reduce((s, r) => s + cap(r.value, f) * r.p, 0)
  const autoWound = isLethal && (!devastating
    || pFailSave * worth(fnp) >= woundDie.hit * pFailSave * worth(fnp) + woundDie.crit * worth(mortalFnp) - 1e-12
    && pFailSave * worth(fnp) > 0)

  /** The dice behind the Attacks and Damage characteristics, for rolling them one by one. */
  const rolls = {
    attacks: mods.attacksSet === null ? weapon.A : String(mods.attacksSet),
    extraAttacks,
    attacksMod: mods.attacksMod,
    rerollAttacks: mods.attacksSet === null && mods.rerollAttacks,
    damage: mods.damageSet === null ? weapon.D : String(mods.damageSet),
    rerollAllDamage: mods.rerollAllDamage,
    rerollDamageOf1: mods.rerollDamageOf1,
    sixOneDamage: mods.sixOneDamage,
  }

  return {
    rolls, torrent: weapon.isTorrent, hitFaces, hitRerollUpTo, woundFaces, woundRerollUpTo,
    attacks, avgAttacks, blastBonus, cleaveBonus, hitDie, woundDie, autoWound, sustained, sustainedPmf, devastating,
    critOn, effectiveAP, pFailSave, pFailCrit, damage, damageAgain, dealt, meanDealt, fnp, mortalFnp,
    rerollOneHit: mods.rerollOneHit && canRerollHits,
    rerollOneWound: mods.rerollOneWound,
    rerollOneDamage: mods.rerollOneDamage || mods.sixOneDamage,
    sixOneHit: mods.sixOneHit && !weapon.isTorrent,
    sixOneWound: mods.sixOneWound,
    mortalPerWound: mods.mortalPerWound,
    /** Damage allocation counts the Critical Wounds with their own AP apart. */
    separateCrits: false,
    zeroOneDamage: mods.zeroOneDamage,
    fnpThreshold,
  }
}

export type WeaponAttack = ReturnType<typeof weaponAttack>

export interface CopyOutcome {
  /** Joint distribution of (unsaved normal wounds, critical wounds going mortal, probability,
   * critical wounds with their own AP) of one copy. */
  packets: Array<[number, number, number, number]>
  normal: number
  mortal: number
  pHitRerollUsed: number
  pWoundRerollUsed: number
}

const NEGLIGIBLE = 1e-13
// One-off abilities still unused, as bits of the state.
const HIT_REROLL = 1, WOUND_REROLL = 2, HIT_SIX = 4, WOUND_SIX = 8
const N = 16, M = N * 4096, C = M * 4096

/** Exact walk through every hit and wound die of one weapon copy. */
export function copyOutcome(a: WeaponAttack): CopyOutcome {
  type State = Map<number, number>
  const add = (s: State, k: number, p: number) => { if (p > NEGLIGIBLE) s.set(k, (s.get(k) ?? 0) + p) }
  const { woundDie: w, hitDie: h } = a

  function woundRoll(from: State): State {
    const to: State = new Map()
    for (const [k, p] of from) {
      const resolve = (crit: number, hit: number, p0: number, at: number) => {
        const mortal = a.devastating ? crit : 0
        const normalCrit = crit - mortal
        add(to, at + N, p0 * mortal)
        if (a.separateCrits) {
          add(to, at + C, p0 * normalCrit)
          add(to, at + M, p0 * hit * a.pFailSave)
          add(to, at, p0 * hit * (1 - a.pFailSave))
        } else {
          add(to, at + M, p0 * (hit * a.pFailSave + normalCrit * a.pFailCrit))
          add(to, at, p0 * (hit * (1 - a.pFailSave) + normalCrit * (1 - a.pFailCrit)))
        }
      }
      resolve(w.crit, w.hit, p, k)
      // A failed roll: turned into a 6, else re-rolled, else lost.
      if (k & WOUND_SIX) { resolve(1, 0, p * (w.fail + w.open), k - WOUND_SIX); continue }
      add(to, k, p * w.fail)
      if (k & WOUND_REROLL) {
        resolve(w.baseCrit, w.baseHit, p * w.open, k - WOUND_REROLL)
        add(to, k - WOUND_REROLL, p * w.open * (1 - w.baseCrit - w.baseHit))
      } else add(to, k, p * w.open)
    }
    return to
  }
  function autoWound(from: State): State {
    const to: State = new Map()
    for (const [k, p] of from) {
      add(to, k + M, p * a.pFailSave)
      add(to, k, p * (1 - a.pFailSave))
    }
    return to
  }
  const merge = (into: State, from: State, weight: number) => { for (const [k, p] of from) add(into, k, p * weight) }

  function attack(from: State): State {
    const out: State = new Map()
    const hitBranch = (s: State, crit: number, hit: number) => {
      if (hit > 0) merge(out, woundRoll(s), hit)
      if (crit > 0) {
        let c = a.autoWound ? autoWound(s) : woundRoll(s)
        // The extra hits: as many wound rolls as the Sustained Hits value (or its dice) says.
        let rolled = 0
        for (const r of a.sustainedPmf) {
          for (; rolled < r.value; rolled++) c = woundRoll(c)
          merge(out, c, crit * r.p)
        }
      }
    }
    hitBranch(from, h.crit, h.hit)
    const six: State = new Map(), reroll: State = new Map(), none: State = new Map()
    for (const [k, p] of from) {
      if (k & HIT_SIX) add(six, k - HIT_SIX, p)
      else if (k & HIT_REROLL) add(reroll, k, p)
      else add(none, k, p)
    }
    if (six.size && h.fail + h.open > 0) hitBranch(six, h.fail + h.open, 0)
    // Nothing failed: still unused.
    else for (const [k, p] of six) add(out, k + HIT_SIX, p)
    merge(out, none, h.fail + h.open)
    merge(out, reroll, h.fail)
    if (reroll.size && h.open > 0) {
      const used: State = new Map()
      for (const [k, p] of reroll) add(used, k - HIT_REROLL, p * h.open)
      hitBranch(used, h.baseCrit, h.baseHit)
      merge(out, used, 1 - h.baseCrit - h.baseHit)
    }
    return out
  }

  const flags = (a.rerollOneHit ? HIT_REROLL : 0) + (a.rerollOneWound ? WOUND_REROLL : 0)
    + (a.sixOneHit ? HIT_SIX : 0) + (a.sixOneWound ? WOUND_SIX : 0)
  let state: State = new Map([[flags, 1]])
  const total: State = new Map()
  const most = Math.max(0, ...a.attacks.keys())
  for (let i = 0; i <= most; i++) {
    const p = a.attacks.get(i)
    if (p) merge(total, state, p)
    if (i < most) state = attack(state)
  }

  const packets = new Map<number, number>()
  let normal = 0, mortal = 0, hitUsed = 0, woundUsed = 0
  for (const [k, p] of total) {
    const c = Math.floor(k / C), n = Math.floor(k / M) % 4096, m = Math.floor(k / N) % 4096
    const id = (c * 4096 + n) * 4096 + m
    packets.set(id, (packets.get(id) ?? 0) + p)
    normal += (n + c) * p
    mortal += m * p
    if (flags & HIT_REROLL && !(k & HIT_REROLL)) hitUsed += p
    if (flags & WOUND_REROLL && !(k & WOUND_REROLL)) woundUsed += p
  }
  return {
    packets: [...packets].map(([k, p]) => [
      Math.floor(k / 4096) % 4096, k % 4096, p, Math.floor(k / 16777216),
    ]),
    normal, mortal, pHitRerollUsed: hitUsed, pWoundRerollUsed: woundUsed,
  }
}

/** Successful Wound rolls of `copies` weapons, as a distribution: what "1 mortal wound per wound" uses. */
export function woundCount(a: WeaponAttack, copies: number): Array<[number, number]> {
  const one = copyOutcome({ ...a, devastating: false, pFailSave: 1, pFailCrit: 1, separateCrits: false }).packets
  let out = new Map([[0, 1]])
  for (let i = 0; i < copies; i++) {
    const next = new Map<number, number>()
    for (const [x, px] of out) for (const [n, , p] of one) {
      if (px * p > NEGLIGIBLE) next.set(x + n, (next.get(x + n) ?? 0) + px * p)
    }
    out = next
  }
  return [...out]
}

/** Expected values of one weapon copy, step by step. Damage here is gross: nothing is discarded
 * for overkill — what the defender actually loses is computed in `distribution.ts`. */
export function calculateDamage(
  weapon: Weapon,
  defenderModel: ModelProfile,
  mods: CombatModifiers = DEFAULT_MODS,
  defenderKeywords: string[] = [],
  targetModels: number = 0,
  extraAttacks: string = '',
): DamageBreakdown {
  const a = weaponAttack(weapon, defenderModel, mods, { defenderKeywords, targetModels, extraAttacks })
  const out = copyOutcome(a)
  const { avgAttacks, hitDie: h, woundDie: w } = a

  const hitUsed = out.pHitRerollUsed
  const critHits = avgAttacks * h.crit + hitUsed * h.baseCrit
  const plainHits = avgAttacks * h.hit + hitUsed * h.baseHit
  const sustainedExtraHits = critHits * a.sustained
  const expectedHits = critHits + plainHits + sustainedExtraHits
  const rerollExtraHits = avgAttacks * (h.crit + h.hit - h.baseCrit - h.baseHit) + hitUsed * (h.baseCrit + h.baseHit)

  const autoWounds = a.autoWound ? critHits : 0
  const woundRolls = expectedHits - autoWounds
  const woundUsed = out.pWoundRerollUsed
  const pWound = w.crit + w.hit
  const critWounds = a.critOn <= 6 ? woundRolls * w.crit + woundUsed * w.baseCrit : 0
  const expectedWounds = autoWounds + woundRolls * pWound + woundUsed * (w.baseCrit + w.baseHit)
  const rerollExtraWounds = woundRolls * (pWound - w.baseCrit - w.baseHit) + woundUsed * (w.baseCrit + w.baseHit)

  const failedSaves = out.normal + out.mortal
  const avgDamagePerWound = a.meanDealt(a.damage.rolls)
  const gain = a.rerollOneDamage ? rerollOneDamageGain(a, out.packets) : 0
  const damageBeforeFNP = failedSaves * avgDamagePerWound + gain
  const expectedTotalDamage =
    (out.normal * avgDamagePerWound + gain) * (1 - a.fnp) + out.mortal * avgDamagePerWound * (1 - a.mortalFnp)

  return {
    weaponName: weapon.name,
    avgAttacks,
    blastBonusAttacks: a.blastBonus > 0 ? a.blastBonus : undefined,
    cleaveBonusAttacks: a.cleaveBonus > 0 ? a.cleaveBonus : undefined,
    hitProbability: h.crit + h.hit,
    expectedHits,
    sustainedExtraHits,
    rerollExtraHits,
    woundProbability: pWound,
    expectedWounds,
    autoWoundsFromCrits: autoWounds,
    antiCritWounds: critWounds,
    rerollExtraWounds,
    saveFailProbability: a.pFailSave,
    expectedFailedSaves: failedSaves,
    devastatingWoundsSaved: out.mortal,
    avgDamagePerWound,
    rerollExtraDamage: (failedSaves * (avgDamagePerWound - a.meanDealt(a.damage.base)) + gain) * (1 - a.fnp),
    damageBeforeFNP,
    feelNoPainThreshold: a.fnpThreshold,
    fnpProbability: damageBeforeFNP > 0 ? 1 - expectedTotalDamage / damageBeforeFNP : a.fnp,
    expectedTotalDamage,
    effectiveAP: a.effectiveAP,
  }
}
