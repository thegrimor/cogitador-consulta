import { useEffect, useMemo, useRef, useState } from 'react'
import { UnitImage } from '@/shared/components/UnitImage'
import { NavLink } from 'react-router-dom'
import type { Datasheet, PointsCost, RosterEntry } from '@/types'
import { CostVariantPicker } from '@/shared/components/CostVariantPicker'
import { StatsBar } from '@/shared/components/StatsBar'
import { WeaponSelector } from '@/shared/components/WeaponSelector'
import { AbilityList } from '@/shared/components/AbilityList'
import { datasheetPath } from '@/core/constants/routes'
import {
  compareByRolePriority, resolveCostsForUnitIndex, resolveCostsForFactionContext,
  unitIndexInRoster, maxCopiesAllowed, roleCategoryLabel, groupByRoleCategory,
  ROLE_CATEGORY_LABELS, resolveWeaponQuantities, resolveSquadWeaponSplit,
} from '@/core/utils/roster'

const linkClass =
  'text-[12px] font-mono text-crimson-bright hover:text-parchment uppercase tracking-wide border-b border-crimson-bright/40 hover:border-parchment transition-colors'

// Default loadout at the datasheet's minimum size, so the weapon table shows who carries what
// the same way a roster entry would right after adding it.
function defaultQuantities(ds: Datasheet) {
  return resolveWeaponQuantities(ds, { id: '', datasheetId: ds.id, modelCount: ds.modelCountMin })
}

function defaultSplit(ds: Datasheet) {
  return resolveSquadWeaponSplit(ds, { id: '', datasheetId: ds.id, modelCount: ds.modelCountMin })
}

function modelCountLabel(ds: Datasheet): string {
  if (ds.modelCountMin <= 0) return ''
  if (ds.modelCountMin === ds.modelCountMax) {
    return ds.modelCountMin === 1 ? '1 miniatura' : `${ds.modelCountMin} miniaturas`
  }
  return `${ds.modelCountMin}-${ds.modelCountMax} miniaturas`
}

export interface AllySource {
  key: string
  label: string
  datasheets: Datasheet[]
  /** Points cap shared by everything taken from this source, and how much of it is spent. */
  budget?: { cap: number; used: number }
}

interface Props {
  factionDatasheets: Datasheet[]
  factionLabel: string
  /** Empty when this roster can't take allies — the source switcher then stays hidden. */
  allies: AllySource[]
  pointsCostMap: Record<string, PointsCost[]>
  entries: RosterEntry[]
  pointsLimit: number | null
  currentPoints: number
  rosterFactionId: string
  onAdd: (datasheet: Datasheet, cost: PointsCost) => void
  onClose: () => void
}

