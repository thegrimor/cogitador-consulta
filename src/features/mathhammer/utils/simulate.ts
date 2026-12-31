import type { GameData, Datasheet, Weapon, CombatType, RosterEntry } from '@/types'
import type { ModifierRule, PanelSelection } from '../types'
import { resolveWeaponQuantities, weaponKeyResolver, weaponBaseName } from '@/core/utils/roster'
import { calculateDamage, resolveModifiers, mergeMods, combineAttackerMods, getInnateFeelNoPain, DEFAULT_MODS } from './mathhammer'
import { deriveModifierRules, deriveDebuffRules, isRuleApplicable, type RuleVisibilityContext } from './deriveRules'
import { damageDistribution, type WeaponGroup } from './distribution'
import { allocationDistribution } from './allocation'
import { defenderGroups, modelLines } from './defenderGroups'
import { unitKeywords, reachesModels } from './unitKeywords'
import { isCharacterDatasheet } from '@/core/utils/roster'
import { ownAbilityIds, hasAbilityNamed } from './defaults'
import { legalShots } from './closeQuarters'
import { stratagemsFor, enhancementsFor, charactersFor } from './panelScope'

// El cálculo de la página de Mathhammer sin interfaz, para el chat del backend. Mismas reglas por
// defecto que la página; la diferencia es que aquí las armas salen del equipo inicial de la ficha
// (la página deja que el jugador las elija a mano).

export interface SimulationRequest {
  attacker: {
    unit: Datasheet
    models?: number
    detachmentIds?: string[]
    character?: Datasheet | null
    enhancementId?: string | null
    /** Sin esto se usa el equipo inicial. */
    weapons?: { name: string; count?: number }[]
  }
  defender: {
    unit: Datasheet
    models?: number
    detachmentIds?: string[]
  }
  combatType: CombatType
  /** Nombres de reglas a activar además de las automáticas (estratagemas, posturas, cobertura...). */
  rules?: string[]
  /** A media distancia: activa Rapid Fire y Melta. */
  halfRange?: boolean
  overwatch?: boolean
}

export interface SimulatedWeapon {
  name: string
  count: number
  fromCharacter: boolean
  damage: number
  /** Otros perfiles de la misma arma que no se han usado. */
  otherProfiles: string[]
}

export interface SimulationResult {
  attackerModels: number
  defenderModels: number
  weapons: SimulatedWeapon[]
  totalDamage: number
  totalKills: number
  percentile10: number
  percentile90: number
  /** Solo con un objetivo de una miniatura. */
  killProbability: number | null
  activeRules: string[]
  availableRules: string[]
  warnings: string[]
}

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

interface Candidate { weapon: Weapon; count: number; fromCharacter: boolean; group: string }

function weaponsFor(
  unit: Datasheet,
  models: number,
  combatType: CombatType,
  requested: { name: string; count?: number }[] | undefined,
  fromCharacter: boolean,
  matched: Set<string>,
): Candidate[] {
  const entry = {
    id: 'sim', datasheetId: unit.id, modelCount: models, wargearSelections: {}, weaponOptionSelections: {},
  } as unknown as RosterEntry
  const loadout = resolveWeaponQuantities(unit, entry)
  const keyOf = weaponKeyResolver(unit)
  const inPhase = unit.weapons.filter(w => (w.range.trim().toLowerCase() === 'melee') === (combatType === 'melee'))
  const owner = fromCharacter ? 'char' : 'unit'

  if (!requested) {
    return inPhase.flatMap(w => {
      const count = loadout.get(keyOf(w.name)) ?? 0
      return count > 0 ? [{ weapon: w, count, fromCharacter, group: `${owner}:${weaponBaseName(w.name)}` }] : []
    })
  }

  return requested.flatMap(req => {
    const exact = inPhase.filter(w => plain(w.name) === plain(req.name))
    const found = exact.length ? exact : inPhase.filter(w => plain(w.name).includes(plain(req.name)))
    if (found.length) matched.add(req.name)
    return found.map(w => ({
      weapon: w,
      count: req.count ?? loadout.get(keyOf(w.name)) ?? 1,
      fromCharacter,
      group: `${owner}:${plain(req.name)}`,
    }))
  })
}

