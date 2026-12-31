import { useState, useEffect, useMemo, useRef } from 'react'
import { defenderGroups, lineKey, modelLines } from '../features/mathhammer/utils/defenderGroups'
import type { ModelLine } from '../features/mathhammer/utils/defenderGroups'
import { unitKeywords, reachesModels } from '../features/mathhammer/utils/unitKeywords'
import { useSearchParams } from 'react-router-dom'
import { useGameDataContext } from '@/infrastructure/data/GameDataContext'
import { useLocalStorage } from '@/shared/hooks/useLocalStorage'
import { usePanelState } from '@/features/mathhammer/hooks/usePanelState'
import { UnitPanel } from '@/features/mathhammer/components/UnitPanel'
import { DamageCalculator } from '@/features/mathhammer/components/DamageCalculator'
import { resolveModifiers, mergeMods, combineAttackerMods, DEFAULT_MODS } from '@/features/mathhammer/utils/mathhammer'
import { deriveModifierRules, deriveDebuffRules, isRuleApplicable } from '@/features/mathhammer/utils/deriveRules'
import { weaponKey, restoreUnitWeapons, cleanSavedQuantities, ownedWeapons, withoutCharacterKeys } from '@/features/mathhammer/utils/weaponKey'
import { useAppSelector } from '@/store/hooks'
import { selectRosterById } from '@/store/rosterSlice'
import { isCharacterDatasheet } from '@/core/utils/roster'
import { ownAbilityIds, hasAbilityNamed, defaultWeaponQuantity } from '@/features/mathhammer/utils/defaults'
import { legalShots } from '@/features/mathhammer/utils/closeQuarters'
import type { Datasheet, Weapon, CombatType } from '@/types'
import type { ModifierRule } from '@/features/mathhammer/types'

type MobileTab = 'attacker' | 'result' | 'defender'

interface SavedRules { activeModIds?: string[]; knownDefaults?: string[]; rulesVersion?: number }

/** Every rule that turns on by itself for a side: the unit's, its character's and the enhancement's. */
function autoIds(rules: ModifierRule[], selection: { datasheetId: string | null; characterId: string | null; enhancementId: string | null }): string[] {
  return [
    ...ownAbilityIds(rules, 'datasheetId', selection.datasheetId),
    ...ownAbilityIds(rules, 'leaderDatasheetId', selection.characterId),
    ...rules.filter(r => selection.enhancementId && r.enhancementId === selection.enhancementId && !r.optIn && !r.isOption).map(r => r.id),
  ]
}

/** Rules turned off when a unit was saved, and who was attached and equipped then. */
interface TurnedOff { ids: Set<string>; characterId: string | null; enhancementId: string | null }
const NOTHING_OFF: TurnedOff = { ids: new Set(), characterId: null, enhancementId: null }

function savedOff(saved: SavedRules & { characterId?: string | null; enhancementId?: string | null }): TurnedOff {
  return { ids: turnedOff(saved), characterId: saved.characterId ?? null, enhancementId: saved.enhancementId ?? null }
}

/** The ones the player had turned off when the state was saved: a reload must not turn them back on. */
function turnedOff(saved: SavedRules): Set<string> {
  if (saved.rulesVersion !== RULES_VERSION) return new Set()
  return new Set((saved.knownDefaults ?? []).filter(id => !saved.activeModIds?.includes(id)))
}

/** Bump when rule ids or their defaults change: saved toggles are then dropped (weapons are kept). */
const RULES_VERSION = 2

/** Saved toggles plus any own ability that did not exist as a default when they were saved. */
function withNewDefaults(saved: { activeModIds?: string[]; knownDefaults?: string[]; rulesVersion?: number }, own: string[]): string[] {
  if (saved.rulesVersion !== RULES_VERSION) return own
  const added = own.filter(id => !saved.knownDefaults?.includes(id))
  // A saved id that only was on because it was a default goes away with whatever granted it: two characters
  // can share a rule id that is on by default for one and opt-in for the other.
  const kept = (saved.activeModIds ?? []).filter(id => !saved.knownDefaults?.includes(id) || own.includes(id))
  return Array.from(new Set([...kept, ...added]))
}

/** For abilities that are a bare Core stub with no `effect` of their own (Stealth). */
interface AllocationChoice {
  key: string
  lines: Record<string, Partial<Pick<ModelLine, 'count' | 'character'>>>
  bearers: Record<string, number>
  order: string[] | null
  precision: boolean
  protectBoss: boolean
}
const NO_CHOICE: AllocationChoice = { key: '', lines: {}, bearers: {}, order: null, precision: false, protectBoss: true }

/** The choices saved for a unit and its attached character, so they survive reloads and swaps. */
function savedChoice(key: string): AllocationChoice {
  try {
    const raw = localStorage.getItem(`mathhammer-allocation-${key}`)
    return { ...NO_CHOICE, ...(raw ? JSON.parse(raw) : {}), key }
  } catch {
    return { ...NO_CHOICE, key }
  }
}

function swapRefs<T>(a: { current: T }, b: { current: T }) {
  const kept = a.current
  a.current = b.current
  b.current = kept
}

