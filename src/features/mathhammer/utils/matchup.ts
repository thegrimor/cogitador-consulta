import type { Datasheet, Weapon, CombatType, ModelProfile } from '@/types'
import type { CombatModifiers, ModifierRule } from '../types'
import { isCharacterDatasheet } from '@/core/utils/roster'
import { resolveModifiers, mergeMods, combineAttackerMods, modsForWeapon, dicePmf, DEFAULT_MODS } from './mathhammer'
import { isRuleApplicable, type RuleVisibilityContext } from './deriveRules'
import { unitKeywords, reachesModels } from './unitKeywords'
import type { WeaponGroup } from './distribution'
import type { GroupWithMods } from './defenderGroups'
import type { AllocationRequest } from './allocationRequest'
import type { MortalPmf } from './mortals'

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

/** What the unit's weapons get, what the attached character's get and the penalties put on both. */
export function attackerModifiers(activeIds: string[], scope: ModifierRule[], side: MatchupSide) {
  // Penalties put on the attacker are a source of their own, so "ignore penalties" can tell them apart.
  const own = scope.filter(r => !r.onMarkedEnemy)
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
    model: front ? { ...base, T: front.T, W: front.W, Sv: front.Sv, invSv: front.invSv, invSvRangedOnly: front.invSvRangedOnly } : base,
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
}

export const meltaDamage = (s: Pick<VolleyShot, 'weapon' | 'melta'>) => s.melta && s.weapon.isMelta ? s.weapon.meltaValue : 0
export const rapidFireAttacks = (s: Pick<VolleyShot, 'weapon' | 'rapidFire'>) =>
  s.rapidFire && s.weapon.rapidFireValue !== '' ? String(s.weapon.rapidFireValue) : ''

const armed = (mods: CombatModifiers, s: VolleyShot, overwatch: boolean): CombatModifiers =>
  ({ ...mods, damageMod: mods.damageMod + meltaDamage(s), overwatchHit: overwatch })

const ONCE = ['sixOneHit', 'sixOneWound', 'sixOneDamage', 'oneWeaponAttacks'] as const
const meanOf = (expr: string) => dicePmf(expr).reduce((t, [v, p]) => t + v * p, 0)

/**
 * The shots as weapon groups. What is used once ("turn one roll into a 6", "one weapon gets...")
 * goes to a single copy of the hardest-hitting weapon that has it, split from the rest.
 */
/** A weapon group and where it came from: which shot, and what only this copy gets. */
export interface VolleyGroup extends WeaponGroup {
  shot: number
  special: Partial<CombatModifiers> & { extraOwnAttacks?: number }
}

export function volleyGroups(shots: VolleyShot[], mods: CombatModifiers, leaderMods: CombatModifiers, overwatch: boolean): VolleyGroup[] {
  const own = shots.map(s => modsForWeapon(armed(s.fromCharacter ? leaderMods : mods, s, overwatch), s.weapon))
  const taken = new Map<number, Set<typeof ONCE[number]>>()
  for (const key of ONCE) {
    let best = -1
    own.forEach((m, i) => {
      const ranged = shots[i].weapon.type !== 'Melee'
      if (!m[key] || shots[i].count < 1 || (key === 'oneWeaponAttacks' && !ranged)) return
      if (best < 0 || meanOf(shots[i].weapon.D) > meanOf(shots[best].weapon.D)) best = i
    })
    if (best >= 0) taken.set(best, (taken.get(best) ?? new Set()).add(key))
  }
  return shots.flatMap((s, i) => {
    const keys = taken.get(i)
    const group = (qty: number, once: boolean): VolleyGroup => {
      const special = {
        sixOneHit: once && !!keys?.has('sixOneHit'),
        sixOneWound: once && !!keys?.has('sixOneWound'),
        sixOneDamage: once && !!keys?.has('sixOneDamage'),
        oneWeaponAttacks: 0,
        extraOwnAttacks: once && keys?.has('oneWeaponAttacks') ? own[i].oneWeaponAttacks : 0,
      }
      return { weapon: s.weapon, mods: withSpecial(own[i], special), qty, extraAttacks: rapidFireAttacks(s), shot: i, special }
    }
    if (!keys) return [group(s.count, false)]
    return s.count > 1 ? [group(1, true), group(s.count - 1, false)] : [group(s.count, true)]
  })
}

function withSpecial(mods: CombatModifiers, { extraOwnAttacks = 0, ...special }: VolleyGroup['special']): CombatModifiers {
  return { ...mods, ...special, attacksMod: mods.attacksMod + extraOwnAttacks }
}

/** The same volley against a defender with more than one kind of model. */
export function allocationRequest(shots: VolleyShot[], volley: VolleyGroup[], options: {
  groups: GroupWithMods[]
  defenderKeywords: string[]
  overwatch: boolean
  precision: boolean
  order: string[] | null
  mortals?: MortalPmf | null
}): AllocationRequest {
  return {
    weapons: volley.map(({ weapon, mods, qty, extraAttacks }) => ({ weapon, mods, qty, extraAttacks, precision: options.precision })),
    groups: options.groups,
    mods: volley.map(v => {
      const s = shots[v.shot]
      return options.groups.map(g =>
        withSpecial(modsForWeapon(armed(s.fromCharacter ? g.leader : g.unit, s, options.overwatch), s.weapon), v.special))
    }),
    defenderKeywords: options.defenderKeywords,
    order: options.order,
    mortals: options.mortals,
  }
}
