import { useState } from 'react'
import { useParams, useNavigate, useLocation } from 'react-router-dom'
import { useGameDataContext } from '@/infrastructure/data/GameDataContext'
import { useAppSelector, useAppDispatch } from '@/store/hooks'
import {
  selectRosterById,
  renameRoster,
  setPointsLimit,
  setDetachments,
  addEntry,
  updateEntry,
  removeEntry,
  setEntryEnhancement,
  setEntryWarlord,
  setEntryAttachment,
  setEntryWeaponSelection,
  setEntryWargearSelections,
  duplicateEntry,
  setBattleReady,
} from '@/store/rosterSlice'
import { selectSettings } from '@/store/authSlice'
import { buildRosterBlocks } from '@/core/utils/rosterView'
import { Modal } from '@/shared/components/Modal'
import {
  resolveModelCount, compareByRolePriority, sumDetachmentPoints, groupByRoleCategory,
  resolveCostsForUnitIndex, resolveCostsForFactionContext, unitIndexInRoster, resolveRosterTotalPoints,
  DETACHMENT_POINTS_BUDGET, isMultiDetachmentAllowed, isAttachmentSlotTaken, isBarredFromEnhancements, canBearUnmappedEnhancement, resolveWarlord,
  attachmentKind, maxCopiesAllowed,
} from '@/core/utils/roster'
import { RosterEntryRow } from '@/shared/components/RosterEntryRow'
import { AddUnitModal } from '@/shared/components/AddUnitModal'
import { RulesReference } from '@/shared/components/RulesReference'
import { DetachmentSelectModal } from '@/shared/components/DetachmentSelectModal'
import { RosterQrExportModal } from '@/shared/components/RosterQrModal'
import { ROUTES } from '@/core/constants/routes'
import { DECK_COLORS, dispositionDeckSlug, dispositionList } from '@/core/constants/missionDeckColors'
import { forFaction, forFactionFromMap, datasheetsForFaction } from '@/core/constants/factionFamily'
import { ENHANCEMENT_ATTACHMENTS } from '@/core/constants/enhancementAttachments'
import {
  ALLY_FACTION_ID, canTakeImperialAgents, canHostDeathwatchAllies, isDeathwatchAlly,
  DEATHWATCH_FACTION_ID, DEATHWATCH_SUPPORT_DETACHMENT_ID, DEATHWATCH_ALLY_POINTS_CAP,
} from '@/core/constants/allies'
import {
  deathwatchAllyProblems, isKillTeamAllyEntry, resolveDeathwatchAllyPoints,
} from '@/core/utils/deathwatchAllies'
import { rosterWarnings } from '@/core/utils/rosterWarnings'
import type { Datasheet, PointsCost, RosterEntry } from '@/types'
import type { AttachableEntry } from '@/shared/components/RosterEntryRow'