export function AddUnitModal({
  factionDatasheets,
  factionLabel,
  allies,
  pointsCostMap,
  entries,
  pointsLimit,
  currentPoints,
  rosterFactionId,
  onAdd,
  onClose,
}: Props) {
  const [source, setSource] = useState('faction')
  const [activeCategory, setActiveCategory] = useState('Todos')
  const [search, setSearch] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  // One open datasheet at a time keeps the long picker list from jumping around.
  const [expandedId, setExpandedId] = useState<string | null>(null)
  function toggleExpanded(id: string) {
    setExpandedId(current => (current === id ? null : id))
  }
  // Entries grow as the player adds without closing, so the starting count is the only
  // stable reference for "how many did I add in this sitting".
  const [entryCountOnOpen] = useState(entries.length)
  const addedCount = entries.length - entryCountOnOpen

  const canSwitchSource = allies.length > 0
  const ally = allies.find(a => a.key === source)
  const datasheets = ally?.datasheets ?? factionDatasheets

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previousOverflow
    }
  }, [onClose])

  useEffect(() => {
    searchRef.current?.focus()
  }, [])

  const categories = useMemo(
    () => [
      'Todos',
      ...ROLE_CATEGORY_LABELS.filter(label => datasheets.some(d => roleCategoryLabel(d.role) === label)),
    ],
    [datasheets],
  )

  const groups = useMemo(() => {
    const needle = search.trim().toLowerCase()
    const filtered = datasheets
      .filter(d => {
        const matchCategory = activeCategory === 'Todos' || roleCategoryLabel(d.role) === activeCategory
        const matchSearch = !needle || d.name.toLowerCase().includes(needle)
        return matchCategory && matchSearch
      })
      .sort(compareByRolePriority)
    return groupByRoleCategory(filtered, d => d.role)
  }, [datasheets, activeCategory, search])

  const totalShown = groups.reduce((sum, g) => sum + g.items.length, 0)
  const remaining = pointsLimit === null ? null : pointsLimit - currentPoints

  function switchSource(next: string) {
    setSource(next)
    setActiveCategory('Todos')
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex sm:items-center sm:justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Añadir unidad"
        className="bg-surface-2 border-rim-bright w-full h-full flex flex-col sm:h-auto sm:max-h-[90vh] sm:max-w-3xl sm:border"
        onClick={e => e.stopPropagation()}
      >
        <div className="h-1 bg-crimson shrink-0" />

        <div className="px-4 py-3 border-b border-rim-bright shrink-0 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[14px] font-display uppercase tracking-[2px] text-parchment">
              Añadir Unidad
            </p>
            <p className="text-[10px] font-mono uppercase tracking-widest text-parchment-dim mt-0.5">
              {currentPoints}
              {pointsLimit !== null ? ` / ${pointsLimit}` : ''} pts
              {remaining !== null && (
                <span className={remaining < 0 ? 'text-crimson-bright ml-1.5' : 'text-gold ml-1.5'}>
                  {remaining < 0 ? `${Math.abs(remaining)} de exceso` : `quedan ${remaining}`}
                </span>
              )}
              {ally?.budget && (
                <span className={`block mt-0.5 ${ally.budget.used > ally.budget.cap ? 'text-crimson-bright' : 'text-gold'}`}>
                  Aliados {ally.label} {ally.budget.used} / {ally.budget.cap} pts
                </span>
              )}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Cerrar"
            className="text-[16px] font-mono leading-none text-parchment-dim hover:text-crimson-bright shrink-0 px-2 py-1 transition-colors"
          >
            ✕
          </button>
        </div>

        {canSwitchSource && (
          <div className="flex shrink-0 border-b border-rim-bright">
            {[{ key: 'faction', label: factionLabel }, ...allies].map(({ key, label }) => (
              <button
                key={key}
                onClick={() => switchSource(key)}
                className={`flex-1 text-[11px] font-mono uppercase tracking-widest px-3 py-2 border-b-2 transition-colors ${
                  source === key
                    ? 'border-crimson-bright text-parchment bg-crimson/10'
                    : 'border-transparent text-parchment-dim hover:text-parchment'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        <div className="px-4 pt-3 pb-2 shrink-0 flex flex-col gap-2">
          <input
            ref={searchRef}
            type="text"
            placeholder="Buscar unidad…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full bg-surface-3 border border-rim-bright text-parchment text-[13px] font-mono px-3 py-2 placeholder-parchment-dim focus:outline-none focus:border-crimson-bright"
          />
          <div className="flex flex-wrap gap-1.5">
            {categories.map(category => (
              <button
                key={category}
                onClick={() => setActiveCategory(category)}
                className={`text-[10px] font-mono uppercase tracking-widest px-2.5 py-1 border transition-colors ${
                  activeCategory === category
                    ? 'border-crimson-bright text-parchment bg-crimson/10'
                    : 'border-rim-bright text-parchment-dim hover:border-crimson hover:text-parchment'
                }`}
              >
                {category}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-4 pb-3">
          {totalShown === 0 ? (
            <p className="text-[11px] font-mono text-parchment-dim text-center py-10 uppercase tracking-widest">
              Sin resultados
            </p>
          ) : (
            groups.map(group => (
              <div key={group.label} className="mb-3">
                <p className="text-[10px] font-display uppercase tracking-widest text-crimson-bright py-1 sticky top-0 bg-surface-2 z-10">
                  {group.label}
                </p>
                <div className="flex flex-col gap-1">
                  {group.items.map(ds => {
                    const contextCosts = resolveCostsForFactionContext(
                      pointsCostMap[ds.id] ?? [], ds.factionId, rosterFactionId,
                    )
                    // The Nth copy of a datasheet (e.g. a 2nd Defiler) can have a different
                    // surcharge tier than the 1st - that's not a player choice, so narrow to
                    // whichever tier this next copy would fall into before offering any picker.
                    const unitIndex = unitIndexInRoster(entries, ds.id, null)
                    const costs = resolveCostsForUnitIndex(contextCosts, unitIndex)
                    const cap = maxCopiesAllowed(ds, pointsLimit)
                    const atCap = unitIndex > cap
                    const inRoster = entries.filter(e => e.datasheetId === ds.id).length
                    const cheapest = costs.length > 0 ? Math.min(...costs.map(c => c.points)) : 0
                    const overBudget = remaining !== null && cheapest > remaining
                    // Unlike the roster's own limit (a warning), an ally cap blocks the add.
                    const allyRoom = ally?.budget ? ally.budget.cap - ally.budget.used : Infinity
                    const affordable = costs.filter(c => c.points <= allyRoom)
                    const overAllyCap = costs.length > 0 && affordable.length === 0
                    const isExpanded = expandedId === ds.id

                    return (
                      <div
                        key={ds.id}
                        className={`bg-surface-3 border px-3 py-2 transition-colors ${
                          atCap || overAllyCap ? 'border-rim-bright/50 opacity-60' : 'border-rim-bright'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <button
                              onClick={() => toggleExpanded(ds.id)}
                              aria-expanded={isExpanded}
                              className="w-full text-left flex items-start gap-2"
                            >
                              <span className="text-[10px] text-crimson-bright w-2.5 shrink-0 mt-0.5">
                                {isExpanded ? '▾' : '▸'}
                              </span>
                              <UnitImage datasheetId={ds.id} size="sm" />
                              <span className="min-w-0 flex-1">
                                <span className="text-[12px] font-display uppercase tracking-widest text-parchment flex items-center gap-1.5 flex-wrap">
                                  <span className="min-w-0">{ds.name}</span>
                                  {inRoster > 0 && (
                                    <span className="text-[9px] font-mono border border-crimson-bright text-crimson-bright px-1 py-px leading-none shrink-0">
                                      ×{inRoster}
                                    </span>
                                  )}
                                </span>
                                <span className="block text-[10px] font-mono text-parchment-dim mt-0.5 truncate">
                                  {ds.role}
                                  {modelCountLabel(ds) && ` · ${modelCountLabel(ds)}`}
                                  {overBudget && !atCap && (
                                    <span className="text-gold"> · no cabe</span>
                                  )}
                                </span>
                              </span>
                            </button>
                          </div>

                          <div className="shrink-0 flex justify-end">
                            {atCap ? (
                              <span className="text-[9px] font-mono uppercase tracking-widest px-2 py-1 border border-rim-bright text-parchment-dim/60 whitespace-nowrap">
                                {cap === 1 ? 'Ya en la lista' : `Límite ${cap}`}
                              </span>
                            ) : overAllyCap ? (
                              <span className="text-[9px] font-mono uppercase tracking-widest px-2 py-1 border border-rim-bright text-parchment-dim/60 whitespace-nowrap">
                                Supera {ally?.budget?.cap}
                              </span>
                            ) : costs.length === 1 ? (
                              <button
                                onClick={() => onAdd(ds, costs[0])}
                                className="text-[10px] font-mono uppercase tracking-widest px-2.5 py-1 border border-rim-bright text-parchment-dim hover:border-crimson-bright hover:text-parchment hover:bg-crimson/10 transition-colors whitespace-nowrap"
                              >
                                + {costs[0].points}pts
                              </button>
                            ) : costs.length === 0 ? (
                              <button
                                onClick={() => onAdd(ds, { datasheetId: ds.id, description: '', points: 0 })}
                                className="text-[10px] font-mono uppercase tracking-widest px-2.5 py-1 border border-rim-bright text-parchment-dim hover:border-crimson-bright hover:text-parchment hover:bg-crimson/10 transition-colors whitespace-nowrap"
                              >
                                + 0pts
                              </button>
                            ) : null}
                          </div>
                        </div>

                        {!atCap && !overAllyCap && costs.length > 1 && (
                          <div className="mt-1.5">
                            <CostVariantPicker costs={affordable} selectedDescription="" onSelect={cost => onAdd(ds, cost)} />
                          </div>
                        )}

                        {isExpanded && (
                          <div className="mt-2 pt-2.5 space-y-2 border-t border-rim-bright">
                            {(ds.unitComposition.length > 0 || ds.loadout) && (
                              <div className="border border-rim-bright">
                                <p className="text-[10px] font-mono uppercase tracking-widest text-parchment-dim px-2 py-1 bg-surface-3">
                                  Composición y Equipo
                                </p>
                                <div className="px-2 py-1.5 space-y-1">
                                  {ds.unitComposition.map((line, i) => (
                                    <p
                                      key={i}
                                      className="wh-html text-[11px] font-mono text-parchment-dim"
                                      dangerouslySetInnerHTML={{ __html: line }}
                                    />
                                  ))}
                                  {ds.loadout && (
                                    <p
                                      className="text-[11px] font-mono text-parchment-dim mt-1 pt-1 border-t border-rim-bright"
                                      dangerouslySetInnerHTML={{ __html: ds.loadout }}
                                    />
                                  )}
                                </div>
                              </div>
                            )}

                            <StatsBar models={ds.models} />
                            <WeaponSelector weapons={ds.weapons} quantities={defaultQuantities(ds)} split={defaultSplit(ds)} />
                            <AbilityList abilities={ds.abilities} factionId={ds.factionId} />

                            <div className="flex flex-wrap gap-2 pt-1">
                              <NavLink to={datasheetPath(ds.id)} className={linkClass}>
                                Ficha
                              </NavLink>
                            </div>

                            <button
                              onClick={() => toggleExpanded(ds.id)}
                              className="w-full text-center text-[11px] font-mono uppercase tracking-widest text-parchment-dim hover:text-parchment border-t border-rim-bright pt-2"
                            >
                              ▴ Cerrar
                            </button>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="px-4 py-3 border-t border-rim-bright shrink-0 flex items-center justify-between gap-3">
          <span className="text-[10px] font-mono uppercase tracking-widest text-parchment-dim">
            {addedCount > 0
              ? `${addedCount} ${addedCount === 1 ? 'unidad añadida' : 'unidades añadidas'}`
              : `${totalShown} ${totalShown === 1 ? 'unidad' : 'unidades'}`}
          </span>
          <button
            onClick={onClose}
            className="text-[11px] font-mono uppercase tracking-widest px-4 py-1.5 border border-crimson-bright text-parchment hover:bg-crimson/10 transition-colors"
          >
            Hecho
          </button>
        </div>
      </div>
    </div>
  )
}