export function simulate(gameData: GameData, request: SimulationRequest): SimulationResult {
  const { attacker, defender, combatType } = request
  const warnings: string[] = []
  const character = attacker.character ?? null
  const attackerModels = attacker.models ?? (attacker.unit.modelCountMin || 1)
  const defenderModels = defender.models ?? (defender.unit.modelCountMin || 1)

  if (character && !charactersFor(gameData, attacker.unit, attacker.detachmentIds ?? [], null)
    .some(c => c.datasheet.id === character.id)) {
    warnings.push(`${character.name} no puede unirse a ${attacker.unit.name} según los datos.`)
  }

  function scopeFor(side: { unit: Datasheet; detachmentIds?: string[] }, char: Datasheet | null, enhancementId: string | null) {
    const detachmentIds = side.detachmentIds ?? []
    const selection: PanelSelection = {
      factionId: side.unit.factionId, detachmentIds, datasheetId: side.unit.id,
      characterId: char?.id ?? null, enhancementId,
    }
    return {
      selection,
      detachmentAbilities: gameData.detachmentAbilities.filter(a => detachmentIds.includes(a.detachmentId)),
      applicableStratagems: stratagemsFor(gameData, side.unit, detachmentIds),
      selectedUnit: side.unit,
      selectedCharacter: char,
      rosterIds: null,
    }
  }

  let enhancementId = attacker.enhancementId ?? null
  if (enhancementId) {
    const allowed = enhancementsFor(gameData, attacker.unit, {
      characterId: character?.id ?? null, detachmentIds: attacker.detachmentIds ?? [],
    })
    if (!allowed.some(e => e.id === enhancementId)) {
      warnings.push('Esa mejora no la puede llevar esta unidad con esos destacamentos; no se ha aplicado.')
      enhancementId = null
    }
  }

  const defenderScopeInput = scopeFor(defender, null, null)
  // Las penalizaciones que el defensor puede poner al atacante se ofrecen en su lado.
  const attackerRules = [
    ...deriveModifierRules(gameData, scopeFor(attacker, character, enhancementId)),
    ...deriveDebuffRules(gameData, defenderScopeInput),
  ]
  const defenderRules = deriveModifierRules(gameData, defenderScopeInput)

  // Armas
  const matched = new Set<string>()
  const candidates = [
    ...weaponsFor(attacker.unit, attackerModels, combatType, attacker.weapons, false, matched),
    ...(character ? weaponsFor(character, 1, combatType, attacker.weapons, true, matched) : []),
  ]
  for (const req of attacker.weapons ?? []) {
    if (!matched.has(req.name)) {
      warnings.push(`No hay ningún arma de ${combatType === 'melee' ? 'combate' : 'disparo'} que se llame «${req.name}».`)
    }
  }

  const defenderKeywords = unitKeywords(defender.unit, null)
  const attackerCtx: RuleVisibilityContext = {
    isAttacker: true,
    enhancementId,
    combatType,
    anySelectedHeavy: candidates.some(c => c.weapon.isHeavy),
    anySelectedLance: candidates.some(c => c.weapon.isLance),
    anySelectedTorrent: candidates.some(c => c.weapon.isTorrent),
    anySelectedIndirect: candidates.some(c => c.weapon.isIndirectFire),
    anySelectedPsychic: candidates.some(c => c.weapon.isPsychic),
    weaponAntiKeywords: candidates.flatMap(c => c.weapon.antiEntries.map(e => e.keyword)),
    defenderKeywords,
    attackerKeywords: unitKeywords(attacker.unit, character),
  }
  const defenderCtx: RuleVisibilityContext = {
    isAttacker: false,
    hasCharacter: false,
    isCharacterUnit: isCharacterDatasheet(defender.unit),
    enhancementId: null,
    combatType,
    anySelectedHeavy: false,
    anySelectedLance: false,
    anySelectedTorrent: false,
    anySelectedIndirect: false,
    anySelectedPsychic: false,
    weaponAntiKeywords: [],
    defenderKeywords,
    attackerKeywords: defenderKeywords,
  }
  const attackerScope = attackerRules.filter(r => isRuleApplicable(r, attackerCtx))
  const defenderScope = defenderRules.filter(r => isRuleApplicable(r, defenderCtx))

  const attackerIds = new Set([
    ...ownAbilityIds(attackerScope, 'datasheetId', attacker.unit.id),
    ...ownAbilityIds(attackerScope, 'leaderDatasheetId', character?.id ?? null),
    ...attackerScope.filter(r => enhancementId && r.enhancementId === enhancementId && !r.optIn && !r.isOption).map(r => r.id),
  ])
  const defenderIds = new Set(ownAbilityIds(defenderScope, 'datasheetId', defender.unit.id))

  // Reglas pedidas por nombre
  for (const wanted of request.rules ?? []) {
    const all = [
      ...attackerScope.map(rule => ({ rule, ids: attackerIds })),
      ...defenderScope.map(rule => ({ rule, ids: defenderIds })),
    ]
    const exact = all.filter(x => plain(x.rule.label) === plain(wanted))
    const found = exact.length ? exact : all.filter(x => plain(x.rule.label).includes(plain(wanted)))
    const labels = [...new Set(found.map(x => x.rule.label))]
    if (labels.length === 1) found[0].ids.add(found[0].rule.id)
    else if (labels.length > 1) warnings.push(`«${wanted}» coincide con varias reglas, elige una: ${labels.join('; ')}.`)
    else warnings.push(`«${wanted}» no se puede aplicar: no está en juego aquí o no tiene efecto calculable.`)
  }

  // Igual que la página: cada bloque de modificadores por separado.
  const attackerList = [...attackerIds]
  const ownRules = attackerScope.filter(r => !r.onMarkedEnemy)
  const debuffs = resolveModifiers(attackerList, attackerScope.filter(r => r.onMarkedEnemy))
  const unitMods = resolveModifiers(attackerList, ownRules.filter(r => !r.bearerOnly && reachesModels(r, attacker.unit)))
  const characterMods = resolveModifiers(attackerList, ownRules.filter(r => !r.bearerOnly && reachesModels(r, character)))
  const bearerMods = resolveModifiers(attackerList, ownRules.filter(r => r.bearerOnly))
  const attackerUnit = character ? unitMods : combineAttackerMods(unitMods, bearerMods)
  const attackerLeader = character ? combineAttackerMods(characterMods, bearerMods) : attackerUnit

  const groups = defenderGroups({
    unit: defender.unit,
    unitLines: modelLines(defender.unit, defenderModels),
    character: null,
    characterLines: [],
    rules: defenderScope,
    activeIds: [...defenderIds],
    bearers: {},
    attackerUnit,
    attackerLeader,
    debuffs,
    protectBoss: true,
    stealth: hasAbilityNamed(defender.unit, 'Stealth'),
  })
  const front = groups.find(g => g.bodyguard) ?? groups[0]
  const model = front
    ? { ...defender.unit.models[0], T: front.T, W: front.W, Sv: front.Sv, invSv: front.invSv }
    : defender.unit.models[0]
  const targets = groups.reduce((t, g) => t + g.count, 0) || defenderModels
  const overwatchHit = request.overwatch === true && combatType === 'ranged'
  const meltaBonus = (w: Weapon) => request.halfRange && w.isMelta ? w.meltaValue : 0
  const withExtras = (mods: typeof DEFAULT_MODS, w: Weapon) => ({ ...mods, damageMod: mods.damageMod + meltaBonus(w), overwatchHit })
  const frontMods = (fromCharacter: boolean) =>
    (fromCharacter ? front?.leader : front?.unit)
      ?? mergeMods(DEFAULT_MODS, fromCharacter ? attackerLeader : attackerUnit, DEFAULT_MODS, debuffs)
  const rapidFire = (w: Weapon) => request.halfRange && w.rapidFireValue !== '' ? String(w.rapidFireValue) : ''

  const scored = candidates.map(c => ({
    ...c,
    calc: calculateDamage(c.weapon, model, withExtras(frontMods(c.fromCharacter), c.weapon), defenderKeywords, targets, rapidFire(c.weapon)),
  }))

  // Un arma con varios perfiles solo dispara con uno: se usa el que más daño hace a este objetivo.
  const byGroup = new Map<string, typeof scored>()
  for (const s of scored) byGroup.set(s.group, [...(byGroup.get(s.group) ?? []), s])
  const best = [...byGroup.values()].map(profiles => {
    const [best, ...rest] = [...profiles].sort((a, b) => b.calc.expectedTotalDamage - a.calc.expectedTotalDamage)
    return { ...best, otherProfiles: rest.map(r => r.weapon.name) }
  })

  // Cada miniatura dispara sus pistolas o sus otras armas: lo que no cabe se queda fuera.
  const chosen = legalShots(best, { unit: attacker.unit, character, models: attackerModels })
  const dropped = best.filter(b => !chosen.some(c => c.group === b.group)).map(b => b.weapon.name)
  if (dropped.length) warnings.push(`Sin disparar (una miniatura usa pistolas u otras armas, no ambas): ${dropped.join(', ')}.`)

  // La distribución exacta, con el reparto de daño si el objetivo tiene más de un tipo de miniatura.
  const volley: WeaponGroup[] = chosen.map(c => ({
    weapon: c.weapon, mods: withExtras(frontMods(c.fromCharacter), c.weapon), qty: c.count, extraAttacks: rapidFire(c.weapon),
  }))
  const distribution = groups.length > 1
    ? allocationDistribution({
      weapons: volley,
      groups,
      modsFor: (w, g) => withExtras(chosen[w].fromCharacter ? groups[g].leader : groups[g].unit, chosen[w].weapon),
      defenderKeywords,
    })
    : damageDistribution(volley, model, targets, { defenderKeywords })
  /** El menor daño que se alcanza con probabilidad `q`. */
  const percentile = (q: number) => {
    let sum = 0
    const at = distribution.damage.findIndex(p => (sum += p) >= q - 1e-9)
    return at < 0 ? distribution.damage.length - 1 : at
  }

  const active = (rules: ModifierRule[], ids: Set<string>) => rules.filter(r => ids.has(r.id))
  const describe = (r: ModifierRule, side: string) =>
    `${r.label}${r.isStratagem ? ` (estratagema, ${r.cpCost ?? '?'} PE)` : ''}${r.sourceUnitName ? ` (de ${r.sourceUnitName})` : ''} [${side}]`
  const activeRules = [
    ...active(attackerScope, attackerIds).map(r => describe(r, 'atacante')),
    ...active(defenderScope, defenderIds).map(r => describe(r, 'defensor')),
  ]
  const innateFnp = getInnateFeelNoPain(defender.unit)
  if (innateFnp !== null) activeRules.push(`Feel No Pain ${innateFnp}+ propio [defensor]`)
  if (hasAbilityNamed(defender.unit, 'Stealth')) activeRules.push('Stealth propio [defensor]')

  return {
    attackerModels,
    defenderModels,
    weapons: chosen.map(c => ({
      name: c.weapon.name, count: c.count, fromCharacter: c.fromCharacter,
      damage: c.calc.expectedTotalDamage * c.count, otherProfiles: c.otherProfiles,
    })),
    totalDamage: distribution.expectedDamage,
    totalKills: distribution.expectedKills,
    percentile10: percentile(0.1),
    percentile90: percentile(0.9),
    killProbability: defenderModels === 1 ? distribution.pWipe : null,
    activeRules: [...new Set(activeRules)],
    availableRules: [...new Set([
      // Las auras de otras unidades van al final: son muchas y casi nunca las que se buscan.
      ...attackerScope.filter(r => !attackerIds.has(r.id)).sort((a, b) => Number(!!a.sourceDatasheetId) - Number(!!b.sourceDatasheetId)).map(r => describe(r, 'atacante')),
      ...defenderScope.filter(r => !defenderIds.has(r.id)).sort((a, b) => Number(!!a.sourceDatasheetId) - Number(!!b.sourceDatasheetId)).map(r => describe(r, 'defensor')),
    ])],
    warnings,
  }
}
