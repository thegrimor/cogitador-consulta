import { useState, useMemo } from 'react'
import { unitKeywords } from '../../utils/unitKeywords'
import { UnitSelector } from '../UnitSelector'
import { StatsBar } from '../StatsBar'
import { WeaponCard } from '../WeaponCard'
import { AbilityList } from '../AbilityList'
import { StratList } from '../StratList'
import { ModifierPanel } from '../ModifierPanel'
import { FiringDeck } from '../FiringDeck'
import { firingDeckSlots } from '../../utils/firingDeck'
import { deriveModifierRules, isRuleApplicable } from '../../utils/deriveRules'
import { defaultWeaponQuantity } from '../../utils/defaults'
import { parseBcpList } from '../../utils/parseBcpList'
import { isCharacterDatasheet } from '@/core/utils/roster'
import type { ModifierRule } from '../../types'
import type { GameData, Weapon, CombatType, Datasheet } from '@/types'
import type { PanelState } from '../../hooks/usePanelState'
import { datasheetBelongsToFaction, belongsToFaction } from '@/core/constants/factionFamily'

/** Weapon identity key. `line`+`name` alone isn't unique across datasheets — a unit and its
 * attached character can each have a weapon with the same name at the same table row (e.g.
 * Vertus Praetors / Shield-captain On Dawneagle Jetbike both have an "Interceptor lance" at
 * line 3), so the owning datasheet ('unit' vs 'char') must be part of the key or their
 * selection state, quantities and Melta/Rapid Fire toggles collide with each other. */
type WeaponOwner = 'unit' | 'char'

function wKey(w: Weapon, owner: WeaponOwner): string {
  return `${owner}:${w.line}:${w.name}`
}

interface Props {
  gameData: GameData
  panel: PanelState
  side: 'left' | 'right'
  /** `added` carries the default quantity of a weapon picked for the first time. */
  onWeaponsChange?: (ws: Weapon[], added?: { key: string; qty: number }) => void
  /** Defender only: the chosen model profile is owned by the page, so it survives remounts. */
  modelIdx?: number
  onModelIdxChange?: (i: number) => void
  selectedWeapons?: Weapon[]
  weaponQuantities?: Record<string, number>
  onQuantityChange?: (key: string, qty: number) => void
  onClearWeapons?: () => void
  /** Rules that come from the other side (penalties the defender can put on the attacker). */
  extraRules?: ModifierRule[]
  combatType?: CombatType
  activeModifierIds?: Set<string>
  onModifierToggle?: (id: string) => void
  weaponAntiKeywords?: string[]
  defenderKeywords?: string[]
  /** Keys (wKey format) of weapons whose Melta/Rapid Fire half-range bonus is currently
   * active — one independent toggle per selected weapon, since X varies per weapon. */
  meltaActiveKeys?: string[]
  onMeltaToggle?: (key: string) => void
  rapidFireActiveKeys?: string[]
  onRapidFireToggle?: (key: string) => void
}