export function MathhammerPage() {
  const gameData = useGameDataContext()
  const leftPanel = usePanelState(gameData, 'mathhammer-left-panel')
  const rightPanel = usePanelState(gameData, 'mathhammer-right-panel')
  const {
    selection: leftSelection, detachmentAbilities: leftDetachmentAbilities, applicableStratagems: leftApplicableStratagems,
    selectedUnit: leftSelectedUnit, selectedCharacter: leftSelectedCharacter, rosterIds: leftRosterIds,
  } = leftPanel
  const {
    selection: rightSelection, detachmentAbilities: rightDetachmentAbilities, applicableStratagems: rightApplicableStratagems,
    selectedUnit: rightSelectedUnit, selectedCharacter: rightSelectedCharacter, rosterIds: rightRosterIds,
  } = rightPanel
  const leftOwnRules = useMemo(
    () => deriveModifierRules(gameData, {
      selection: leftSelection, detachmentAbilities: leftDetachmentAbilities, applicableStratagems: leftApplicableStratagems,
      selectedUnit: leftSelectedUnit, selectedCharacter: leftSelectedCharacter, rosterIds: leftRosterIds,
    }),
    [gameData, leftSelection, leftDetachmentAbilities, leftApplicableStratagems, leftSelectedUnit, leftSelectedCharacter, leftRosterIds],
  )
  const rightRules = useMemo(
    () => deriveModifierRules(gameData, {
      selection: rightSelection, detachmentAbilities: rightDetachmentAbilities, applicableStratagems: rightApplicableStratagems,
      selectedUnit: rightSelectedUnit, selectedCharacter: rightSelectedCharacter, rosterIds: rightRosterIds,
    }),
    [gameData, rightSelection, rightDetachmentAbilities, rightApplicableStratagems, rightSelectedUnit, rightSelectedCharacter, rightRosterIds],
  )
  // Penalties the defender's army can put on the attacker, offered on the attacker's side.
  const debuffRules = useMemo(
    () => deriveDebuffRules(gameData, {
      selection: rightSelection, detachmentAbilities: rightDetachmentAbilities, applicableStratagems: rightApplicableStratagems,
      selectedUnit: rightSelectedUnit, selectedCharacter: rightSelectedCharacter, rosterIds: rightRosterIds,
    }),
    [gameData, rightSelection, rightDetachmentAbilities, rightApplicableStratagems, rightSelectedUnit, rightSelectedCharacter, rightRosterIds],
  )
  const leftRules = useMemo(() => [...leftOwnRules, ...debuffRules], [leftOwnRules, debuffRules])
  const [searchParams, setSearchParams] = useSearchParams()
  const presetRosterId = searchParams.get('roster')
  const presetRoster = useAppSelector(state =>
    presetRosterId ? selectRosterById(state, presetRosterId) : undefined,
  )

  // Apply attacker preselection from query params (links from datasheet/roster pages), then clear the URL
  useEffect(() => {
    const faction = searchParams.get('faction')
    const datasheet = searchParams.get('datasheet')
    const detachmentsParam = searchParams.get('detachments')
    const detachmentParam = searchParams.get('detachment') // legacy single-detachment param
    const character = searchParams.get('character')
    if (!faction || !datasheet) return

    leftPanel.selectFaction(faction)
    const detachmentIds = detachmentsParam
      ? detachmentsParam.split(',').filter(Boolean)
      : detachmentParam ? [detachmentParam] : []
    if (detachmentIds.length) leftPanel.selectDetachments(detachmentIds)
    leftPanel.selectUnit(datasheet)
    if (character) leftPanel.selectCharacter(character)
    if (presetRoster) {
      const ids = Array.from(new Set(presetRoster.entries.map(e => e.datasheetId)))
      leftPanel.setRosterIds(ids)
    }
    setSearchParams({}, { replace: true })
  }, [searchParams]) // eslint-disable-line react-hooks/exhaustive-deps

  const [selectedWeapons, setSelectedWeapons] = useState<Weapon[]>([])
  const [weaponQuantities, setWeaponQuantities] = useState<Record<string, number>>({})
  // Keyed by the defender they were chosen for, and dropped as soon as the defender changes.
  const [chosenModel, setChosenModel] = useState<{ id: string; idx: number } | null>(null)
  const [chosenCount, setChosenCount] = useState<{ id: string; n: number } | null>(null)
  const [mobileTab, setMobileTab] = useState<MobileTab>('attacker')
  const [combatType, setCombatType] = useLocalStorage<CombatType>('mathhammer-combat-type', 'ranged')
  const [attackerIdsArr, setAttackerIdsArr] = useState<string[]>([])
  const [defenderIdsArr, setDefenderIdsArr] = useState<string[]>([])
  const [allocationChoice, setAllocationChoice] = useState<AllocationChoice>(NO_CHOICE)
  const [meltaActiveKeys, setMeltaActiveKeys] = useState<string[]>([])
  const [rapidFireActiveKeys, setRapidFireActiveKeys] = useState<string[]>([])
  const [overwatchActive, setOverwatchActive] = useState(false)

  // Matches UnitPanel/DamageCalculator's wKey scheme.
  const quantityKey = (w: Weapon) => `${leftPanel.selectedCharacter?.weapons.includes(w) ? 'char' : 'unit'}:${w.line}:${w.name}`

  /** Keeps the selection to what the models can actually fire; `latest` is what the player just asked for. */
  function selectShots(weapons: Weapon[], quantities: Record<string, number>, latest?: Weapon) {
    const unit = leftPanel.selectedUnit
    const shots = weapons.map(weapon => ({
      weapon,
      count: quantities[quantityKey(weapon)] ?? 1,
      fromCharacter: !!leftPanel.selectedCharacter?.weapons.includes(weapon),
    }))
    const legal = unit
      ? legalShots(shots, { unit, character: leftPanel.selectedCharacter }, latest ? weapons.indexOf(latest) : undefined)
      : shots
    setSelectedWeapons(legal.map(s => s.weapon))
    setWeaponQuantities({ ...quantities, ...Object.fromEntries(legal.map(s => [quantityKey(s.weapon), s.count])) })
  }

  function handleQuantityChange(key: string, qty: number) {
    selectShots(selectedWeapons, { ...weaponQuantities, [key]: qty }, selectedWeapons.find(w => quantityKey(w) === key))
  }

  function handleWeaponsChange(weapons: Weapon[], added?: { key: string; qty: number }) {
    const quantities = added ? { ...weaponQuantities, [added.key]: added.qty } : weaponQuantities
    selectShots(weapons, quantities, weapons.find(w => !selectedWeapons.includes(w)))
  }

  function toggleKey(list: string[], key: string): string[] {
    return list.includes(key) ? list.filter(k => k !== key) : [...list, key]
  }

  function handleClearWeapons() {
    setSelectedWeapons([])
    setWeaponQuantities({})
  }

  const attackerActiveIds = useMemo(() => new Set(attackerIdsArr), [attackerIdsArr])
  const defenderActiveIds = useMemo(() => new Set(defenderIdsArr), [defenderIdsArr])

  // Rule-visibility context — mirrors UnitPanel's own `visibleRules` filter (see
  // isRuleApplicable in deriveRules.ts). A modifier the player toggled on can fall out of
  // scope later without them un-toggling it (e.g. switching the selected weapon from melee to
  // ranged after activating a melee-only Ka'tah stance, or deselecting the weapon that made an
  // ANTI-keyword rule available) — resolveModifiers must only honor ids whose rule is still
  // applicable here, or a rule no longer shown in the panel keeps silently affecting combat
  // types/targets it was never meant for. Computed up here (rather than just before the render)
  // so the restore-on-select logic below can also use `applicableRightRules` to seed FNP/Stealth
  // defaults for whichever rules are actually in scope for the selected defender.
  // The datasheet's own name counts as a keyword: rules address units by title ("VIGILATOR SQUAD
  // unit") without that title being in the keyword list.
  const defenderKeywords: string[] = rightPanel.selectedUnit
    ? unitKeywords(rightPanel.selectedUnit, rightPanel.selectedCharacter)
    : []
  const attackerKeywords: string[] = leftPanel.selectedUnit
    ? unitKeywords(leftPanel.selectedUnit, leftPanel.selectedCharacter)
    : []
  const selectedWeaponAntiKeywords: string[] = selectedWeapons.flatMap(w =>
    w.antiEntries.map(e => e.keyword)
  )
  const leftRuleCtx = {
    isAttacker: true,
    enhancementId: leftPanel.selection.enhancementId,
    combatType,
    anySelectedHeavy: selectedWeapons.some(w => w.isHeavy),
    anySelectedLance: selectedWeapons.some(w => w.isLance),
    anySelectedTorrent: selectedWeapons.some(w => w.isTorrent),
    anySelectedIndirect: selectedWeapons.some(w => w.isIndirectFire),
    anySelectedPsychic: selectedWeapons.some(w => w.isPsychic),
    weaponAntiKeywords: selectedWeaponAntiKeywords,
    defenderKeywords,
    attackerKeywords,
  }
  // The defender panel doesn't track a weapon selection of its own (see the right-side
  // UnitPanel instantiation below, which passes none) — so the weapon-conditional and
  // ANTI-keyword fields UnitPanel would default to empty/false stay that way here too.
  const rightRuleCtx = {
    isAttacker: false,
    hasCharacter: !!rightPanel.selectedCharacter,
    isCharacterUnit: !!rightPanel.selectedUnit && isCharacterDatasheet(rightPanel.selectedUnit),
    enhancementId: rightPanel.selection.enhancementId,
    combatType,
    anySelectedHeavy: false,
    anySelectedLance: false,
    anySelectedTorrent: false,
    anySelectedIndirect: false,
    anySelectedPsychic: false,
    weaponAntiKeywords: [] as string[],
    // For a defender's rule, "the target" is the defender itself.
    defenderKeywords,
    attackerKeywords: defenderKeywords,
  }
  const applicableLeftRules = leftRules.filter(r => isRuleApplicable(r, leftRuleCtx))
  const applicableRightRules = rightRules.filter(r => isRuleApplicable(r, rightRuleCtx))

  // Derive combatType from first selected weapon
  const firstWeaponRange = selectedWeapons[0]?.range ?? null
  const [syncedWeaponRange, setSyncedWeaponRange] = useState<string | null>(null)
  if (firstWeaponRange !== syncedWeaponRange && firstWeaponRange !== null) {
    setSyncedWeaponRange(firstWeaponRange)
    const isRanged = firstWeaponRange !== 'Melee'
    setCombatType(isRanged ? 'ranged' : 'melee')
    if (!isRanged) setOverwatchActive(false)
  } else if (firstWeaponRange === null && syncedWeaponRange !== null) {
    // Forget it, or picking the same kind of weapon again would not resync the combat type.
    setSyncedWeaponRange(null)
  }

  // Save all attacker unit-state together under a per-unit key
  // (datasheetId excluded from deps intentionally — we read it at call time to avoid
  //  saving stale weapons from the previous unit when the key changes)
  useEffect(() => {
    const id = leftPanel.selection.datasheetId
    if (!id) return
    try {
      localStorage.setItem(`mathhammer-attacker-${id}`, JSON.stringify({
        // Solo las de la unidad: las de un personaje adjunto no se restauran.
        weaponKeys: selectedWeapons
          .filter(w => !leftPanel.selectedCharacter?.weapons.includes(w))
          .map(weaponKey),
        activeModIds: attackerIdsArr,
        knownDefaults: autoIds(leftRules, leftPanel.selection),
        characterId: leftPanel.selection.characterId,
        enhancementId: leftPanel.selection.enhancementId,
        qtyVersion: 2,
        rulesVersion: RULES_VERSION,
        meltaActiveKeys,
        rapidFireActiveKeys,
        overwatchActive,
        weaponQuantities,
      }))
    } catch {
      // ignore storage errors (quota exceeded, private browsing)
    }
  }, [selectedWeapons, attackerIdsArr, meltaActiveKeys, rapidFireActiveKeys, overwatchActive, weaponQuantities]) // eslint-disable-line react-hooks/exhaustive-deps

  // What was saved off for the unit on this side; only for the character and enhancement it had then.
  const [attackerTurnedOff, setAttackerTurnedOff] = useState<TurnedOff>(NOTHING_OFF)
  // What was saved off for the unit on this side; only for the character and enhancement it had then.
  const [defenderTurnedOff, setDefenderTurnedOff] = useState<TurnedOff>(NOTHING_OFF)

  // Restore attacker state when the selected unit resolves (page load or unit change)
  const [restoredAttackerId, setRestoredAttackerId] = useState<string | null>(null)
  if (leftPanel.selectedUnit && leftPanel.selection.datasheetId && leftPanel.selection.datasheetId !== restoredAttackerId) {
    setRestoredAttackerId(leftPanel.selection.datasheetId)
    setAttackerTurnedOff(NOTHING_OFF)

    const unit = leftPanel.selectedUnit
    function fillMissingQtys(
      qty: Record<string, number>,
      weapons: Weapon[],
    ): Record<string, number> {
      const result = { ...qty }
      for (const w of weapons) {
        // Matches UnitPanel/DamageCalculator's wKey scheme — these are always unit weapons
        // (restoredWeapons is filtered from unit.weapons below), never the attached character's.
        const key = `unit:${w.line}:${w.name}`
        if (!(key in result)) result[key] = defaultWeaponQuantity(unit, w, unit.modelCountMin)
      }
      return result
    }

    try {
      const raw = localStorage.getItem(`mathhammer-attacker-${leftPanel.selection.datasheetId}`)
      if (raw) {
        const saved = JSON.parse(raw)
        const restoredWeapons = restoreUnitWeapons(unit.weapons, saved)
        setAttackerTurnedOff(savedOff(saved))
        setAttackerIdsArr(withNewDefaults(saved, autoIds(leftRules, leftPanel.selection)))
        setMeltaActiveKeys(saved.meltaActiveKeys ?? [])
        setRapidFireActiveKeys(saved.rapidFireActiveKeys ?? [])
        setOverwatchActive(saved.overwatchActive ?? false)
        const quantities = cleanSavedQuantities(saved, unit.weapons,
          w => defaultWeaponQuantity(unit, w, unit.modelCountMin))
        // Selections saved before the close-quarters rule may mix pistols and other weapons.
        const filled = fillMissingQtys(quantities, restoredWeapons)
        const legal = legalShots(restoredWeapons.map(weapon => ({
          weapon, count: filled[`unit:${weapon.line}:${weapon.name}`] ?? 1, fromCharacter: false,
        })), { unit })
        setSelectedWeapons(legal.map(s => s.weapon))
        setWeaponQuantities({ ...filled, ...Object.fromEntries(legal.map(s => [`unit:${s.weapon.line}:${s.weapon.name}`, s.count])) })
      } else {
        setSelectedWeapons([])
        setAttackerIdsArr(autoIds(leftRules, leftPanel.selection))
        setMeltaActiveKeys([])
        setRapidFireActiveKeys([])
        setOverwatchActive(false)
        setWeaponQuantities({})
      }
    } catch {
      setSelectedWeapons([])
      setAttackerIdsArr(autoIds(leftRules, leftPanel.selection))
      setMeltaActiveKeys([])
      setRapidFireActiveKeys([])
      setOverwatchActive(false)
      setWeaponQuantities({})
    }
  }

  // Weapons only stay selected while their owner is on the attacker side (the character can be
  // removed, or the faction or unit changed). After the restore block and with functional
  // updaters, so it filters what that block has just queued instead of overwriting it.
  if (ownedWeapons(selectedWeapons, leftPanel.selectedUnit, leftPanel.selectedCharacter).length !== selectedWeapons.length) {
    const unit = leftPanel.selectedUnit
    const character = leftPanel.selectedCharacter
    setSelectedWeapons(prev => ownedWeapons(prev, unit, character))
  }
  // With no unit left, choosing the same one again has to restore it from storage.
  if (!leftPanel.selectedUnit && restoredAttackerId !== null) setRestoredAttackerId(null)

  // A new character must not inherit the previous one's quantities or half-range toggles.
  const [stateCharacterId, setStateCharacterId] = useState(leftPanel.selection.characterId)
  if (stateCharacterId !== leftPanel.selection.characterId) {
    setStateCharacterId(leftPanel.selection.characterId)
    setWeaponQuantities(prev => Object.fromEntries(withoutCharacterKeys(Object.keys(prev)).map(k => [k, prev[k]])))
    setMeltaActiveKeys(withoutCharacterKeys)
    setRapidFireActiveKeys(withoutCharacterKeys)
  }

  // Once someone else is attached or equipped, forget what was off: putting the first one back
  // starts from scratch.
  for (const [off, setOff, selection] of [
    [attackerTurnedOff, setAttackerTurnedOff, leftPanel.selection],
    [defenderTurnedOff, setDefenderTurnedOff, rightPanel.selection],
  ] as const) {
    for (const field of ['characterId', 'enhancementId'] as const) {
      // Compared inside the updater: the restore above may have just replaced what was saved.
      if (off[field] !== null && off[field] !== selection[field]) {
        setOff(prev => prev[field] !== null && prev[field] !== selection[field] ? { ...prev, [field]: null } : prev)
      }
    }
  }

  // Save defender modifier IDs per unit
  useEffect(() => {
    const id = rightPanel.selection.datasheetId
    if (!id) return
    try {
      localStorage.setItem(`mathhammer-defender-${id}`, JSON.stringify({
        activeModIds: defenderIdsArr,
        rulesVersion: RULES_VERSION,
        knownDefaults: autoIds(rightRules, rightPanel.selection),
        characterId: rightPanel.selection.characterId,
        enhancementId: rightPanel.selection.enhancementId,
      }))
    } catch {
      // ignore storage errors (quota exceeded, private browsing)
    }
  }, [defenderIdsArr]) // eslint-disable-line react-hooks/exhaustive-deps

  // Restore defender modifier IDs when defender unit resolves
  const [restoredDefenderId, setRestoredDefenderId] = useState<string | null>(null)
  if (!rightPanel.selectedUnit && restoredDefenderId !== null) setRestoredDefenderId(null)
  if (rightPanel.selectedUnit && rightPanel.selection.datasheetId && rightPanel.selection.datasheetId !== restoredDefenderId) {
    setRestoredDefenderId(rightPanel.selection.datasheetId)
    setDefenderTurnedOff(NOTHING_OFF)

    // Default-active for a defender with no saved state: whatever turns on by itself for its unit,
    // character and enhancement. A FNP from a Detachment Ability or Army Rule stays a manual toggle.
    // Stealth needs no toggle: see `merged*.stealth`.
    function defaultDefenderIds(): string[] {
      return Array.from(new Set(autoIds(rightRules, rightPanel.selection)))
    }

    try {
      const raw = localStorage.getItem(`mathhammer-defender-${rightPanel.selection.datasheetId}`)
      if (raw) {
        const saved = JSON.parse(raw)
        setDefenderTurnedOff(savedOff(saved))
        setDefenderIdsArr(withNewDefaults(saved, defaultDefenderIds()))
      } else {
        setDefenderIdsArr(defaultDefenderIds())
      }
    } catch {
      setDefenderIdsArr(defaultDefenderIds())
    }
  }

  // Auto-activate/deactivate an enhancement's modifier rules the moment it's equipped/changed,
  // instead of requiring a separate manual toggle click in the Reglas de Ejército list below.
  const prevAttackerEnhancementId = useRef<string | null>(null)
  useEffect(() => {
    const enhancementId = leftPanel.selection.enhancementId
    if (enhancementId === prevAttackerEnhancementId.current) return
    const prevRuleIds = leftRules.filter(r => r.enhancementId === prevAttackerEnhancementId.current).map(r => r.id)
    // Nothing equipped before means the page is loading: keep what the player had turned off.
    const same = enhancementId === attackerTurnedOff.enhancementId
    const off = same ? attackerTurnedOff.ids : NOTHING_OFF.ids
    const nextRuleIds = leftRules.filter(r => r.enhancementId === enhancementId && !r.optIn && !r.isOption && !off.has(r.id)).map(r => r.id)
    prevAttackerEnhancementId.current = enhancementId
    setAttackerIdsArr(prev => {
      const withoutOld = prev.filter(id => !prevRuleIds.includes(id))
      return Array.from(new Set([...withoutOld, ...nextRuleIds]))
    })
  }, [leftPanel.selection.enhancementId, leftRules, attackerTurnedOff])

  const prevDefenderEnhancementId = useRef<string | null>(null)
  useEffect(() => {
    const enhancementId = rightPanel.selection.enhancementId
    if (enhancementId === prevDefenderEnhancementId.current) return
    const prevRuleIds = rightRules.filter(r => r.enhancementId === prevDefenderEnhancementId.current).map(r => r.id)
    // Nothing equipped before means the page is loading: keep what the player had turned off.
    const same = enhancementId === defenderTurnedOff.enhancementId
    const off = same ? defenderTurnedOff.ids : NOTHING_OFF.ids
    const nextRuleIds = rightRules.filter(r => r.enhancementId === enhancementId && !r.optIn && !r.isOption && !off.has(r.id)).map(r => r.id)
    prevDefenderEnhancementId.current = enhancementId
    setDefenderIdsArr(prev => {
      const withoutOld = prev.filter(id => !prevRuleIds.includes(id))
      return Array.from(new Set([...withoutOld, ...nextRuleIds]))
    })
  }, [rightPanel.selection.enhancementId, rightRules, defenderTurnedOff])

  // Same auto-activation, but for an attached character's own abilities: the moment a
  // character is attached (or swapped/detached), its own (non-option) ability rules turn on
  // by default — "habilidades propias del personaje" shouldn't need a manual toggle click.
  const prevAttackerCharacterId = useRef<string | null>(null)
  // What attaching turned on: the rules of a detached character are no longer in `leftRules`.
  const attackerCharacterRuleIds = useRef<string[]>([])
  const attackerCharacterUnitId = useRef<string | null>(null)
  useEffect(() => {
    const characterId = leftPanel.selection.characterId
    // On a unit change the list has just been restored for the new unit: nothing of the old one to remove.
    const unitChanged = leftPanel.selection.datasheetId !== attackerCharacterUnitId.current
    attackerCharacterUnitId.current = leftPanel.selection.datasheetId
    if (characterId === prevAttackerCharacterId.current) return
    const unitIds = ownAbilityIds(leftRules, 'datasheetId', leftPanel.selection.datasheetId)
    const prevRuleIds = unitChanged ? [] : attackerCharacterRuleIds.current.filter(id => !unitIds.includes(id))
    const characterIds = ownAbilityIds(leftRules, 'leaderDatasheetId', characterId)
    const same = characterId === attackerTurnedOff.characterId
    const off = same ? attackerTurnedOff.ids : NOTHING_OFF.ids
    const nextRuleIds = characterIds.filter(id => !off.has(id))
    attackerCharacterRuleIds.current = characterIds
    prevAttackerCharacterId.current = characterId
    setAttackerIdsArr(prev => {
      const withoutOld = prev.filter(id => !prevRuleIds.includes(id))
      return Array.from(new Set([...withoutOld, ...nextRuleIds]))
    })
  }, [leftPanel.selection.characterId, leftPanel.selection.datasheetId, leftRules, attackerTurnedOff])

  const prevDefenderCharacterId = useRef<string | null>(null)
  // What attaching turned on: the rules of a detached character are no longer in `rightRules`.
  const defenderCharacterRuleIds = useRef<string[]>([])
  const defenderCharacterUnitId = useRef<string | null>(null)
  useEffect(() => {
    const characterId = rightPanel.selection.characterId
    // On a unit change the list has just been restored for the new unit: nothing of the old one to remove.
    const unitChanged = rightPanel.selection.datasheetId !== defenderCharacterUnitId.current
    defenderCharacterUnitId.current = rightPanel.selection.datasheetId
    if (characterId === prevDefenderCharacterId.current) return
    const unitIds = ownAbilityIds(rightRules, 'datasheetId', rightPanel.selection.datasheetId)
    const prevRuleIds = unitChanged ? [] : defenderCharacterRuleIds.current.filter(id => !unitIds.includes(id))
    const characterIds = ownAbilityIds(rightRules, 'leaderDatasheetId', characterId)
    const same = characterId === defenderTurnedOff.characterId
    const off = same ? defenderTurnedOff.ids : NOTHING_OFF.ids
    const nextRuleIds = characterIds.filter(id => !off.has(id))
    defenderCharacterRuleIds.current = characterIds
    prevDefenderCharacterId.current = characterId
    setDefenderIdsArr(prev => {
      const withoutOld = prev.filter(id => !prevRuleIds.includes(id))
      return Array.from(new Set([...withoutOld, ...nextRuleIds]))
    })
  }, [rightPanel.selection.characterId, rightPanel.selection.datasheetId, rightRules, defenderTurnedOff])

  function toggleAttackerModifier(id: string) {
    setAttackerIdsArr(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return Array.from(next)
    })
  }

  function toggleDefenderModifier(id: string) {
    setDefenderIdsArr(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return Array.from(next)
    })
  }

  // Swap attacker/defender: swaps which faction/detachment/unit/character/enhancement sits
  // on each side and lets the existing per-unit restore effects (above) repopulate that
  // side's weapons/modifiers from whatever was last saved for the newly-placed unit — no
  // manual copying of weapon/modifier state needed. Only the defender's chosen model index
  // is reset here since it isn't unit-keyed and would otherwise point at a model profile
  // belonging to the unit that just left the defender side.
  function handleSwapSides() {
    const prevLeftSelection = leftPanel.selection
    const prevRightSelection = rightPanel.selection
    const prevLeftRosterIds = leftPanel.rosterIds
    const prevRightRosterIds = rightPanel.rosterIds
    // The same datasheet on both sides: nothing gets restored, so the rules travel with the unit.
    if (prevLeftSelection.datasheetId && prevLeftSelection.datasheetId === prevRightSelection.datasheetId) {
      const off = (rules: ModifierRule[], selection: typeof prevLeftSelection, on: string[]): TurnedOff => ({
        ids: new Set(autoIds(rules, selection).filter(id => !on.includes(id))),
        characterId: selection.characterId,
        enhancementId: selection.enhancementId,
      })
      setAttackerTurnedOff(off(rightRules, prevRightSelection, defenderIdsArr))
      setDefenderTurnedOff(off(leftRules, prevLeftSelection, attackerIdsArr))
      setAttackerIdsArr(defenderIdsArr)
      setDefenderIdsArr(attackerIdsArr)
      // The lists travel whole, so what the auto-toggle effects remember of each side travels with them:
      // they then see nothing new, and later detaching removes the right rules.
      swapRefs(attackerCharacterRuleIds, defenderCharacterRuleIds)
      swapRefs(prevAttackerCharacterId, prevDefenderCharacterId)
      swapRefs(prevAttackerEnhancementId, prevDefenderEnhancementId)
    }
    leftPanel.replaceSelection(prevRightSelection)
    rightPanel.replaceSelection(prevLeftSelection)
    leftPanel.setRosterIds(prevRightRosterIds)
    rightPanel.setRosterIds(prevLeftRosterIds)
    setChosenModel(null)
    setChosenCount(null)
  }

  // Split attacker rules into "applies to any selected weapon" vs "bearer-only" (e.g.
  // enhancements phrased as "this model's melee attacks have +1 A") so a character's own
  // bonus doesn't leak onto the unit it's attached to when both share a weapon selection.
  const attackerIdsList = Array.from(attackerActiveIds)
  // Penalties put on the attacker are a source of their own, so "ignore penalties" can tell them apart.
  const ownRules = applicableLeftRules.filter(r => !r.onMarkedEnemy)
  const debuffMods = resolveModifiers(attackerIdsList, applicableLeftRules.filter(r => r.onMarkedEnemy))
  const attackerUnitMods = resolveModifiers(attackerIdsList,
    ownRules.filter(r => !r.bearerOnly && reachesModels(r, leftPanel.selectedUnit)))
  const attackerCharacterMods = resolveModifiers(attackerIdsList,
    ownRules.filter(r => !r.bearerOnly && reachesModels(r, leftPanel.selectedCharacter)))
  const attackerBearerMods = resolveModifiers(attackerIdsList, ownRules.filter(r => r.bearerOnly))
  // When no character is attached, the selected unit IS the bearer — bearer-only effects
  // apply to it directly, same as a unit-wide effect would.
  const hasAttachedCharacter = leftPanel.selection.characterId !== null
  const attackerEffectiveUnitMods = hasAttachedCharacter
    ? attackerUnitMods
    : combineAttackerMods(attackerUnitMods, attackerBearerMods)
  // An attached leader still benefits from unit-wide auras of the unit it's leading,
  // on top of its own bearer-only bonus.
  const attackerLeaderMods = hasAttachedCharacter
    ? combineAttackerMods(attackerCharacterMods, attackerBearerMods)
    : attackerEffectiveUnitMods

  const defenderId = rightPanel.selection.datasheetId
  if ((chosenModel && chosenModel.id !== defenderId) || (chosenCount && chosenCount.id !== defenderId)) {
    setChosenModel(null)
    setChosenCount(null)
  }
  const defenderModelIdx = chosenModel && chosenModel.id === defenderId ? chosenModel.idx : 0
  const effectiveDefenderModel = rightPanel.selectedUnit?.models[defenderModelIdx]
    ?? rightPanel.selectedUnit?.models[0] ?? null
  const chosenModels = chosenCount && chosenCount.id === defenderId
    ? chosenCount.n : rightPanel.selectedUnit?.modelCountMin ?? 1

  // The defender as the kinds of model that damage is allocated to. The player's choices about
  // them are kept per unit and attached character.
  const defenderKey = `${defenderId}|${rightPanel.selection.characterId}`
  const choice = allocationChoice.key === defenderKey ? allocationChoice : savedChoice(defenderKey)
  const choose = (patch: Partial<AllocationChoice>) => {
    const next = { ...choice, ...patch }
    try {
      localStorage.setItem(`mathhammer-allocation-${defenderKey}`, JSON.stringify(next))
    } catch {
      // ignore storage errors (quota exceeded, private browsing)
    }
    setAllocationChoice(next)
  }
  const withChoices = (sheet: Datasheet | null, total?: number) => {
    if (!sheet) return []
    return modelLines(sheet, total).map(line => ({ ...line, ...choice.lines[`${sheet.id}:${line.model.line}:${line.name}`] }))
  }
  // A unit with a single kind of model keeps the plain counter.
  const singleLine = (rightPanel.selectedUnit?.models.length ?? 0) < 2
  const rawUnitLines = withChoices(rightPanel.selectedUnit, singleLine ? chosenModels : undefined)
  // One model per profile is picked by the panel's selector when there is nothing to split.
  const unitLines = singleLine && rawUnitLines.length
    ? [{ ...rawUnitLines[0], model: rightPanel.selectedUnit!.models[0] }]
    : rawUnitLines
  const characterLines = withChoices(rightPanel.selectedCharacter)
  const steppers = [
    ...(singleLine ? (rightPanel.selectedCharacter ? [[rightPanel.selectedUnit, unitLines] as const] : [])
      : [[rightPanel.selectedUnit, unitLines] as const]),
    ...(rightPanel.selectedCharacter ? [[rightPanel.selectedCharacter, characterLines] as const] : []),
  ].flatMap(([sheet, lines]) => (lines as ModelLine[]).map(line => ({
    key: `${sheet!.id}:${line.model.line}:${line.name}`,
    label: line.name || sheet!.name, count: line.count, character: line.character,
  })))
  const groups = rightPanel.selectedUnit ? defenderGroups({
    unit: rightPanel.selectedUnit,
    unitLines,
    character: rightPanel.selectedCharacter,
    characterLines,
    rules: applicableRightRules,
    activeIds: Array.from(defenderActiveIds),
    bearers: choice.bearers,
    attackerUnit: attackerEffectiveUnitMods,
    attackerLeader: attackerLeaderMods,
    debuffs: debuffMods,
    protectBoss: choice.protectBoss,
    // A unit's own Stealth is a bare Core ability with no `effect`, so it is read by name.
    stealth: hasAbilityNamed(rightPanel.selectedUnit, 'Stealth'),
  }) : []
  const defenderModels = groups.reduce((t, g) => t + g.count, 0) || chosenModels
  // The per-weapon table is computed against the profile picked in the defender's panel, or else
  // the first group of bodyguards.
  const pickedLine = chosenModel && chosenModel.id === defenderId && unitLines[chosenModel.idx]
    ? lineKey(rightPanel.selectedUnit!, unitLines[chosenModel.idx]) : null
  const front = groups.find(g => pickedLine !== null && g.lines.includes(pickedLine))
    ?? groups.find(g => g.bodyguard) ?? groups[0]
  const frontModel = front && { ...effectiveDefenderModel!, T: front.T, W: front.W, Sv: front.Sv, invSv: front.invSv }
  const mods = { ...(front?.unit ?? mergeMods(DEFAULT_MODS, attackerEffectiveUnitMods, DEFAULT_MODS, debuffMods)), overwatchHit: overwatchActive }
  const leaderMods = { ...(front?.leader ?? mergeMods(DEFAULT_MODS, attackerLeaderMods, DEFAULT_MODS, debuffMods)), overwatchHit: overwatchActive }
  const leaderWeapons = hasAttachedCharacter ? leftPanel.selectedCharacter?.weapons : undefined
  const allocation = {
    groups,
    lines: steppers,
    onLineChange: (key: string, patch: Partial<ModelLine>) => choose({ lines: { ...choice.lines, [key]: { ...choice.lines[key], ...patch } }, order: null }),
    bearers: applicableRightRules.filter(r => r.bearerModel && defenderActiveIds.has(r.id))
      .map(r => ({ id: r.id, label: r.label.split(' (')[0], count: choice.bearers[r.id] ?? 1 })),
    onBearersChange: (id: string, n: number) => choose({ bearers: { ...choice.bearers, [id]: n }, order: null }),
    order: choice.order,
    onOrderChange: (order: string[] | null) => choose({ order }),
    protectBoss: choice.protectBoss,
    onProtectBossChange: (protectBoss: boolean) => choose({ protectBoss, order: null }),
    precision: choice.precision,
    onPrecisionChange: (precision: boolean) => choose({ precision }),
  }
  const chooseModel = (idx: number) => { if (defenderId) setChosenModel({ id: defenderId, idx }) }
  const chooseCount = (n: number) => { if (defenderId) setChosenCount({ id: defenderId, n }) }
  const attackerName = leftPanel.selectedUnit?.name ?? ''
  const defenderName = rightPanel.selectedUnit?.name ?? ''

  const mobileTabs: { id: MobileTab; label: string }[] = [
    { id: 'attacker', label: 'Atacante' },
    { id: 'result',   label: 'Resultado' },
    { id: 'defender', label: 'Defensor' },
  ]

  return (
    <div className="relative">
      {/* Mobile tab bar */}
      <div
        className="md:hidden flex sticky z-20 border-b border-rim-bright bg-surface-2"
        style={{ top: 'var(--header-h, 2.5rem)' }}
      >
        {mobileTabs.map(tab => (
          <button
            key={tab.id}
            onClick={() => setMobileTab(tab.id)}
            className={`flex-1 py-2 text-[9px] font-display uppercase tracking-widest transition-colors ${
              mobileTab === tab.id
                ? 'text-gold border-b-2 border-gold'
                : 'text-parchment-dim hover:text-parchment'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Mobile content */}
      <div className="md:hidden">
        {mobileTab === 'attacker' && (
          <UnitPanel
            gameData={gameData}
            panel={leftPanel}
            side="left"
              extraRules={debuffRules}
            onWeaponsChange={handleWeaponsChange}
            selectedWeapons={selectedWeapons}
            weaponQuantities={weaponQuantities}
            onQuantityChange={handleQuantityChange}
            onClearWeapons={handleClearWeapons}
            combatType={combatType}
            activeModifierIds={attackerActiveIds}
            onModifierToggle={toggleAttackerModifier}
            weaponAntiKeywords={selectedWeaponAntiKeywords}
            defenderKeywords={defenderKeywords}
            meltaActiveKeys={meltaActiveKeys}
            onMeltaToggle={key => setMeltaActiveKeys(prev => toggleKey(prev, key))}
            rapidFireActiveKeys={rapidFireActiveKeys}
            onRapidFireToggle={key => setRapidFireActiveKeys(prev => toggleKey(prev, key))}
          />
        )}
        {mobileTab === 'result' && (
          <DamageCalculator
            weapons={selectedWeapons}
            weaponQuantities={weaponQuantities}
            defenderModel={frontModel ?? null}
            allocation={allocation}
            defenderKeywords={defenderKeywords}
            attackerName={attackerName}
            defenderName={defenderName}
            mods={mods}
            leaderMods={leaderMods}
            leaderWeapons={leaderWeapons}
            combatType={combatType}
            onCombatTypeChange={setCombatType}
            unitMin={leftPanel.selectedUnit?.modelCountMin}
            unitMax={leftPanel.selectedUnit?.modelCountMax}
            meltaActiveKeys={meltaActiveKeys}
            rapidFireActiveKeys={rapidFireActiveKeys}
            defenderModels={defenderModels}
            onDefenderModelsChange={chooseCount}
            defenderMin={rightPanel.selectedUnit?.modelCountMin}
            defenderMax={rightPanel.selectedUnit?.modelCountMax}
            overwatchActive={overwatchActive}
            onOverwatchToggle={() => setOverwatchActive(v => !v)}
            onSwapSides={handleSwapSides}
          />
        )}
        {mobileTab === 'defender' && (
          <UnitPanel
            gameData={gameData}
            panel={rightPanel}
            side="right"
            defenderKeywords={defenderKeywords}
            modelIdx={defenderModelIdx}
            onModelIdxChange={chooseModel}
            combatType={combatType}
            activeModifierIds={defenderActiveIds}
            onModifierToggle={toggleDefenderModifier}
          />
        )}
      </div>

      {/* Desktop 3-column layout */}
      <div className="hidden md:grid md:grid-cols-[1fr_280px_1fr] min-h-[calc(100vh-2.5rem)]">
        <div className="border-r border-rim-bright overflow-y-auto pb-16">
          <UnitPanel
            gameData={gameData}
            panel={leftPanel}
            side="left"
              extraRules={debuffRules}
            onWeaponsChange={handleWeaponsChange}
            selectedWeapons={selectedWeapons}
            weaponQuantities={weaponQuantities}
            onQuantityChange={handleQuantityChange}
            onClearWeapons={handleClearWeapons}
            combatType={combatType}
            activeModifierIds={attackerActiveIds}
            onModifierToggle={toggleAttackerModifier}
            weaponAntiKeywords={selectedWeaponAntiKeywords}
            defenderKeywords={defenderKeywords}
            meltaActiveKeys={meltaActiveKeys}
            onMeltaToggle={key => setMeltaActiveKeys(prev => toggleKey(prev, key))}
            rapidFireActiveKeys={rapidFireActiveKeys}
            onRapidFireToggle={key => setRapidFireActiveKeys(prev => toggleKey(prev, key))}
          />
        </div>
        <div className="border-r border-rim-bright overflow-y-auto bg-surface-2">
          <div className="sticky top-10 max-h-[calc(100vh-2.5rem)] overflow-y-auto">
            <DamageCalculator
              weapons={selectedWeapons}
              weaponQuantities={weaponQuantities}
              defenderModel={frontModel ?? null}
            allocation={allocation}
              defenderKeywords={defenderKeywords}
              attackerName={attackerName}
              defenderName={defenderName}
              mods={mods}
              leaderMods={leaderMods}
              leaderWeapons={leaderWeapons}
              combatType={combatType}
              onCombatTypeChange={setCombatType}
              unitMin={leftPanel.selectedUnit?.modelCountMin}
              unitMax={leftPanel.selectedUnit?.modelCountMax}
              meltaActiveKeys={meltaActiveKeys}
              rapidFireActiveKeys={rapidFireActiveKeys}
              defenderModels={defenderModels}
              onDefenderModelsChange={chooseCount}
              defenderMin={rightPanel.selectedUnit?.modelCountMin}
              defenderMax={rightPanel.selectedUnit?.modelCountMax}
              overwatchActive={overwatchActive}
              onOverwatchToggle={() => setOverwatchActive(v => !v)}
              onSwapSides={handleSwapSides}
            />
          </div>
        </div>
        <div className="overflow-y-auto pb-16">
          <UnitPanel
            gameData={gameData}
            panel={rightPanel}
            side="right"
            defenderKeywords={defenderKeywords}
            modelIdx={defenderModelIdx}
            onModelIdxChange={chooseModel}
            combatType={combatType}
            activeModifierIds={defenderActiveIds}
            onModifierToggle={toggleDefenderModifier}
          />
        </div>
      </div>
    </div>
  )
}
