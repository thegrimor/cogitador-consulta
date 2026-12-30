import type { GameData, Datasheet, Weapon, CombatType, RosterEntry } from '@/types'
import type { ModifierRule, PanelSelection } from '../types'
import { resolveWeaponQuantities, weaponKeyResolver, weaponBaseName } from '@/core/utils/roster'
import {
  calculateDamage, resolveModifiers, mergeMods, combineAttackerMods, DEFAULT_MODS,
  getInnateFeelNoPain, parseDiceAverage, killProbabilityForDamage,
} from './mathhammer'
import { deriveModifierRules, isRuleApplicable, type RuleVisibilityContext } from './deriveRules'
import { ownAbilityIds, hasAbilityNamed } from './defaults'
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

  function rulesFor(side: { unit: Datasheet; detachmentIds?: string[] }, char: Datasheet | null, enhancementId: string | null) {
    const detachmentIds = side.detachmentIds ?? []
    const selection: PanelSelection = {
      factionId: side.unit.factionId, detachmentIds, datasheetId: side.unit.id,
      characterId: char?.id ?? null, enhancementId,
    }
    return deriveModifierRules(gameData, {
      selection,
      detachmentAbilities: gameData.detachmentAbilities.filter(a => detachmentIds.includes(a.detachmentId)),
      applicableStratagems: stratagemsFor(gameData, side.unit, detachmentIds),
      selectedUnit: side.unit,
      selectedCharacter: char,
      rosterIds: null,
    })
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

  const attackerRules = rulesFor(attacker, character, enhancementId)
  const defenderRules = rulesFor(defender, null, null)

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

  const keywordsOf = (u: Datasheet) => [...u.keywords, ...u.factionKeywords, u.name]
  const defenderKeywords = keywordsOf(defender.unit)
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
    attackerKeywords: keywordsOf(attacker.unit),
  }
  const defenderCtx: RuleVisibilityContext = {
    isAttacker: false,
    enhancementId: null,
    combatType,
    anySelectedHeavy: false,
    anySelectedLance: false,
    anySelectedTorrent: false,
    anySelectedIndirect: false,
    anySelectedPsychic: false,
    weaponAntiKeywords: [],
    defenderKeywords: [],
    attackerKeywords: defenderKeywords,
  }
  const attackerScope = attackerRules.filter(r => isRuleApplicable(r, attackerCtx))
  const defenderScope = defenderRules.filter(r => isRuleApplicable(r, defenderCtx))

  const attackerIds = new Set([
    ...ownAbilityIds(attackerScope, 'datasheetId', attacker.unit.id),
    ...ownAbilityIds(attackerScope, 'leaderDatasheetId', character?.id ?? null),
    ...attackerScope.filter(r => enhancementId && r.enhancementId === enhancementId).map(r => r.id),
  ])
  const defenderIds = new Set([
    ...ownAbilityIds(defenderScope, 'datasheetId', defender.unit.id),
    ...(hasAbilityNamed(defender.unit, 'Stealth') ? defenderScope.filter(r => r.id === 'cover').map(r => r.id) : []),
  ])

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

  const attackerList = [...attackerIds]
  const unitMods = resolveModifiers(attackerList, attackerScope.filter(r => !r.bearerOnly))
  const bearerMods = resolveModifiers(attackerList, attackerScope.filter(r => r.bearerOnly))
  const defenderMods = resolveModifiers([...defenderIds], defenderScope)
  const innateFnp = getInnateFeelNoPain(defender.unit)

  function finalMods(fromCharacter: boolean) {
    const own = !character || fromCharacter ? combineAttackerMods(unitMods, bearerMods) : unitMods
    const merged = mergeMods(DEFAULT_MODS, own, defenderMods)
    const fnp = [merged.feelNoPainThreshold, innateFnp].filter((v): v is number => v !== null)
    return {
      ...merged,
      feelNoPainThreshold: fnp.length ? Math.min(...fnp) : null,
      overwatchHit: request.overwatch === true && combatType === 'ranged',
    }
  }

  const model = defender.unit.models[0]
  const scored = candidates.map(c => {
    const mods = finalMods(c.fromCharacter)
    if (request.halfRange) {
      if (c.weapon.isMelta) mods.damageMod += c.weapon.meltaValue
      if (c.weapon.rapidFireValue !== '') mods.attacksMod += parseDiceAverage(c.weapon.rapidFireValue)
    }
    return { ...c, calc: calculateDamage(c.weapon, model, mods, defenderKeywords, defenderModels) }
  })

  // Un arma con varios perfiles solo dispara con uno: se usa el que más daño hace a este objetivo.
  const byGroup = new Map<string, typeof scored>()
  for (const s of scored) byGroup.set(s.group, [...(byGroup.get(s.group) ?? []), s])
  const chosen = [...byGroup.values()].map(profiles => {
    const [best, ...rest] = [...profiles].sort((a, b) => b.calc.expectedTotalDamage - a.calc.expectedTotalDamage)
    return { ...best, otherProfiles: rest.map(r => r.weapon.name) }
  })

  const totalDamage = chosen.reduce((s, c) => s + c.calc.expectedTotalDamage * c.count, 0)
  const sigma = Math.sqrt(chosen.reduce((s, c) => s + c.calc.standardDeviation ** 2 * c.count, 0))

  const active = (rules: ModifierRule[], ids: Set<string>) => rules.filter(r => ids.has(r.id))
  const describe = (r: ModifierRule, side: string) =>
    `${r.label}${r.isStratagem ? ` (estratagema, ${r.cpCost ?? '?'} PE)` : ''}${r.sourceUnitName ? ` (de ${r.sourceUnitName})` : ''} [${side}]`
  const activeRules = [
    ...active(attackerScope, attackerIds).map(r => describe(r, 'atacante')),
    ...active(defenderScope, defenderIds).map(r => describe(r, 'defensor')),
  ]
  if (innateFnp !== null) activeRules.push(`Feel No Pain ${innateFnp}+ propio [defensor]`)

  return {
    attackerModels,
    defenderModels,
    weapons: chosen.map(c => ({
      name: c.weapon.name, count: c.count, fromCharacter: c.fromCharacter,
      damage: c.calc.expectedTotalDamage * c.count, otherProfiles: c.otherProfiles,
    })),
    totalDamage,
    totalKills: totalDamage / (model.W || 1),
    percentile10: Math.max(0, totalDamage - 1.2816 * sigma),
    percentile90: totalDamage + 1.2816 * sigma,
    killProbability: defenderModels === 1 ? killProbabilityForDamage(totalDamage, sigma, model.W) : null,
    activeRules: [...new Set(activeRules)],
    availableRules: [...new Set([
      // Las auras de otras unidades van al final: son muchas y casi nunca las que se buscan.
      ...attackerScope.filter(r => !attackerIds.has(r.id)).sort((a, b) => Number(!!a.sourceDatasheetId) - Number(!!b.sourceDatasheetId)).map(r => describe(r, 'atacante')),
      ...defenderScope.filter(r => !defenderIds.has(r.id)).sort((a, b) => Number(!!a.sourceDatasheetId) - Number(!!b.sourceDatasheetId)).map(r => describe(r, 'defensor')),
    ])],
    warnings,
  }
}
