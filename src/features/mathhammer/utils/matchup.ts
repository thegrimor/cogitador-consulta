import type { Datasheet, Weapon, CombatType, ModelProfile } from '@/types'
import type { CombatModifiers, ModifierRule } from '../types'
import { isCharacterDatasheet, weaponBaseName } from '@/core/utils/roster'
import { resolveModifiers, mergeMods, combineAttackerMods, DEFAULT_MODS } from './mathhammer'
import { isRuleApplicable, type RuleVisibilityContext } from './deriveRules'
import { unitKeywords, reachesModels } from './unitKeywords'
import type { WeaponGroup } from './distribution'
import type { GroupWithMods } from './defenderGroups'
import type { AllocationRequest } from './allocationRequest'

// De lo elegido (unidades, armas, reglas activas) a lo que se calcula. La página de Mathhammer y
// el chat del backend pasan por aquí: ninguno combina modificadores por su cuenta.

export interface MatchupSide {
  unit: Datasheet | null
  character: Datasheet | null
  enhancementId: string | null
}

export function scopeRules(input: {
  attacker: MatchupSide
  defender: MatchupSide
  attackerRules: ModifierRule[]
  defenderRules: ModifierRule[]
  weapons: Weapon[]
  combatType: CombatType
}) {
  const { attacker, defender, weapons, combatType } = input
  const keywords = (side: MatchupSide) => side.unit ? unitKeywords(side.unit, side.character) : []
  const defenderKeywords = keywords(defender)
  const antiKeywords = weapons.flatMap(w => w.antiEntries.map(e => e.keyword))
  const attackerContext: RuleVisibilityContext = {
    isAttacker: true,
    enhancementId: attacker.enhancementId,
    combatType,
    anySelectedHeavy: weapons.some(w => w.isHeavy),
    anySelectedLance: weapons.some(w => w.isLance),
    anySelectedTorrent: weapons.some(w => w.isTorrent),
    anySelectedIndirect: weapons.some(w => w.isIndirectFire),
    anySelectedPsychic: weapons.some(w => w.isPsychic),
    weaponAntiKeywords: antiKeywords,
    defenderKeywords,
    attackerKeywords: keywords(attacker),
  }
  const defenderContext: RuleVisibilityContext = {
    isAttacker: false,
    hasCharacter: !!defender.character,
    isCharacterUnit: !!defender.unit && isCharacterDatasheet(defender.unit),
    enhancementId: defender.enhancementId,
    combatType,
    anySelectedHeavy: false,
    anySelectedLance: false,
    anySelectedTorrent: false,
    anySelectedIndirect: false,
    anySelectedPsychic: false,
    weaponAntiKeywords: [],
    // For a defender's rule, "the target" is the defender itself.
    defenderKeywords,
    attackerKeywords: defenderKeywords,
  }
  return {
    attackerScope: input.attackerRules.filter(r => isRuleApplicable(r, attackerContext)),
    defenderScope: input.defenderRules.filter(r => isRuleApplicable(r, defenderContext)),
    defenderKeywords,
    antiKeywords,
  }
}

const isWeaponRule = (r: ModifierRule) => !!(r.weapons?.length || r.weaponsWith?.length)

function reachesWeapon(rule: ModifierRule, weapon: Weapon): boolean {
  const name = weaponBaseName(weapon.name)
  const has = { torrent: weapon.isTorrent, melta: weapon.isMelta, psychic: weapon.isPsychic, blast: weapon.isBlast }
  return !!rule.weapons?.some(w => name.startsWith(weaponBaseName(w))) || !!rule.weaponsWith?.some(k => has[k])
}

/** What the active rules about particular weapons add to this one, if any does. */
export function weaponModifiers(
  activeIds: string[], scope: ModifierRule[], side: MatchupSide, weapon: Weapon, fromCharacter: boolean,
): CombatModifiers | undefined {
  const rules = scope.filter(r => activeIds.includes(r.id) && !r.onMarkedEnemy && reachesWeapon(r, weapon)
    // With a character attached, "this model's weapon" is only the weapon of whoever has the rule.
    && !(r.bearerOnly && side.character && !!r.leaderDatasheetId !== fromCharacter))
  return rules.length ? resolveModifiers(rules.map(r => r.id), rules) : undefined
}

