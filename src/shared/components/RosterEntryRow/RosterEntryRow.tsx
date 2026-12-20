import { useState } from 'react'
import { NavLink } from 'react-router-dom'
import type { Ability, Datasheet, RosterEntry, PointsCost, Enhancement, Detachment, WargearCost } from '@/types'
import {
  resolveModelCount, resolveEntryPoints, resolveEntryWargearSurcharge, attachmentKind, isCharacterDatasheet,
} from '@/core/utils/roster'
import { hasGroupedLoadout, resolveCarriedLoadout } from '@/core/utils/rosterView'
import { datasheetPath, mathhammerAttackerPath } from '@/core/constants/routes'
import { useGameDataContext } from '@/infrastructure/data/GameDataContext'
import { CostVariantPicker } from '@/shared/components/CostVariantPicker'
import { UnitImage } from '@/shared/components/UnitImage'
import { StatsBar } from '@/shared/components/StatsBar'
import { WeaponSelector } from '@/shared/components/WeaponSelector'
import { WeaponOptionsEditor } from '@/shared/components/WeaponOptionsEditor'
import { AbilityList } from '@/shared/components/AbilityList'
import { RuleTooltip } from '@/shared/components/RuleTooltip'

export interface AttachableEntry {
  entry: RosterEntry
  datasheet: Datasheet
  viaEnhancement: boolean
  /** The target already has another unit of this entry's kind (leader/support) attached. */
  slotTaken: boolean
}

interface Props {
  entry: RosterEntry
  datasheet: Datasheet
  rosterId: string
  costs: PointsCost[]
  wargearCosts: WargearCost[]
  selectedDetachments: Detachment[]
  availableEnhancements: Enhancement[]
  attachableEntries: AttachableEntry[]
  leadingEntries: { entry: RosterEntry; datasheet: Datasheet }[]
  onChangeCost: (cost: PointsCost) => void
  warlord: { isWarlord: boolean; forced: boolean; allowed: boolean }
  onChangeWarlord: (isWarlord: boolean) => void
  onChangeEnhancement: (enhancementId: string | null) => void
  onChangeAttachment: (attachedToEntryId: string | null) => void
  onChangeWeaponSelection: (ruleId: string, selection: number[]) => void
  onChangeWargearSelections: (selections: Record<string, number>) => void
  onRemove: () => void
  onDuplicate: () => void
  /** Why another copy can't be added; null when it can. */
  duplicateBlockedReason: string | null
  /** Battle view: nothing can be changed and only what the unit carries is shown. */
  battle: boolean
  /** Shown after the name of a character drawn above the unit it joins. */
  roleTag?: 'líder' | 'apoyo'
  /** Spell the attachment out, for when the list isn't arranged around it. */
  showAttachmentNotes: boolean
}

const linkClass =
  'text-[12px] font-mono text-crimson-bright hover:text-parchment uppercase tracking-wide border-b border-crimson-bright/40 hover:border-parchment transition-colors'

// Core-type abilities (Feel No Pain, Sigilo, Despliegue Profundo, etc.) as tappable badges,
// same treatment as DatasheetDetailPage's "Reglas Especiales" box — kept out of AbilityList's
// collapsed "Habilidades Comunes" group so they're visible without opening the accordion.
function CoreAbilityBadges({ abilities }: { abilities: Ability[] }) {
  const { coreRulesMap } = useGameDataContext()
  const coreAbils = abilities.filter(a => a.type === 'Core')
  if (coreAbils.length === 0) return null

  return (
    <div className="flex flex-wrap gap-1.5 px-3 py-2 border-b border-rim-bright bg-surface-3">
      {coreAbils.map((ab, i) => {
        const key = ab.name.toLowerCase()
        const rule = coreRulesMap[key] ?? Object.values(coreRulesMap).find(r => key.startsWith(r.name.toLowerCase()))
        return (
          <RuleTooltip key={i} name={ab.name} description={ab.description || rule?.description || ''} ruleId={rule?.id}>
            <span className="inline-block text-[10px] font-mono uppercase tracking-wide border border-gold/60 text-gold bg-surface-2 px-2 py-1 leading-none">
              {ab.name}
            </span>
          </RuleTooltip>
        )
      })}
    </div>
  )
}

