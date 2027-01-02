import { useMemo } from 'react'
import type { GameData, Datasheet, Detachment, DetachmentAbility, Stratagem, Enhancement } from '@/types'
import { useLocalStorage } from '@/shared/hooks/useLocalStorage'
import type { PanelSelection } from '../types'
import { forFaction, datasheetsForFaction } from '@/core/constants/factionFamily'
import { withGrantedWeapon } from '../utils/grantedWeapon'
import { passengersFor, withFiringDeck } from '../utils/firingDeck'
import { charactersFor, stratagemsFor, enhancementsFor } from '../utils/panelScope'

const EMPTY_SELECTION: PanelSelection = {
  factionId: null, detachmentIds: [], datasheetId: null, characterId: null, enhancementId: null,
}

export interface PanelState {
  selection: PanelSelection
  availableDetachments: Detachment[]
  availableUnits: Datasheet[]
  allUnitsForFaction: Datasheet[]
  selectedUnit: Datasheet | null
  selectedCharacter: Datasheet | null
  /** Units that can lend weapons through the selected transport's Firing Deck. */
  availablePassengers: Datasheet[]
  passengers: Datasheet[]
  addPassenger: (id: string) => void
  removePassenger: (id: string) => void
  availableCharacters: { datasheet: Datasheet; viaEnhancement: boolean }[]
  availableEnhancements: Enhancement[]
  detachmentAbilities: DetachmentAbility[]
  applicableStratagems: Stratagem[]
  rosterIds: string[] | null
  selectFaction: (id: string | null) => void
  selectDetachments: (ids: string[]) => void
  toggleDetachment: (id: string) => void
  selectUnit: (id: string | null) => void
  selectCharacter: (id: string | null) => void
  selectEnhancement: (id: string | null) => void
  setRosterIds: (ids: string[] | null) => void
  /** Overwrites the whole selection in one shot, bypassing the field-by-field reset
   * cascades the individual `select*` setters apply (e.g. `selectUnit` clearing
   * `characterId`) — for wholesale swaps of an already-valid selection, not incremental
   * UI-driven changes. */
  replaceSelection: (selection: PanelSelection) => void
}

export function usePanelState(gameData: GameData, storageKey: string): PanelState {
  const [selection, setSelection] = useLocalStorage<PanelSelection>(storageKey, EMPTY_SELECTION)
  const [rosterIds, setRosterIdsState] = useLocalStorage<string[] | null>(`${storageKey}-roster`, null)

  const availableDetachments = useMemo(
    () => selection.factionId
      ? forFaction(gameData.detachments, selection.factionId)
      : [],
    [gameData.detachments, selection.factionId],
  )

  const allUnitsForFaction = useMemo(
    () => {
      const factionId = selection.factionId
      if (!factionId) return []
      return datasheetsForFaction(gameData.datasheets, factionId)
        .filter(ds => !ds.isVirtual)
        .sort((a, b) => a.name.localeCompare(b.name))
    },
    [gameData.datasheets, selection.factionId],
  )

  const availableUnits = useMemo(
    () => rosterIds !== null
      ? allUnitsForFaction.filter(ds => rosterIds.includes(ds.id))
      : allUnitsForFaction,
    [allUnitsForFaction, rosterIds],
  )

  // A weapon granted by the Enhancement goes to the character, or to the unit when it has none.
  const granting = useMemo(
    () => gameData.enhancements.find(e => e.id === selection.enhancementId && e.grantsWeapon) ?? null,
    [gameData.enhancements, selection.enhancementId],
  )

  const passengers = useMemo(
    () => (selection.passengerIds ?? []).flatMap(id => gameData.datasheets.find(d => d.id === id) ?? []),
    [gameData.datasheets, selection.passengerIds],
  )

  const selectedUnit = useMemo(
    () => {
      const ds = gameData.datasheets.find(d => d.id === selection.datasheetId)
      return ds ? withFiringDeck(withGrantedWeapon(ds, selection.characterId ? null : granting), passengers) : null
    },
    [gameData.datasheets, selection.datasheetId, selection.characterId, granting, passengers],
  )

  const availablePassengers = useMemo(
    () => selectedUnit ? passengersFor(selectedUnit, availableUnits) : [],
    [selectedUnit, availableUnits],
  )

  const addPassenger = (id: string) =>
    setSelection(s => ({ ...s, passengerIds: [...(s.passengerIds ?? []).filter(p => p !== id), id] }))

  const removePassenger = (id: string) =>
    setSelection(s => ({ ...s, passengerIds: (s.passengerIds ?? []).filter(p => p !== id) }))

  const selectedCharacter = useMemo(
    () => {
      const ds = gameData.datasheets.find(d => d.id === selection.characterId)
      return ds ? withGrantedWeapon(ds, granting) : null
    },
    [gameData.datasheets, selection.characterId, granting],
  )

  const availableCharacters = useMemo(
    () => charactersFor(gameData, selectedUnit, selection.detachmentIds, rosterIds),
    [gameData, selectedUnit, selection.detachmentIds, rosterIds],
  )

  const detachmentAbilities = useMemo(
    () => gameData.detachmentAbilities.filter(da => selection.detachmentIds.includes(da.detachmentId)),
    [gameData.detachmentAbilities, selection.detachmentIds],
  )

  const applicableStratagems = useMemo(
    () => stratagemsFor(gameData, selectedUnit, selection.detachmentIds),
    [gameData, selectedUnit, selection.detachmentIds],
  )

  const availableEnhancements = useMemo(
    () => enhancementsFor(gameData, selectedUnit, { characterId: selection.characterId, detachmentIds: selection.detachmentIds }),
    [gameData, selection.characterId, selection.detachmentIds, selectedUnit],
  )

  const selectFaction = (factionId: string | null) => {
    setSelection({ factionId, detachmentIds: [], datasheetId: null, characterId: null, enhancementId: null })
    setRosterIdsState(null)
  }

  const selectDetachments = (detachmentIds: string[]) =>
    setSelection(s => ({ ...s, detachmentIds, enhancementId: null }))

  const toggleDetachment = (detachmentId: string) =>
    setSelection(s => ({
      ...s,
      detachmentIds: s.detachmentIds.includes(detachmentId)
        ? s.detachmentIds.filter(id => id !== detachmentId)
        : [...s.detachmentIds, detachmentId],
      enhancementId: null,
    }))

  const selectUnit = (datasheetId: string | null) =>
    setSelection(s => ({ ...s, datasheetId, characterId: null, enhancementId: null, passengerIds: [] }))

  const selectCharacter = (characterId: string | null) =>
    setSelection(s => ({ ...s, characterId, enhancementId: null }))

  const selectEnhancement = (enhancementId: string | null) =>
    setSelection(s => ({ ...s, enhancementId }))

  const setRosterIds = (ids: string[] | null) => setRosterIdsState(ids)

  const replaceSelection = (next: PanelSelection) => setSelection(next)

  return {
    selection, availableDetachments, availableUnits, allUnitsForFaction, selectedUnit, selectedCharacter,
    availableCharacters, availableEnhancements, detachmentAbilities, applicableStratagems,
    rosterIds,
    availablePassengers, passengers, addPassenger, removePassenger,
    selectFaction, selectDetachments, toggleDetachment, selectUnit, selectCharacter, selectEnhancement, setRosterIds,
    replaceSelection,
  }
}