/** What the unit's weapons get, what the attached character's get and the penalties put on both. */
export function attackerModifiers(activeIds: string[], scope: ModifierRule[], side: MatchupSide) {
  // Penalties put on the attacker are a source of their own, so "ignore penalties" can tell them apart.
  // Rules about particular weapons are added per weapon, in `weaponModifiers`.
  const own = scope.filter(r => !r.onMarkedEnemy && !isWeaponRule(r))
  const debuffs = resolveModifiers(activeIds, scope.filter(r => r.onMarkedEnemy))
  const unitMods = resolveModifiers(activeIds, own.filter(r => !r.bearerOnly && reachesModels(r, side.unit)))
  const characterMods = resolveModifiers(activeIds, own.filter(r => !r.bearerOnly && reachesModels(r, side.character)))
  const bearerMods = resolveModifiers(activeIds, own.filter(r => r.bearerOnly))
  // With no character attached the unit is the bearer.
  const unit = side.character ? unitMods : combineAttackerMods(unitMods, bearerMods)
  const leader = side.character ? combineAttackerMods(characterMods, bearerMods) : unit
  return { unit, leader, debuffs }
}

/**
 * The defender profile the per-weapon figures are computed against (the picked one, or else the
 * first group of bodyguards) and the modifiers that apply against it.
 */
export function frontTarget(
  groups: GroupWithMods[],
  base: ModelProfile,
  attacker: ReturnType<typeof attackerModifiers>,
  overwatch: boolean,
  pickedLine: string | null = null,
) {
  const front = groups.find(g => pickedLine !== null && g.lines.includes(pickedLine))
    ?? groups.find(g => g.bodyguard) ?? groups[0]
  const alone = (mods: CombatModifiers) => mergeMods(DEFAULT_MODS, mods, DEFAULT_MODS, attacker.debuffs)
  return {
    model: front ? { ...base, T: front.T, W: front.W, Sv: front.Sv, invSv: front.invSv } : base,
    mods: { ...(front?.unit ?? alone(attacker.unit)), overwatchHit: overwatch },
    leaderMods: { ...(front?.leader ?? alone(attacker.leader)), overwatchHit: overwatch },
  }
}

export interface VolleyShot {
  weapon: Weapon
  count: number
  fromCharacter: boolean
  /** Within half range: [MELTA X] and [RAPID FIRE X] of this weapon apply. */
  melta?: boolean
  rapidFire?: boolean
  /** From `weaponModifiers`. */
  extra?: CombatModifiers
}

export const meltaDamage = (s: Pick<VolleyShot, 'weapon' | 'melta'>) => s.melta && s.weapon.isMelta ? s.weapon.meltaValue : 0
export const rapidFireAttacks = (s: Pick<VolleyShot, 'weapon' | 'rapidFire'>) =>
  s.rapidFire && s.weapon.rapidFireValue !== '' ? String(s.weapon.rapidFireValue) : ''

const armed = (base: CombatModifiers, s: VolleyShot, overwatch: boolean): CombatModifiers => {
  const mods = s.extra ? combineAttackerMods(base, s.extra) : base
  return { ...mods, damageMod: mods.damageMod + meltaDamage(s), overwatchHit: overwatch }
}

export function volleyGroups(shots: VolleyShot[], mods: CombatModifiers, leaderMods: CombatModifiers, overwatch: boolean): WeaponGroup[] {
  return shots.map(s => ({
    weapon: s.weapon,
    mods: armed(s.fromCharacter ? leaderMods : mods, s, overwatch),
    qty: s.count,
    extraAttacks: rapidFireAttacks(s),
  }))
}

/** The same volley against a defender with more than one kind of model. */
export function allocationRequest(shots: VolleyShot[], volley: WeaponGroup[], options: {
  groups: GroupWithMods[]
  defenderKeywords: string[]
  overwatch: boolean
  precision: boolean
  order: string[] | null
}): AllocationRequest {
  return {
    weapons: volley.map(g => ({ ...g, precision: options.precision })),
    groups: options.groups,
    mods: shots.map(s => options.groups.map(g => armed(s.fromCharacter ? g.leader : g.unit, s, options.overwatch))),
    defenderKeywords: options.defenderKeywords,
    order: options.order,
  }
}