function pillClass(selected: boolean): string {
  return `text-[10px] font-mono uppercase tracking-widest px-2 py-1 border transition-colors whitespace-nowrap ${
    selected
      ? 'border-crimson-bright text-parchment bg-crimson/10'
      : 'border-rim-bright text-parchment-dim hover:border-crimson hover:text-parchment'
  }`
}

export function RosterEntryRow({
  entry,
  datasheet,
  rosterId,
  costs,
  wargearCosts,
  selectedDetachments,
  availableEnhancements,
  attachableEntries,
  leadingEntries,
  onChangeCost,
  warlord,
  onChangeWarlord,
  onChangeEnhancement,
  onChangeAttachment,
  onChangeWeaponSelection,
  onChangeWargearSelections,
  onRemove,
  onDuplicate,
  duplicateBlockedReason,
  battle,
  roleTag,
  showAttachmentNotes,
}: Props) {
  const [expanded, setExpanded] = useState(false)
  const [showBlockedReason, setShowBlockedReason] = useState(false)

  const selectedDescription =
    costs.find(c => resolveModelCount(c, datasheet) === entry.modelCount)?.description ?? ''

  const isCharacter = isCharacterDatasheet(datasheet)
  const selectedEnhancement = availableEnhancements.find(e => e.id === entry.enhancementId)
  const attachedTo = attachableEntries.find(a => a.entry.id === entry.attachedToEntryId)
  const kindLabel = attachmentKind(datasheet) === 'support' ? 'apoyo' : 'líder'
  const loadout = resolveCarriedLoadout(datasheet, entry, wargearCosts)
  const wargearSurcharge = resolveEntryWargearSurcharge(entry, datasheet, wargearCosts)
  const entryPoints = resolveEntryPoints(entry, datasheet, costs, wargearCosts)

  return (
    <div className="bg-surface-2 border border-rim-bright">
      <div className="flex items-center gap-2 px-3 py-2">
        <button
          onClick={() => setExpanded(v => !v)}
          aria-expanded={expanded}
          className="min-w-0 flex-1 text-left flex items-center gap-2"
        >
          <span className="text-[10px] text-crimson-bright w-2.5 shrink-0">{expanded ? '▾' : '▸'}</span>
          <UnitImage key={datasheet.id} datasheetId={datasheet.id} size="sm" />
          <span className="min-w-0 flex-1">
            {/* Wraps rather than truncating: on a phone "Cadian Cast…" and "Cadian Comm…" read alike. */}
            <span className="block text-[13px] leading-snug font-display uppercase tracking-widest text-parchment break-words">
              {datasheet.name}
              {roleTag && (
                <>
                  {' '}
                  <span className="text-[10px] font-mono normal-case tracking-normal text-parchment-dim whitespace-nowrap">
                    ({roleTag})
                  </span>
                </>
              )}
            </span>
            <span className="block text-[10px] font-mono text-parchment-dim truncate mt-0.5">
              {entry.modelCount} {entry.modelCount === 1 ? 'miniatura' : 'miniaturas'}
              <span className="text-parchment-dim/60"> · {datasheet.role}</span>
            </span>
          </span>
        </button>

        <div className="shrink-0 text-right">
          <p className="text-[14px] font-mono text-parchment leading-none">
            {entryPoints}
            <span className="text-[10px] text-parchment-dim">pts</span>
          </p>
          {(wargearSurcharge > 0 || selectedEnhancement) && (
            <p className="text-[9px] font-mono text-gold mt-1 leading-none whitespace-nowrap">
              {wargearSurcharge > 0 && `+${wargearSurcharge} arm.`}
              {wargearSurcharge > 0 && selectedEnhancement && ' '}
              {selectedEnhancement && `+${selectedEnhancement.cost} mej.`}
            </p>
          )}
        </div>

        {!battle && (
          <div className="flex items-center shrink-0">
            <button
              onClick={() => {
                if (duplicateBlockedReason) setShowBlockedReason(v => !v)
                else onDuplicate()
              }}
              aria-label={`Duplicar ${datasheet.name}`}
              aria-disabled={duplicateBlockedReason !== null}
              title={duplicateBlockedReason ?? 'Duplicar'}
              className={`px-1.5 py-1 transition-colors ${
                duplicateBlockedReason ? 'text-parchment-dim/40' : 'text-parchment-dim hover:text-parchment'
              }`}
            >
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <rect x="5.5" y="5.5" width="8" height="8" />
                <path d="M10.5 3V2.5h-8v8H3" />
              </svg>
            </button>
            <button
              onClick={onRemove}
              aria-label={`Quitar ${datasheet.name}`}
              title="Quitar"
              className="text-[13px] font-mono leading-none text-parchment-dim hover:text-crimson-bright px-1.5 py-1 transition-colors"
            >
              ✕
            </button>
          </div>
        )}
      </div>

      {!battle && showBlockedReason && duplicateBlockedReason && (
        <p role="status" className="px-3 pb-2 text-[10px] font-mono text-gold text-right">{duplicateBlockedReason}</p>
      )}

      {showAttachmentNotes && (attachedTo || leadingEntries.length > 0) && (
        <div className="pl-[1.875rem] pr-3 pb-2 flex flex-col gap-0.5">
          {attachedTo && (
            <p className="text-[10px] font-mono text-parchment-dim italic">
              Adjuntado a: {attachedTo.datasheet.name}
              {attachedTo.viaEnhancement && ' (por mejora)'}
            </p>
          )}
          {leadingEntries.length > 0 && (
            <p className="text-[10px] font-mono text-parchment-dim italic">
              Liderado por:{' '}
              {leadingEntries
                .map(l => `${l.datasheet.name} (${attachmentKind(l.datasheet) === 'support' ? 'apoyo' : 'líder'})`)
                .join(', ')}
            </p>
          )}
        </div>
      )}

      {expanded && (
        <div className="px-3 pb-3 pt-2.5 space-y-2 border-t border-rim-bright">
          {!battle && costs.length > 1 && (
            <CostVariantPicker costs={costs} selectedDescription={selectedDescription} onSelect={onChangeCost} />
          )}

          {!battle && isCharacter && (
            <div>
              <p className="text-[10px] font-mono uppercase tracking-widest text-parchment-dim mb-1">Adjuntar a</p>
              {attachableEntries.length === 0 ? (
                <p className="text-[10px] font-mono uppercase tracking-widest text-parchment-dim/50">
                  Sin unidades disponibles
                </p>
              ) : (
                <div className="flex flex-wrap gap-1">
                  <button onClick={() => onChangeAttachment(null)} className={pillClass(!entry.attachedToEntryId)}>
                    Ninguno
                  </button>
                  {attachableEntries.map(({ entry: target, datasheet: targetDs, viaEnhancement, slotTaken }) => {
                    const selected = entry.attachedToEntryId === target.id
                    const blocked = slotTaken && !selected
                    return (
                      <button
                        key={target.id}
                        onClick={() => onChangeAttachment(target.id)}
                        disabled={blocked}
                        title={blocked ? `Ya tiene un ${kindLabel} adjuntado` : undefined}
                        className={`${pillClass(selected)} ${blocked ? 'opacity-40 cursor-not-allowed' : ''}`}
                      >
                        {targetDs.name}
                        {viaEnhancement && ' (por mejora)'}
                        {blocked && ` · ${kindLabel} ocupado`}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {battle && warlord.isWarlord && (
            <p className="text-[12px] font-mono uppercase tracking-widest text-parchment">Warlord</p>
          )}

          {!battle && isCharacter && warlord.allowed && (
            <label className="flex items-center gap-2 text-[12px] font-mono uppercase tracking-widest text-parchment-dim cursor-pointer">
              <input
                type="checkbox"
                checked={warlord.isWarlord}
                disabled={warlord.forced}
                onChange={e => onChangeWarlord(e.target.checked)}
              />
              Warlord{warlord.forced && ' (obligatorio)'}
            </label>
          )}

          {battle && selectedEnhancement && (
            <div>
              <p className="text-[10px] font-mono uppercase tracking-widest text-parchment-dim mb-1">
                Mejora: <span className="text-parchment">{selectedEnhancement.name}</span>
              </p>
              <p
                className="wh-html text-[11px] font-mono text-parchment-dim leading-relaxed"
                dangerouslySetInnerHTML={{ __html: selectedEnhancement.description }}
              />
            </div>
          )}

          {!battle && (isCharacter || availableEnhancements.length > 0) && (
            <div>
              <p className="text-[10px] font-mono uppercase tracking-widest text-parchment-dim mb-1">Mejora</p>
              <div className="flex flex-wrap gap-1">
                <button onClick={() => onChangeEnhancement(null)} className={pillClass(!entry.enhancementId)}>
                  Ninguno
                </button>
                {availableEnhancements.map(e => (
                  <button
                    key={e.id}
                    onClick={() => onChangeEnhancement(e.id)}
                    className={pillClass(entry.enhancementId === e.id)}
                  >
                    {e.name} · {e.cost}pts
                  </button>
                ))}
              </div>
              {selectedEnhancement && (
                <p
                  className="wh-html text-[11px] font-mono text-parchment-dim leading-relaxed mt-1.5"
                  dangerouslySetInnerHTML={{ __html: selectedEnhancement.description }}
                />
              )}
            </div>
          )}

          {!battle && (datasheet.unitComposition.length > 0 || datasheet.loadout) && (
            <div className="border border-rim-bright">
              <p className="text-[10px] font-mono uppercase tracking-widest text-parchment-dim px-2 py-1 bg-surface-3">
                Composición y Equipo
              </p>
              <div className="px-2 py-1.5 space-y-1">
                {datasheet.unitComposition.map((line, i) => (
                  <p
                    key={i}
                    className="wh-html text-[11px] font-mono text-parchment-dim"
                    dangerouslySetInnerHTML={{ __html: line }}
                  />
                ))}
                {datasheet.loadout && (
                  <p
                    className="text-[11px] font-mono text-parchment-dim mt-1 pt-1 border-t border-rim-bright"
                    dangerouslySetInnerHTML={{ __html: datasheet.loadout }}
                  />
                )}
              </div>
            </div>
          )}

          <StatsBar models={datasheet.models} />

          <CoreAbilityBadges abilities={datasheet.abilities} />

          {/* Edit view draws the weapons of a unit with option rules itself (grouped by rule, with their stats). */}
          {(battle || !hasGroupedLoadout(datasheet)) && (
            <WeaponSelector
              weapons={datasheet.weapons}
              quantities={loadout.quantities}
              split={loadout.split}
              carriedOnly={battle}
            />
          )}

          {battle && loadout.extras.length > 0 && (
            <p className="text-[11px] font-mono text-parchment-dim">
              <span className="uppercase tracking-widest">Equipo: </span>
              <span className="text-parchment">
                {loadout.extras.map(x => (x.qty > 1 ? `${x.qty}× ${x.name}` : x.name)).join(', ')}
              </span>
            </p>
          )}

          {!battle && (
            <WeaponOptionsEditor
              datasheet={datasheet}
              entry={entry}
              wargearCosts={wargearCosts}
              onChangeSelection={onChangeWeaponSelection}
              onChangeWargearSelections={onChangeWargearSelections}
            />
          )}

          <AbilityList abilities={datasheet.abilities} />

          <div className="flex flex-wrap gap-2 pt-1">
            <NavLink to={datasheetPath(datasheet.id)} className={linkClass}>
              Ficha
            </NavLink>
            <NavLink
              to={mathhammerAttackerPath(datasheet.id, datasheet.factionId, {
                detachmentIds: selectedDetachments.map(d => d.id),
                characterId: leadingEntries[0]?.datasheet.id,
                rosterId,
              })}
              className={linkClass}
            >
              Mathhammer
            </NavLink>
          </div>

          <button
            onClick={() => setExpanded(false)}
            className="w-full text-center text-[11px] font-mono uppercase tracking-widest text-parchment-dim hover:text-parchment border-t border-rim-bright pt-2"
          >
            ▴ Cerrar
          </button>
        </div>
      )}
    </div>
  )
}