export function RosterEditPage() {
  const { rosterId: rosterIdParam } = useParams<{ rosterId: string }>()
  const {
    factions,
    datasheets,
    detachments,
    detachmentAbilities,
    stratagems,
    armyRulesByFaction,
    enhancements,
    datasheetEnhancements,
    pointsCostMap,
    wargearCostMap,
    leaderMap,
  } = useGameDataContext()
  const roster = useAppSelector(state =>
    rosterIdParam ? selectRosterById(state, rosterIdParam) : undefined,
  )
  const dispatch = useAppDispatch()
  const navigate = useNavigate()
  const settings = useAppSelector(selectSettings)
  const [removalId, setRemovalId] = useState<string | null>(null)

  // null means "not being edited" — the input then renders the live roster value. Seeding these
  // from `roster` at mount went stale whenever the rosters fetch landed after the first render
  // (`RequireAuth` waits for the auth check, not for `hydrateRosters`), which on a slow
  // connection left the name and limit inputs blank for the rest of the session.
  const [nameDraft, setNameDraft] = useState<string | null>(null)
  const [limitDraft, setLimitDraft] = useState<string | null>(null)
  const [detachmentModalOpen, setDetachmentModalOpen] = useState(false)
  const [qrModalOpen, setQrModalOpen] = useState(false)
  // The add-unit modal is a history entry (router state), so the browser/phone back gesture
  // closes it and returns to the list instead of leaving the roster.
  const location = useLocation()
  const addUnitOpen = (location.state as { addUnit?: boolean } | null)?.addUnit === true
  const openAddUnit = () => navigate(location.pathname + location.search, { state: { addUnit: true } })
  const closeAddUnit = () => {
    // Opened in-app → pop our own entry; reached by reload/deep link → just clear the state.
    if (location.key !== 'default' && window.history.length > 1) navigate(-1)
    else navigate(location.pathname + location.search, { replace: true, state: null })
  }

  if (!roster || !rosterIdParam) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <p className="text-[12px] font-mono text-parchment-dim uppercase tracking-widest">
          Lista no encontrada
        </p>
      </div>
    )
  }

  const rosterId = rosterIdParam
  const faction = factions.find(f => f.id === roster.factionId)
  const factionDetachments = forFaction(detachments, roster.factionId)
  const factionDatasheets = datasheetsForFaction(datasheets, roster.factionId).filter(d => !d.isVirtual)
  const alliesOf = (factionId: string) => datasheets.filter(d => d.factionId === factionId && !d.isVirtual)
  const hasDeathwatchSupport = canHostDeathwatchAllies(roster.factionId)
    && roster.detachmentIds.includes(DEATHWATCH_SUPPORT_DETACHMENT_ID)
  const deathwatchPoints = resolveDeathwatchAllyPoints(roster, datasheets, pointsCostMap, wargearCostMap, enhancements)
  const deathwatchProblems = deathwatchAllyProblems(roster, datasheets, pointsCostMap, wargearCostMap, enhancements)
  const allies = [
    ...(canTakeImperialAgents(roster.factionId)
      ? [{ key: 'agents', label: 'Agentes del Imperio', datasheets: alliesOf(ALLY_FACTION_ID) }]
      : []),
    ...(hasDeathwatchSupport
      ? [{
          key: 'deathwatch', label: 'Deathwatch', datasheets: alliesOf(DEATHWATCH_FACTION_ID),
          budget: { cap: DEATHWATCH_ALLY_POINTS_CAP, used: deathwatchPoints },
        }]
      : []),
  ]
  const datasheetById = new Map(datasheets.map(d => [d.id, d]))
  const warlordState = resolveWarlord(roster.entries, datasheetById, roster.factionId)
  const warnings = [...rosterWarnings(roster, datasheetById), ...deathwatchProblems]
  const selectedDetachments = factionDetachments.filter(d => roster.detachmentIds.includes(d.id))
  const selectedDetachmentIds = new Set(roster.detachmentIds)
  // Force Dispositions the selected detachments offer, each with the detachments that grant it.
  const availableDispositions = (() => {
    const byName = new Map<string, string[]>()
    for (const d of selectedDetachments) {
      for (const name of dispositionList(d.disposition)) {
        byName.set(name, [...(byName.get(name) ?? []), d.name])
      }
    }
    return [...byName].map(([name, detachments]) => ({ name, detachments }))
  })()
  const activeDetachmentAbilities = detachmentAbilities.filter(da => selectedDetachmentIds.has(da.detachmentId))
  // Some enhancements have no rows in Datasheets_enhancements.csv (a scrape gap, mostly
  // keyword-restricted enhancements like "TERMINATOR model only") — without a fallback
  // they'd never be selectable by anyone. Treat those as unrestricted within their detachment.
  const mappedEnhancementIds = new Set(Object.values(datasheetEnhancements).flat())

  const sortedEntries = roster.entries
    .map(entry => ({ entry, datasheet: datasheetById.get(entry.datasheetId) }))
    .filter((x): x is { entry: RosterEntry; datasheet: Datasheet } => !!x.datasheet)
    .sort((a, b) => compareByRolePriority(a.datasheet, b.datasheet))
  const battle = roster.battleReady === true
  const nest = settings.nestAttachedUnits
  // A block led by characters is filed and sorted under the first of them.
  const headName = (b: { unit: { datasheet: Datasheet }; attached: { datasheet: Datasheet }[] }) =>
    (b.attached[0] ?? b.unit).datasheet.name
  const entryGroups = groupByRoleCategory(buildRosterBlocks(sortedEntries, nest), b => b.role)
    .map(group => ({ ...group, items: [...group.items].sort((a, b) => headName(a).localeCompare(headName(b), 'es')) }))

  const combinedTotal = resolveRosterTotalPoints(roster, datasheets, pointsCostMap, wargearCostMap, enhancements)
  const overLimit = roster.pointsLimit !== null && combinedTotal > roster.pointsLimit
  const remaining = roster.pointsLimit === null ? null : roster.pointsLimit - combinedTotal
  const usedPct = roster.pointsLimit ? Math.min(100, (combinedTotal / roster.pointsLimit) * 100) : 0
  const detachmentDp = sumDetachmentPoints(detachments, roster.detachmentIds)
  // The DP budget only exists once multiple detachments are on the table; below that threshold
  // there's a single detachment and its cost isn't something the player is spending against a cap.
  const multiDetachmentMode = isMultiDetachmentAllowed(roster.pointsLimit)
  const dpAtBudget = multiDetachmentMode && detachmentDp >= DETACHMENT_POINTS_BUDGET
  const nameValue = nameDraft ?? roster.name
  const limitValue = limitDraft ?? (roster.pointsLimit !== null ? String(roster.pointsLimit) : '')

  function commitName() {
    const trimmed = (nameDraft ?? '').trim()
    if (trimmed && trimmed !== roster!.name) dispatch(renameRoster({ id: rosterId!, name: trimmed }))
    setNameDraft(null)
  }

  function commitLimit() {
    if (limitDraft === null) return
    const parsed = parseInt(limitDraft, 10)
    const value = Number.isFinite(parsed) && parsed > 0 ? parsed : null
    dispatch(setPointsLimit({ id: rosterId!, pointsLimit: value }))
    setLimitDraft(null)
  }

  function duplicateBlockedReason(entry: RosterEntry, datasheet: Datasheet): string | null {
    const cap = maxCopiesAllowed(datasheet, roster!.pointsLimit)
    if (unitIndexInRoster(roster!.entries, datasheet.id, null) > cap) {
      return cap === 1 ? 'Solo puede haber una.' : `Ya tienes ${cap}, el máximo para este tamaño de partida.`
    }
    if (isDeathwatchAlly(datasheet, roster!.factionId)) {
      const copy = { ...entry, id: 'copy', enhancementId: undefined }
      const withCopy = { ...roster!, entries: [...roster!.entries, copy] }
      const points = resolveDeathwatchAllyPoints(withCopy, datasheets, pointsCostMap, wargearCostMap, enhancements)
      if (points > DEATHWATCH_ALLY_POINTS_CAP) {
        return `La copia superaría los ${DEATHWATCH_ALLY_POINTS_CAP} pts de aliados Deathwatch.`
      }
    }
    return null
  }

  function requestRemoval(entryId: string) {
    if (settings.confirmRemoveUnit) setRemovalId(entryId)
    else dispatch(removeEntry({ rosterId, entryId }))
  }

  const pendingRemoval = sortedEntries.find(x => x.entry.id === removalId)
  const releasedByRemoval = sortedEntries.filter(x => removalId !== null && x.entry.attachedToEntryId === removalId)

  function handleAddUnit(datasheet: Datasheet, cost: PointsCost) {
    dispatch(
      addEntry({
        rosterId,
        entry: {
          datasheetId: datasheet.id,
          modelCount: resolveModelCount(cost, datasheet),
        },
      }),
    )
  }

  const renderEntry = ({ entry, datasheet }: { entry: RosterEntry; datasheet: Datasheet }, asHead: boolean) => {
    // Surcharge tiers (2nd+/3rd+ copy of a datasheet) aren't a player choice -
    // narrow to whichever tier this entry's position in the roster falls into,
    // leaving only genuine squad-size choices (if any) selectable.
    const unitIndex = unitIndexInRoster(roster.entries, entry.datasheetId, entry.id)
    const contextCosts = resolveCostsForFactionContext(
      pointsCostMap[entry.datasheetId] ?? [], datasheet.factionId, roster.factionId,
    )
    const costs = resolveCostsForUnitIndex(contextCosts, unitIndex)
    const validEnhancementIds = new Set(datasheetEnhancements[entry.datasheetId] ?? [])
    // Epic Hero characters can never bear an Enhancement (the "unmapped => unrestricted"
    // fallback below would otherwise offer them every unmapped one).
    const killTeamOnly = isKillTeamAllyEntry(entry, roster.entries, datasheetById, roster.factionId)
    const availableEnhancements = isBarredFromEnhancements(datasheet) ? [] : enhancements.filter(
      e => selectedDetachmentIds.has(e.detachmentId) &&
        (!killTeamOnly || e.detachmentId === DEATHWATCH_SUPPORT_DETACHMENT_ID) &&
        (validEnhancementIds.has(e.id) ||
          (!mappedEnhancementIds.has(e.id) && canBearUnmappedEnhancement(e, datasheet))),
    )
    const eligibleTargetIds = new Set(leaderMap[datasheet.id] ?? [])
    const enhancementTargetIds = new Set(
      entry.enhancementId ? ENHANCEMENT_ATTACHMENTS[entry.enhancementId] ?? [] : [],
    )
    const attachableEntries = roster.entries
      .filter(other =>
        other.id !== entry.id && (eligibleTargetIds.has(other.datasheetId) || enhancementTargetIds.has(other.datasheetId)),
      )
      .map(other => ({
        entry: other,
        datasheet: datasheetById.get(other.datasheetId),
        viaEnhancement: !eligibleTargetIds.has(other.datasheetId) && enhancementTargetIds.has(other.datasheetId),
        // One leader + one support per bodyguard unit: a target already carrying
        // another unit of this entry's kind is shown but not selectable.
        slotTaken: isAttachmentSlotTaken(roster.entries, other, datasheet, entry.id, datasheetById),
      }))
      .filter((x): x is AttachableEntry => !!x.datasheet)
    const leadingEntries = roster.entries
      .filter(other => other.attachedToEntryId === entry.id)
      .map(other => ({ entry: other, datasheet: datasheetById.get(other.datasheetId) }))
      .filter((x): x is { entry: RosterEntry; datasheet: Datasheet } => !!x.datasheet)
    return (
      <RosterEntryRow
        key={entry.id}
        entry={entry}
        datasheet={datasheet}
        rosterId={rosterId}
        costs={costs}
        wargearCosts={wargearCostMap[datasheet.id] ?? []}
        selectedDetachments={selectedDetachments}
        availableEnhancements={availableEnhancements}
        attachableEntries={attachableEntries}
        leadingEntries={leadingEntries}
        onChangeCost={cost =>
          dispatch(
            updateEntry({
              rosterId,
              entryId: entry.id,
              changes: { modelCount: resolveModelCount(cost, datasheet) },
            }),
          )
        }
        warlord={{
          isWarlord: warlordState.warlordId === entry.id,
          forced: warlordState.mandatoryIds.length === 1 && warlordState.mandatoryIds[0] === entry.id,
          // With a mandatory Warlord in the list, only those can be picked; an allied
          // Deathwatch model never can.
          allowed: !isDeathwatchAlly(datasheet, roster.factionId)
            && (warlordState.mandatoryIds.length === 0 || warlordState.mandatoryIds.includes(entry.id)),
        }}
        onChangeWarlord={isWarlord =>
          dispatch(setEntryWarlord({ rosterId, entryId: entry.id, isWarlord }))
        }
        onChangeEnhancement={enhancementId =>
          dispatch(setEntryEnhancement({ rosterId, entryId: entry.id, enhancementId }))
        }
        onChangeAttachment={attachedToEntryId => {
          dispatch(setEntryAttachment({ rosterId, entryId: entry.id, attachedToEntryId }))
          // Joining a Kill Team drops an Enhancement that unit may not carry.
          const joined = { ...entry, attachedToEntryId: attachedToEntryId ?? undefined }
          const enhancement = enhancements.find(e => e.id === entry.enhancementId)
          if (enhancement && enhancement.detachmentId !== DEATHWATCH_SUPPORT_DETACHMENT_ID
            && isKillTeamAllyEntry(joined, roster.entries, datasheetById, roster.factionId)) {
            dispatch(setEntryEnhancement({ rosterId, entryId: entry.id, enhancementId: null }))
          }
        }}
        onChangeWeaponSelection={(ruleId, selection) =>
          dispatch(setEntryWeaponSelection({ rosterId, entryId: entry.id, ruleId, selection }))
        }
        onChangeWargearSelections={selections =>
          dispatch(setEntryWargearSelections({ rosterId, entryId: entry.id, selections }))
        }
        onRemove={() => requestRemoval(entry.id)}
        onDuplicate={() => dispatch(duplicateEntry({ rosterId, entryId: entry.id }))}
        duplicateBlockedReason={duplicateBlockedReason(entry, datasheet)}
        battle={battle}
        roleTag={asHead ? (attachmentKind(datasheet) === 'support' ? 'apoyo' : 'líder') : undefined}
        showAttachmentNotes={!nest}
      />
    )
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-6">
      <button
        onClick={() => navigate(ROUTES.ROSTER)}
        className="text-[11px] font-mono uppercase tracking-widest text-parchment-dim hover:text-parchment mb-3 flex items-center gap-1"
      >
        ← Listas de Ejército
      </button>

      <div className="h-1 bg-crimson mb-3" />

      {/* Identidad de la lista */}
      <div className="flex items-start justify-between gap-4 mb-4">
        <div className="min-w-0 flex-1">
          <input
            type="text"
            value={nameValue}
            readOnly={battle}
            onChange={e => setNameDraft(e.target.value)}
            onBlur={commitName}
            aria-label="Nombre de la lista"
            className="w-full text-[16px] font-display uppercase tracking-[3px] text-parchment bg-transparent focus:outline-none focus:border-b focus:border-crimson-bright"
          />
          <p className="text-[11px] font-mono uppercase tracking-[2px] text-parchment-dim mt-0.5">
            {faction?.name ?? roster.factionId}
            <span className="text-parchment-dim/60">
              {' · '}
              {roster.entries.length} {roster.entries.length === 1 ? 'unidad' : 'unidades'}
            </span>
          </p>
        </div>
        <button
          onClick={() => setQrModalOpen(true)}
          className="text-[10px] font-mono uppercase tracking-widest px-2.5 py-1 border border-rim-bright text-parchment-dim hover:border-crimson hover:text-parchment shrink-0 transition-colors"
        >
          Exportar
        </button>
      </div>

      {/* Destacamento y límite */}
      {/* Etiqueta encima del control en ambos anchos: en línea, un nombre de destacamento largo
          empujaba los chips por encima del bloque "Límite". */}
      <div className="border border-rim-bright bg-surface-2 mb-4 flex flex-col sm:flex-row sm:items-stretch">
        <div className="px-3 py-2.5 flex flex-col gap-1.5 flex-1 min-w-0">
          <span className="text-[10px] font-mono uppercase tracking-widest text-parchment-dim">
            Destacamento
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {selectedDetachments.length === 0 ? (
              <span className="text-[11px] font-mono text-parchment-dim/70 uppercase tracking-widest">
                Sin destacamento
              </span>
            ) : (
              selectedDetachments.map(d => (
                <span
                  key={d.id}
                  className="text-[11px] font-mono uppercase tracking-widest px-2 py-0.5 border border-crimson-bright text-parchment bg-crimson/10 inline-flex items-center gap-1.5 max-w-full"
                >
                  <span className="min-w-0 break-words">{d.name}</span>
                  {d.dp > 0 && <span className="text-crimson-bright font-bold shrink-0">{d.dp} DP</span>}
                </span>
              ))
            )}
            {!battle && (
              <button
                onClick={() => setDetachmentModalOpen(true)}
                className="text-[10px] font-mono uppercase tracking-widest px-2 py-0.5 border border-rim-bright text-parchment-dim hover:border-crimson hover:text-parchment transition-colors shrink-0"
              >
                {selectedDetachments.length === 0 ? 'Elegir' : 'Cambiar'}
              </button>
            )}
          </div>
          {availableDispositions.length > 0 && (
            <details className="group mt-0.5">
              <summary className="cursor-pointer select-none text-[10px] font-mono uppercase tracking-widest text-parchment-dim hover:text-parchment">
                Disposiciones disponibles ({availableDispositions.length})
              </summary>
              <ul className="mt-1.5 flex flex-col gap-1">
                {availableDispositions.map(({ name, detachments: from }) => {
                  const colors = DECK_COLORS[dispositionDeckSlug(name)]
                  return (
                    <li key={name} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span
                        className={`text-[10px] font-mono uppercase tracking-widest px-1.5 py-0.5 border ${
                          colors ? `${colors.borderSoft} ${colors.text}` : 'border-rim-bright text-parchment-dim'
                        }`}
                      >
                        {name}
                      </span>
                      {selectedDetachments.length > 1 && (
                        <span className="text-[10px] font-mono text-parchment-dim/70 break-words">
                          {from.join(', ')}
                        </span>
                      )}
                    </li>
                  )
                })}
              </ul>
            </details>
          )}
        </div>
        <div className="px-3 py-2.5 flex flex-col gap-1.5 shrink-0 border-t border-rim-bright sm:border-t-0 sm:border-l sm:border-rim-bright">
          <span className="text-[10px] font-mono uppercase tracking-widest text-parchment-dim">Límite</span>
          <input
            type="number"
            min={1}
            placeholder="Sin límite"
            readOnly={battle}
            value={limitValue}
            onChange={e => setLimitDraft(e.target.value)}
            onBlur={commitLimit}
            aria-label="Límite de puntos"
            className="w-28 bg-surface-3 border border-rim-bright text-parchment text-[12px] font-mono px-2 py-1 placeholder-parchment-dim focus:outline-none focus:border-crimson-bright"
          />
        </div>
      </div>

      {/* Puntos + acción principal */}
      <div
        className="sticky z-20 -mx-4 px-4 py-2 mb-5 bg-surface border-b border-rim-bright"
        style={{ top: 'var(--header-h, 2.5rem)' }}
      >
        <div className="grid grid-cols-[minmax(0,1fr)_auto] grid-rows-[minmax(1.5rem,auto)_1.5rem] items-center gap-x-3 gap-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <p
              className={`text-[15px] font-mono uppercase tracking-widest leading-none ${
                overLimit ? 'text-crimson-bright' : 'text-parchment'
              }`}
            >
              {combinedTotal}
              {roster.pointsLimit !== null && (
                <span className="text-parchment-dim text-[12px]"> / {roster.pointsLimit}</span>
              )}
              <span className="text-parchment-dim text-[11px]"> pts</span>
            </p>
            {(hasDeathwatchSupport || deathwatchPoints > 0) && (
              <span
                className={`text-[10px] font-mono font-bold uppercase tracking-widest border px-1.5 py-0.5 leading-none shrink-0 ${
                  deathwatchPoints > DEATHWATCH_ALLY_POINTS_CAP
                    ? 'border-crimson-bright text-crimson-bright'
                    : 'border-rim-bright text-parchment-dim'
                }`}
              >
                DW {deathwatchPoints} / {DEATHWATCH_ALLY_POINTS_CAP}
              </span>
            )}
            {detachmentDp > 0 && (
              <span
                className={`text-[10px] font-mono font-bold uppercase tracking-widest border px-1.5 py-0.5 leading-none shrink-0 ${
                  dpAtBudget
                    ? 'border-crimson-bright text-crimson-bright'
                    : 'border-rim-bright text-parchment-dim'
                }`}
              >
                {detachmentDp}
                {multiDetachmentMode && ` / ${DETACHMENT_POINTS_BUDGET}`} DP
              </span>
            )}
          </div>
          <div className="justify-self-end flex" role="group" aria-label="Modo de la lista">
            {([['Editar', false], ['Batalla', true]] as const).map(([label, value]) => (
              <button
                key={label}
                type="button"
                aria-pressed={battle === value}
                onClick={() => dispatch(setBattleReady({ id: rosterId, battleReady: value }))}
                className={`h-6 px-2.5 text-[10px] font-mono uppercase tracking-widest border transition-colors ${
                  value ? '-ml-px' : ''
                } ${
                  battle !== value
                    ? 'border-rim-bright text-parchment-dim hover:text-parchment'
                    : value
                      ? 'relative border-mode-battle text-mode-battle bg-mode-battle/15'
                      : 'relative border-mode-edit text-mode-edit bg-mode-edit/15'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <p
            className={`text-[10px] font-mono uppercase tracking-widest ${
              remaining !== null && remaining < 0 ? 'text-crimson-bright' : 'text-gold'
            }`}
          >
            {remaining === null ? '' : remaining < 0 ? `${Math.abs(remaining)} pts de exceso` : `Quedan ${remaining} pts`}
          </p>
          {!battle && (
            <button
              onClick={openAddUnit}
              className="justify-self-end h-6 px-2.5 text-[10px] font-mono uppercase tracking-widest border border-rim-bright text-parchment hover:border-crimson-bright hover:bg-crimson/20 transition-colors"
            >
              + Añadir
            </button>
          )}
        </div>
        {roster.pointsLimit !== null && (
          <div className="h-0.5 bg-surface-3 mt-2">
            <div
              className={`h-full transition-all ${overLimit ? 'bg-crimson-bright' : 'bg-crimson'}`}
              style={{ width: `${usedPct}%` }}
            />
          </div>
        )}
      </div>

      {warnings.length > 0 && (
        <div role="status" className="border border-amber bg-amber/10 px-3 py-2 mb-4">
          <p className="text-[10px] font-mono uppercase tracking-widest text-amber mb-1">
            ⚠ {warnings.length === 1 ? 'Aviso' : `${warnings.length} avisos`}
          </p>
          <ul className="flex flex-col gap-1">
            {warnings.map((warning, i) => (
              <li key={i} className="text-[11px] font-mono text-parchment">{warning}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Unidades */}
      <div className="flex flex-col gap-4 mb-6">
        {roster.entries.length === 0 ? (
          <div className="border border-dashed border-rim-bright py-12 px-4 flex flex-col items-center gap-3">
            <p className="text-[12px] font-mono text-parchment-dim uppercase tracking-widest text-center">
              Sin unidades añadidas
            </p>
            {!battle && (
              <button
                onClick={openAddUnit}
                className="text-[11px] font-mono uppercase tracking-widest px-4 py-2 border border-crimson-bright text-parchment bg-crimson/10 hover:bg-crimson/25 transition-colors"
              >
                + Añadir Unidad
              </button>
            )}
          </div>
        ) : (
          entryGroups.map(group => (
            <div key={group.label} className="flex flex-col gap-1.5">
              <div className="flex items-baseline gap-2 px-0.5">
                <p className="text-[11px] font-display uppercase tracking-widest text-crimson-bright">
                  {group.label}
                </p>
                <span className="text-[10px] font-mono text-parchment-dim">{group.items.length}</span>
                <span className="flex-1 h-px bg-rim-bright" />
              </div>
              {group.items.map(block => (
                block.attached.length === 0 ? renderEntry(block.unit, false) : (
                  <div key={block.unit.entry.id} className="flex flex-col gap-1.5 not-first:mt-1.5">
                    {block.attached.map(head => renderEntry(head, true))}
                    <div className="ml-3 pl-2.5 border-l-2 border-crimson">{renderEntry(block.unit, false)}</div>
                  </div>
                )
              ))}
            </div>
          ))
        )}
      </div>

      <RulesReference
        factionId={roster.factionId}
        detachments={selectedDetachments}
        detachmentAbilities={activeDetachmentAbilities}
        armyRules={forFactionFromMap(armyRulesByFaction, roster.factionId)}
        stratagems={stratagems}
      />

      {detachmentModalOpen && (
        <DetachmentSelectModal
          detachments={factionDetachments}
          selectedIds={roster.detachmentIds}
          pointsLimit={roster.pointsLimit}
          onClose={() => setDetachmentModalOpen(false)}
          onConfirm={detachmentIds => {
            dispatch(setDetachments({ rosterId, detachmentIds }))
            setDetachmentModalOpen(false)
          }}
        />
      )}

      {pendingRemoval && (
        <Modal
          role="alertdialog"
          title={`¿Quitar ${pendingRemoval.datasheet.name} de la lista?`}
          onClose={() => setRemovalId(null)}
        >
          {releasedByRemoval.length > 0 && (
            <p className="text-[11px] font-mono text-parchment-dim mb-3">
              {releasedByRemoval.map(x => x.datasheet.name).join(', ')} se queda en la lista, sin unidad adjunta.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              data-autofocus
              onClick={() => setRemovalId(null)}
              className="text-[11px] font-mono uppercase tracking-widest px-3 py-2 border border-rim-bright text-parchment-dim hover:text-parchment transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                dispatch(removeEntry({ rosterId, entryId: pendingRemoval.entry.id }))
                setRemovalId(null)
              }}
              className="text-[11px] font-mono uppercase tracking-widest px-3 py-2 border border-crimson-bright text-parchment bg-crimson/20 hover:bg-crimson/40 transition-colors"
            >
              Quitar
            </button>
          </div>
        </Modal>
      )}

      {addUnitOpen && !battle && (
        <AddUnitModal
          factionDatasheets={factionDatasheets}
          factionLabel={faction?.name ?? roster.factionId}
          allies={allies}
          pointsCostMap={pointsCostMap}
          entries={roster.entries}
          pointsLimit={roster.pointsLimit}
          currentPoints={combinedTotal}
          rosterFactionId={roster.factionId}
          onAdd={handleAddUnit}
          onClose={closeAddUnit}
        />
      )}

      {qrModalOpen && <RosterQrExportModal roster={roster} onClose={() => setQrModalOpen(false)} />}
    </div>
  )
}