export function UnitPanel({
  gameData, panel, side, onWeaponsChange, modelIdx: controlledModelIdx, onModelIdxChange, selectedWeapons = [],
  weaponQuantities = {}, onQuantityChange, onClearWeapons,
  combatType = 'ranged', activeModifierIds, onModifierToggle,
  weaponAntiKeywords = [], defenderKeywords = [],
  meltaActiveKeys = [], onMeltaToggle,
  rapidFireActiveKeys = [], onRapidFireToggle, extraRules,
}: Props) {
  const [ownModel, setOwnModel] = useState<{ id: string | null; idx: number }>({ id: null, idx: 0 })
  const [showImport, setShowImport] = useState(false)
  const [importText, setImportText] = useState('')
  const [importError, setImportError] = useState<string | null>(null)
  const { selectedUnit, detachmentAbilities, applicableStratagems, selectedCharacter, rosterIds, selection } = panel
  const isAttacker = side === 'left'

  function handleImport() {
    const parsed = parseBcpList(importText)
    if (!parsed) { setImportError('Formato no reconocido'); return }

    const faction = gameData.factions.find(
      f => f.name.toLowerCase() === parsed.factionName.toLowerCase()
    )
    if (!faction) { setImportError(`Ejército no encontrado: "${parsed.factionName}"`); return }

    const detachment = gameData.detachments.find(
      d => belongsToFaction(d.factionId, faction.id) &&
           d.name.toLowerCase() === parsed.detachmentName.toLowerCase()
    )

    const matchedIds = parsed.unitNames
      .map(name => gameData.datasheets.find(
        (ds: Datasheet) => datasheetBelongsToFaction(ds, faction.id) &&
              ds.name.toLowerCase() === name.toLowerCase()
      ))
      .filter((ds): ds is Datasheet => ds !== undefined)
      .map((ds: Datasheet) => ds.id)

    panel.selectFaction(faction.id)
    if (detachment) panel.selectDetachments([detachment.id])
    panel.setRosterIds(matchedIds)
    setShowImport(false)
    setImportError(null)
    setImportText('')
  }

  const modelIdx = controlledModelIdx ?? (ownModel.id === selectedUnit?.id ? ownModel.idx : 0)

  function handleModelSelect(i: number) {
    setOwnModel({ id: selectedUnit?.id ?? null, idx: i })
    onModelIdxChange?.(i)
  }

  function handleWeaponSelect(w: Weapon, owner: WeaponOwner) {
    if (!isAttacker || !onWeaponsChange) return
    // Reference equality, not name/line — two different datasheets can have a same-named
    // weapon object at the same table row (see WeaponOwner comment above).
    const exists = selectedWeapons.includes(w)
    if (exists) {
      onWeaponsChange(selectedWeapons.filter(x => x !== w))
    } else {
      const isMelee = w.range === 'Melee'
      const sameType = selectedWeapons.filter(x => (x.range === 'Melee') === isMelee)
      // The default goes along so the calculator sees it immediately.
      const key = wKey(w, owner)
      onWeaponsChange([...sameType, w], key in weaponQuantities ? undefined : { key, qty: defaultQtyFor(w, owner) })
    }
  }

  const anySelectedHeavy       = selectedWeapons.some(w => w.isHeavy)
  const anySelectedLance       = selectedWeapons.some(w => w.isLance)
  const anySelectedTorrent     = selectedWeapons.some(w => w.isTorrent)
  const anySelectedIndirect    = selectedWeapons.some(w => w.isIndirectFire)
  const anySelectedPsychic     = selectedWeapons.some(w => w.isPsychic)

  const heavyModActive = activeModifierIds?.has('weapon-heavy') ?? false

  function handleHeavyToggle() {
    onModifierToggle?.('weapon-heavy')
  }

  const characterDatasheet = panel.selectedCharacter


  function ownerSheet(owner: WeaponOwner) {
    return owner === 'char' ? characterDatasheet : selectedUnit
  }

  function defaultQtyFor(w: Weapon, owner: WeaponOwner): number {
    // Un personaje es una sola miniatura y lleva su propio equipo, no el de la unidad.
    if (w.deck) {
      const passenger = passengerSheet(w.deck.unitId)
      const carried = passenger ? defaultWeaponQuantity(passenger, { ...w, name: w.deck.name }, passenger.modelCountMin || 1) : 1
      return Math.max(1, Math.min(carried, Math.floor((deckSlots - deckUsed) / w.deck.cost)))
    }
    const sheet = ownerSheet(owner)
    return sheet ? defaultWeaponQuantity(sheet, w, owner === 'char' ? 1 : sheet.modelCountMin || 1) : 1
  }

  /** The stepper must never clamp below what the sheet carries (e.g. a single model with two). */
  function maxQtyFor(w: Weapon, owner: WeaponOwner): number {
    if (w.deck) return Math.max(1, getQty(w, owner) + Math.floor((deckSlots - deckUsed) / w.deck.cost))
    const sheet = ownerSheet(owner)
    if (!sheet) return 99
    return Math.max(sheet.modelCountMax, defaultQtyFor(w, owner), defaultWeaponQuantity(sheet, w, sheet.modelCountMax))
  }

  function getQty(w: Weapon, owner: WeaponOwner): number {
    return weaponQuantities[wKey(w, owner)] ?? defaultQtyFor(w, owner)
  }

  function adjustQty(w: Weapon, owner: WeaponOwner, delta: number, maxQty: number) {
    if (!onQuantityChange) return
    const current = getQty(w, owner)
    const next = Math.max(1, Math.min(maxQty, current + delta))
    onQuantityChange(wKey(w, owner), next)
  }

  // Lo que queda libre de Firing Deck, en miniaturas de la unidad dueña del arma.
  const deckSlots = selectedUnit ? firingDeckSlots(selectedUnit) : 0
  const deckUsed = selectedWeapons.reduce((t, w) => t + (w.deck ? w.deck.cost * getQty(w, 'unit') : 0), 0)

  function passengerSheet(id: string) {
    return panel.passengers.find(p => p.id === id)
  }

  const attackerKeywords = useMemo(
    () => selectedUnit
      ? unitKeywords(selectedUnit, selectedCharacter).map(k => k.toLowerCase())
      : [],
    [selectedUnit, selectedCharacter],
  )

  const baseRules = useMemo(
    () => deriveModifierRules(gameData, { selection, detachmentAbilities, applicableStratagems, selectedUnit, selectedCharacter, rosterIds }),
    [gameData, selection, detachmentAbilities, applicableStratagems, selectedUnit, selectedCharacter, rosterIds],
  )

  const visibleRules = useMemo(() => {
    const ctx = {
      isAttacker, enhancementId: selection.enhancementId, combatType,
      anySelectedHeavy, anySelectedLance, anySelectedTorrent, anySelectedIndirect, anySelectedPsychic,
      weaponAntiKeywords, defenderKeywords, attackerKeywords, hasCharacter: !!selectedCharacter,
    }
    const own = { ...ctx, isCharacterUnit: !!selectedUnit && isCharacterDatasheet(selectedUnit) }
    return [...baseRules, ...(extraRules ?? [])].filter(rule => isRuleApplicable(rule, own))
  }, [baseRules, extraRules, selectedUnit, isAttacker, selection, combatType, anySelectedHeavy, anySelectedLance, anySelectedTorrent, anySelectedIndirect, anySelectedPsychic, weaponAntiKeywords, defenderKeywords, attackerKeywords, selectedCharacter])

  const halfRangeWeapons = selectedWeapons.filter(w => w.isMelta || w.rapidFireValue !== '')

  /** Which datasheet a selected weapon (from the flat `selectedWeapons` list) came from —
   * needed to reconstruct its wKey outside the unit/character render loops that know it directly. */
  function ownerOf(w: Weapon): WeaponOwner {
    return characterDatasheet?.weapons.includes(w) ? 'char' : 'unit'
  }

  const roleLabel = selectedUnit?.role ? ` · ${selectedUnit.role}` : ''

  return (
    <div className="flex flex-col">
      {/* Panel header */}
      <div className={`px-3 py-2 border-b-2 ${isAttacker ? 'border-crimson' : 'border-gold'} bg-surface-2`}>
        <span className={`text-[10px] font-display uppercase tracking-[4px] ${isAttacker ? 'text-crimson' : 'text-gold'}`}>
          {isAttacker ? 'Atacante' : 'Defensor'}
        </span>
        {selectedUnit && (
          <span className="text-[9px] font-mono text-parchment-dim ml-2">{selectedUnit.name}{roleLabel}</span>
        )}
      </div>

      {/* Importar lista BCP */}
      <div className="border-b border-rim-bright">
        <div className="flex items-center gap-2 px-3 py-1.5">
          <button
            onClick={() => setShowImport(v => !v)}
            className="flex-1 flex items-center justify-between text-[9px] font-display uppercase tracking-widest text-parchment-dim hover:text-parchment transition-colors"
          >
            <span>Lista BCP</span>
            <span>{showImport ? '▴' : '▾'}</span>
          </button>
          {panel.rosterIds !== null && (
            <>
              <span className="text-[8px] font-mono bg-gold/20 text-gold-bright px-1.5 border border-gold/40">
                {panel.rosterIds.length} uds.
              </span>
              <button
                onClick={() => panel.setRosterIds(null)}
                className="text-[9px] font-display uppercase tracking-widest text-parchment-dim hover:text-crimson transition-colors px-1"
              >
                Limpiar
              </button>
            </>
          )}
        </div>
        {showImport && (
          <div className="px-3 pb-3 flex flex-col gap-2">
            <textarea
              value={importText}
              onChange={e => setImportText(e.target.value)}
              placeholder="Pega aquí tu lista BCP..."
              rows={6}
              className="w-full bg-surface-2 border border-rim-bright text-parchment font-mono text-[10px] px-2 py-1.5 outline-none focus:border-gold resize-none"
            />
            {importError && (
              <p className="text-[9px] font-mono text-crimson-bright">{importError}</p>
            )}
            <button
              onClick={handleImport}
              className="self-start px-3 py-1 text-[9px] font-display uppercase tracking-widest border border-gold/50 text-gold hover:bg-gold/10 transition-colors"
            >
              Importar
            </button>
          </div>
        )}
      </div>

      <UnitSelector gameData={gameData} panel={panel} />

      {selectedUnit && (
        <>
          <StatsBar
            models={selectedUnit.models}
            selectedIndex={modelIdx}
            onSelectIndex={handleModelSelect}
          />

          {/* Weapons section — attacker only */}
          {isAttacker && (
            <div>
              <div className="px-3 py-2 text-xs font-display uppercase tracking-wide text-gold border-b border-rim-bright bg-surface-2">
                Armamento
                <span className="text-parchment-dim normal-case tracking-normal font-mono ml-2">
                  (multiselección permitida)
                </span>
              </div>
              {selectedUnit.weapons.length === 0 ? (
                <p className="px-3 py-2 text-[10px] font-mono text-parchment-dim">
                  Sin armas registradas.
                </p>
              ) : (
                selectedUnit.weapons.filter(w => !w.deck).map((w, i) => {
                  const isSelected = selectedWeapons.includes(w)
                  const maxQty = maxQtyFor(w, 'unit')
                  const qty = getQty(w, 'unit')
                  return (
                    <div key={`${w.name}-${i}`}>
                      <WeaponCard
                        weapon={w}
                        isSelected={isSelected}
                        onSelect={w => handleWeaponSelect(w, 'unit')}
                        heavyModActive={w.isHeavy ? heavyModActive : undefined}
                        onHeavyToggle={w.isHeavy ? handleHeavyToggle : undefined}
                      />
                      {isSelected && onQuantityChange && (
                        <div className="flex items-center justify-between px-3 py-1.5 bg-surface-3 border-b border-rim-bright">
                          <span className="text-[9px] font-display uppercase tracking-wide text-gold">Atacantes</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => adjustQty(w, 'unit', -1, maxQty)}
                              className="w-5 h-5 border border-rim-bright text-parchment hover:border-gold hover:text-gold font-mono text-xs flex items-center justify-center transition-colors"
                            >−</button>
                            <span className="text-xs font-mono font-bold text-parchment w-6 text-center">×{qty}</span>
                            <button
                              onClick={() => adjustQty(w, 'unit', +1, maxQty)}
                              className="w-5 h-5 border border-rim-bright text-parchment hover:border-gold hover:text-gold font-mono text-xs flex items-center justify-center transition-colors"
                            >+</button>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })
              )}

              {deckSlots > 0 && (
                <FiringDeck
                  slots={deckSlots}
                  used={deckUsed}
                  weapons={selectedUnit.weapons.filter(w => w.deck)}
                  passengers={panel.passengers}
                  available={panel.availablePassengers}
                  selected={selectedWeapons}
                  quantity={w => getQty(w, 'unit')}
                  onAdd={panel.addPassenger}
                  onRemove={panel.removePassenger}
                  onSelect={w => handleWeaponSelect(w, 'unit')}
                  onAdjust={(w, delta) => adjustQty(w, 'unit', delta, maxQtyFor(w, 'unit'))}
                />
              )}

              {/* Character weapons section */}
              {characterDatasheet && characterDatasheet.weapons.length > 0 && (
                <>
                  <div className="px-3 py-2 text-xs font-display uppercase tracking-wide text-crimson border-b border-rim-bright bg-surface-2 mt-1">
                    {characterDatasheet.name}
                    <span className="text-parchment-dim normal-case tracking-normal font-mono ml-2 text-[9px]">
                      personaje adjunto
                    </span>
                  </div>
                  {characterDatasheet.weapons.map((w, i) => {
                    const isSelected = selectedWeapons.includes(w)
                    const qty = getQty(w, 'char')
                    return (
                      <div key={`char-${w.name}-${i}`}>
                        <WeaponCard
                          weapon={w}
                          isSelected={isSelected}
                          onSelect={w => handleWeaponSelect(w, 'char')}
                          heavyModActive={w.isHeavy ? heavyModActive : undefined}
                          onHeavyToggle={w.isHeavy ? handleHeavyToggle : undefined}
                          ownerLabel={characterDatasheet.name}
                        />
                        {isSelected && onQuantityChange && (
                          <div className="flex items-center justify-between px-3 py-1.5 bg-surface-3 border-b border-rim-bright">
                            <span className="text-[9px] font-display uppercase tracking-wide text-crimson">Atacantes</span>
                            <div className="flex items-center gap-1.5">
                              <button
                                onClick={() => adjustQty(w, 'char', -1, maxQtyFor(w, 'char'))}
                                className="w-5 h-5 border border-rim-bright text-parchment hover:border-crimson hover:text-crimson font-mono text-xs flex items-center justify-center transition-colors"
                              >−</button>
                              <span className="text-xs font-mono font-bold text-parchment w-6 text-center">×{qty}</span>
                              <button
                                onClick={() => adjustQty(w, 'char', +1, maxQtyFor(w, 'char'))}
                                className="w-5 h-5 border border-rim-bright text-parchment hover:border-crimson hover:text-crimson font-mono text-xs flex items-center justify-center transition-colors"
                              >+</button>
                            </div>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </>
              )}

              {/* Clear button */}
              {selectedWeapons.length > 0 && onClearWeapons && (
                <div className="px-3 py-2 border-t border-rim-bright flex justify-end">
                  <button
                    onClick={onClearWeapons}
                    className="text-[9px] font-display uppercase tracking-widest text-parchment-dim hover:text-crimson transition-colors"
                  >
                    Limpiar selección
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Rapid Fire / Melta — un toggle por arma seleccionada, ya que el valor X
              depende del arma concreta y solo el usuario sabe si está a media distancia. */}
          {isAttacker && halfRangeWeapons.length > 0 && (
            <>
              <div className="px-3 py-2 text-xs font-display uppercase tracking-wide text-gold border-b border-t border-rim-bright bg-surface-2">
                Rapid Fire / Melta
                <span className="text-parchment-dim normal-case tracking-normal font-mono ml-2 text-[9px]">
                  ¿el objetivo está a media distancia?
                </span>
              </div>
              <div className="px-3 py-2 flex flex-col gap-1.5">
                {halfRangeWeapons.flatMap(w => {
                  const key = wKey(w, ownerOf(w))
                  const rows = []
                  if (w.rapidFireValue !== '') {
                    const active = rapidFireActiveKeys.includes(key)
                    rows.push(
                      <button
                        key={`rf-${key}`}
                        onClick={() => onRapidFireToggle?.(key)}
                        className={`w-full text-left px-2 py-1.5 border transition-colors ${
                          active
                            ? 'border-crimson bg-crimson/10 text-crimson-bright'
                            : 'border-rim-bright text-parchment hover:border-crimson-dim hover:text-parchment'
                        }`}
                      >
                        <span className="text-xs font-mono leading-snug">
                          <span className="mr-1.5">{active ? '▶' : '○'}</span>
                          Rapid Fire {w.rapidFireValue} — {w.name}
                        </span>
                      </button>
                    )
                  }
                  if (w.isMelta) {
                    const active = meltaActiveKeys.includes(key)
                    rows.push(
                      <button
                        key={`melta-${key}`}
                        onClick={() => onMeltaToggle?.(key)}
                        className={`w-full text-left px-2 py-1.5 border transition-colors ${
                          active
                            ? 'border-crimson bg-crimson/10 text-crimson-bright'
                            : 'border-rim-bright text-parchment hover:border-crimson-dim hover:text-parchment'
                        }`}
                      >
                        <span className="text-xs font-mono leading-snug">
                          <span className="mr-1.5">{active ? '▶' : '○'}</span>
                          Melta {w.meltaValue} — {w.name}
                        </span>
                      </button>
                    )
                  }
                  return rows
                })}
              </div>
            </>
          )}

          {activeModifierIds && onModifierToggle && (
            <ModifierPanel
              rules={visibleRules}
              factionId={selectedUnit.factionId}
              activeIds={activeModifierIds}
              onToggle={onModifierToggle}
            />
          )}

          <AbilityList
            abilities={selectedUnit.abilities}
            factionId={selectedUnit.factionId}
            detachmentAbilities={detachmentAbilities}
            relatedRules={visibleRules}
            activeModifierIds={activeModifierIds}
            onModifierToggle={onModifierToggle}
          />
          <StratList stratagems={applicableStratagems} />
        </>
      )}
    </div>
  )
}
