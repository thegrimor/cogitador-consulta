import { useId, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import type { ReactNode } from 'react'
import { calculateDamage, getBlastBonusAttacks, effectiveInvSv, effectiveSv, DEFAULT_MODS } from '../../utils/mathhammer'
import type { Weapon, ModelProfile, CombatType } from '@/types'
import type { CombatModifiers } from '../../types'
import { damageDistribution } from '../../utils/distribution'
import type { MortalPmf } from '../../utils/mortals'
import { volleyGroups, allocationRequest, meltaDamage, rapidFireAttacks, type VolleyShot } from '../../utils/matchup'
import { ResultSummary } from './ResultSummary'
import { AllocationPanel } from './AllocationPanel'
import type { AllocationProps } from './AllocationPanel'
import { useAllocation } from '../../hooks/useAllocation'
import { DiceSimulation, type SimulationSnapshot } from '../DiceSimulation'
import { rollVolley } from '../../utils/rollSimulation'

interface Props {
  weapons: Weapon[]
  weaponQuantities?: Record<string, number>
  defenderModel: ModelProfile | null
  defenderKeywords?: string[]
  attackerName: string
  defenderName: string
  mods: CombatModifiers
  /** Mods to use instead of `mods` for weapons that belong to the attached leader
   * (see `leaderWeapons`) — includes bearer-only enhancement/ability effects. */
  leaderMods?: CombatModifiers
  /** Weapon objects belonging to the currently attached leader/character, if any.
   * Used to tell its own weapons apart from the led unit's weapons so bearer-only
   * modifiers (e.g. "this model's melee attacks have +1 A") don't leak onto the unit. */
  leaderWeapons?: Weapon[]
  combatType: CombatType
  onCombatTypeChange: (t: CombatType) => void
  unitMin?: number
  unitMax?: number
  /** Keys (wKey format) of weapons whose Melta/Rapid Fire half-range bonus is active. */
  meltaActiveKeys?: string[]
  rapidFireActiveKeys?: string[]
  defenderMin?: number
  defenderMax?: number
  overwatchActive?: boolean
  onOverwatchToggle?: () => void
  /** Swaps attacker/defender selection so the reverse matchup can be checked. Omitted → no button shown. */
  onSwapSides?: () => void
  /** Models in the target, owned by the page (this component is mounted twice). */
  defenderModels: number
  onDefenderModelsChange: (n: number) => void
  /** The defender as the kinds of model damage is allocated to. */
  allocation?: AllocationProps
  /** Mortal wounds the active rules inflict, given what is being fired. */
  mortalsFor?: (shots: VolleyShot[]) => MortalPmf | null
}

function Row({ label, value, detail, highlight }: { label: string; value: string; detail?: string; highlight?: boolean }) {
  return (
    <div className="flex items-center justify-between py-2 border-b border-rim-bright last:border-0 gap-2">
      <span className={`text-xs font-display uppercase tracking-wide shrink-0 ${highlight ? 'text-crimson-bright' : 'text-gold'}`}>
        {label}
      </span>
      <div className="text-right">
        <span className={`text-sm font-mono font-bold ${highlight ? 'text-crimson-bright' : 'text-parchment'}`}>{value}</span>
        {detail && <span className="text-xs font-mono text-parchment-dim ml-2">{detail}</span>}
      </div>
    </div>
  )
}

function pct(n: number): string {
  return `${(n * 100).toFixed(0)}%`
}

function fmt(n: number): string {
  return n.toFixed(2)
}

/** Weapon identity key. `line`+`name` alone isn't unique across datasheets — a unit and its
 * attached character can each have a weapon with the same name at the same table row (e.g.
 * Vertus Praetors / Shield-captain On Dawneagle Jetbike both have an "Interceptor lance" at
 * line 3) — so whether the weapon is the leader's (per `leaderWeapons`) must be part of the
 * key, matching UnitPanel's wKey, or quantities/Melta/Rapid Fire toggles collide. */
function wKey(w: Weapon, leaderWeapons?: Weapon[]): string {
  const owner = leaderWeapons?.includes(w) ? 'char' : 'unit'
  return `${owner}:${w.line}:${w.name}`
}

/** [RAPID FIRE X] / [MELTA X]: X is per-weapon (1, 2, 3, D3...) so neither can be a
 * fixed modifier effect — each selected weapon gets its own half-range toggle, keyed
 * by wKey, and the bonus is read directly from that weapon's own value. */
function rapidFireDice(weapon: Weapon, activeKeys: string[] = [], leaderWeapons?: Weapon[]): string {
  return rapidFireAttacks({ weapon, rapidFire: activeKeys.includes(wKey(weapon, leaderWeapons)) })
}

function meltaBonusDamage(weapon: Weapon, activeKeys: string[] = [], leaderWeapons?: Weapon[]): number {
  return meltaDamage({ weapon, melta: activeKeys.includes(wKey(weapon, leaderWeapons)) })
}

/** A part of the screen that stays folded until asked for. */
function Fold({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <details className="border border-rim-bright bg-surface-2">
      <summary className="px-3 py-2.5 cursor-pointer text-xs font-display uppercase tracking-wide text-gold-bright">
        {title}
        {hint && <span className="normal-case tracking-normal font-mono text-parchment-dim ml-2 text-[10px]">{hint}</span>}
      </summary>
      <div className="flex flex-col gap-2 p-2 border-t border-rim-bright">{children}</div>
    </details>
  )
}

function CombatTypeSelector({
  combatType, onChange, locked,
}: {
  combatType: CombatType
  onChange: (t: CombatType) => void
  locked: boolean
}) {
  return (
    <div className="flex items-center justify-center gap-2">
      {(['ranged', 'melee'] as const).map(t => (
        <button
          key={t}
          onClick={() => !locked && onChange(t)}
          disabled={locked}
          className={`px-4 py-1 text-xs font-display uppercase tracking-wide border transition-colors ${
            combatType === t
              ? 'border-gold bg-gold/20 text-gold-bright'
              : 'border-rim-bright text-parchment-dim hover:border-parchment-dim hover:text-parchment'
          } ${locked ? 'opacity-60 cursor-default' : ''}`}
        >
          {t === 'ranged' ? 'Disparo' : 'CàC'}
        </button>
      ))}
      {locked && <span className="text-xs font-mono text-parchment-dim ml-1">⊙ auto</span>}
    </div>
  )
}

/** Overwatch and the attacker/defender swap sit together as the calculator's action buttons —
 * Overwatch only when it applies to the current combat type, swap whenever a handler is given. */
function ActionsRow({
  onSwapSides, canOverwatch, onOverwatchToggle, overwatchActive, showOverwatch, onSimulate, simulateDisabled,
}: {
  onSimulate?: () => void
  simulateDisabled?: boolean
  onSwapSides?: () => void
  canOverwatch: boolean
  onOverwatchToggle?: () => void
  overwatchActive: boolean
  showOverwatch: boolean
}) {
  const showOverwatchButton = canOverwatch && showOverwatch && onOverwatchToggle
  if (!onSwapSides && !showOverwatchButton) return null
  return (
    <div className="flex items-stretch justify-center gap-1 flex-wrap">
      {onSwapSides && (
        <button
          onClick={onSwapSides}
          title="Intercambiar atacante y defensor"
          aria-label="Intercambiar atacante y defensor"
          className="flex items-center gap-1 px-2 py-1.5 text-[11px] font-display uppercase whitespace-nowrap border border-rim-bright text-parchment-dim hover:border-gold-bright hover:text-gold-bright transition-colors"
        >
          <span className="text-[10px]">⇄</span>
          Intercambiar
        </button>
      )}
      {showOverwatchButton && (
        <button
          onClick={onOverwatchToggle}
          className={`flex items-center gap-1 px-2 py-1.5 text-[11px] font-display uppercase whitespace-nowrap border transition-colors ${
            overwatchActive
              ? 'border-crimson bg-crimson/20 text-crimson-bright'
              : 'border-rim-bright text-parchment-dim hover:border-crimson-dim hover:text-parchment'
          }`}
        >
          <span className="text-[10px]">⚡</span>
          Overwatch
          {overwatchActive && <span className="font-mono normal-case tracking-normal text-[9px] text-crimson-bright ml-1">6+</span>}
        </button>
      )}
      {onSimulate && (
        <button
          onClick={onSimulate}
          disabled={simulateDisabled}
          className="flex items-center gap-1 px-2 py-1.5 text-[11px] font-display uppercase whitespace-nowrap border border-crimson-bright text-crimson-bright hover:bg-crimson/20 transition-colors disabled:opacity-40"
        >
          <span aria-hidden className="text-sm leading-none">⚂</span>
          Simular
        </button>
      )}
    </div>
  )
}

function WeaponBreakdown({ weapon, defenderModel, mods, qty, blastTargetModels, defenderKeywords, meltaActiveKeys, rapidFireActiveKeys, leaderWeapons }: {
  weapon: Weapon
  defenderModel: ModelProfile
  mods: CombatModifiers
  qty: number
  blastTargetModels: number
  defenderKeywords?: string[]
  meltaActiveKeys?: string[]
  rapidFireActiveKeys?: string[]
  leaderWeapons?: Weapon[]
}) {
  const [open, setOpen] = useState(false)
  const effectiveMods = {
    ...mods,
    damageMod: mods.damageMod + meltaBonusDamage(weapon, meltaActiveKeys, leaderWeapons),
  }
  const calc = calculateDamage(weapon, defenderModel, effectiveMods, defenderKeywords ?? [], blastTargetModels,
    rapidFireDice(weapon, rapidFireActiveKeys, leaderWeapons))
  // Todas las cantidades del desglose se escalan ×qty: representan el grupo de armas
  // completo (todas las copias en la unidad), no una sola mini.
  const total = calc.expectedTotalDamage * qty

  return (
    <div className="border border-rim-bright bg-surface-2">
      <div className="flex items-center gap-2 px-3 py-2 hover:bg-surface-3 transition-colors">
        <button
          onClick={() => setOpen(o => !o)}
          className="flex-1 min-w-0 text-left"
        >
          <span className="text-xs font-mono text-parchment truncate block">{weapon.name}</span>
        </button>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-mono text-gold-bright w-5 text-center">×{qty}</span>
          <span className="text-sm font-mono font-bold text-crimson-bright w-12 text-right">{fmt(total)}</span>
          <button onClick={() => setOpen(o => !o)} className="text-parchment-dim text-xs w-4">
            {open ? '▲' : '▼'}
          </button>
        </div>
      </div>
      {open && (
        <div className="px-3 py-2 border-t border-rim-bright">
          {calc.blastBonusAttacks != null && (
            <Row label="↳ Blast bonus" value={`+${fmt(calc.blastBonusAttacks * qty)}A`} highlight />
          )}
          {calc.cleaveBonusAttacks != null && (
            <Row label="↳ Cleave bonus" value={`+${fmt(calc.cleaveBonusAttacks * qty)}A`} highlight />
          )}
          <Row label="Ataques" value={fmt(calc.avgAttacks * qty)} detail={qty > 1 ? `${fmt(calc.avgAttacks)} × ${qty}` : undefined} />
          <Row
            label="Impactos"
            value={fmt(calc.expectedHits * qty)}
            detail={`${fmt(calc.avgAttacks * qty)} × ${pct(calc.hitProbability)}`}
          />
          {calc.sustainedExtraHits > 0 && (
            <Row label="↳ Sustained" value={`+${fmt(calc.sustainedExtraHits * qty)}`} highlight />
          )}
          {calc.rerollExtraHits > 0 && (
            <Row label="↳ Reroll hit" value={`+${fmt(calc.rerollExtraHits * qty)}`} highlight />
          )}
          {calc.autoWoundsFromCrits > 0 && (
            <Row label="↳ Lethal Hits" value={`+${fmt(calc.autoWoundsFromCrits * qty)}`} highlight />
          )}
          {calc.antiCritWounds > 0 && (
            <Row label="↳ Crit herida" value={`${fmt(calc.antiCritWounds * qty)}`} highlight />
          )}
          {calc.rerollExtraWounds > 0 && (
            <Row label="↳ Reroll wound" value={`+${fmt(calc.rerollExtraWounds * qty)}`} highlight />
          )}
          <Row
            label="Heridas"
            value={fmt(calc.expectedWounds * qty)}
            detail={calc.autoWoundsFromCrits > 0
              ? `+${fmt(calc.autoWoundsFromCrits * qty)} auto`
              : `${fmt(calc.expectedHits * qty)} × ${pct(calc.woundProbability)}`}
          />
          {calc.devastatingWoundsSaved > 0 && (
            <Row label="↳ Devastating" value={fmt(calc.devastatingWoundsSaved * qty)} detail="sin salv." highlight />
          )}
          <Row
            label="Salv. fallidas"
            value={fmt(calc.expectedFailedSaves * qty)}
            detail={`${fmt(calc.expectedWounds * qty)} × ${pct(calc.saveFailProbability)}`}
          />
          <Row label="Daño/herida" value={fmt(calc.avgDamagePerWound)} detail={weapon.D} />
          <Row label="Daño bruto" value={fmt(total)} detail="sin descontar el sobrante" />
        </div>
      )}
    </div>
  )
}

export function DamageCalculator({
  weapons, weaponQuantities = {}, defenderModel, defenderKeywords = [], attackerName, defenderName, mods,
  leaderMods, leaderWeapons, combatType, onCombatTypeChange,
  unitMin, unitMax, defenderMin, defenderMax, meltaActiveKeys = [], rapidFireActiveKeys = [], overwatchActive = false, onOverwatchToggle,
  onSwapSides, defenderModels, onDefenderModelsChange, allocation, mortalsFor,
}: Props) {
  function modsFor(w: Weapon): CombatModifiers {
    return leaderMods && leaderWeapons?.includes(w) ? leaderMods : mods
  }

  function getQty(w: Weapon): number {
    return weaponQuantities[wKey(w, leaderWeapons)] ?? 1
  }

  const hasBlastWeapons = weapons.some(w => w.isBlast)
  const hasCleaveWeapons = weapons.some(w => w.cleaveValue > 0) || mods.cleaveBonus > 0 || (leaderMods?.cleaveBonus ?? 0) > 0

  function isActive(m: CombatModifiers): boolean {
    return (Object.keys(DEFAULT_MODS) as (keyof CombatModifiers)[]).some(k => m[k] !== DEFAULT_MODS[k])
  }
  const hasActiveMods = weapons.some(w => isActive(modsFor(w)))

  const weaponLocked = weapons.length > 0
  const invSv = defenderModel ? effectiveInvSv(
    defenderModel.invSvRangedOnly && combatType === 'melee' ? '' : defenderModel.invSv, mods.invulnerableSave,
  ) : ''

  const compText = unitMin === undefined ? '' :
    unitMin === unitMax
      ? `${unitMin} modelo${unitMin !== 1 ? 's' : ''}`
      : `${unitMin}–${unitMax} modelos`

  const canOverwatch = combatType === 'ranged'

  const shots: VolleyShot[] = weapons.map(w => ({
    weapon: w,
    count: getQty(w),
    fromCharacter: !!leaderWeapons?.includes(w),
    melta: meltaActiveKeys.includes(wKey(w, leaderWeapons)),
    rapidFire: rapidFireActiveKeys.includes(wKey(w, leaderWeapons)),
  }))
  const groups = volleyGroups(shots, mods, leaderMods ?? mods, overwatchActive)
  // The props are new objects on every render: recompute only when their content changes.
  const mixed = allocation && allocation.groups.length > 1 ? allocation : null
  const mortals = mortalsFor?.(shots) ?? null
  const inputKey = defenderModel ? JSON.stringify([groups, mortals, defenderModel, defenderModels, defenderKeywords,
    mixed && [mixed.groups, mixed.order, mixed.precision, overwatchActive, weapons.map(w => !!leaderWeapons?.includes(w))]]) : ''
  const single = useMemo(
    () => !mixed && defenderModel && groups.length > 0
      ? damageDistribution(groups, defenderModel, defenderModels, { defenderKeywords, mortals })
      : null,
    [inputKey], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const { result: allocated, stale } = useAllocation(mixed && defenderModel && groups.length > 0 ? inputKey : null,
    () => allocationRequest(shots, groups, {
      groups: mixed!.groups,
      defenderKeywords,
      overwatch: overwatchActive,
      precision: mixed!.precision,
      order: mixed!.order,
      mortals,
    }))
  const result = mixed ? allocated : single

  // The dice screen is a history entry, so the phone's back gesture closes it. This component is
  // mounted twice (mobile and desktop): only the one whose button was pressed shows it.
  const simulationId = useId()
  const location = useLocation()
  const navigate = useNavigate()
  const [simulation, setSimulation] = useState<SimulationSnapshot | null>(null)
  const simulating = (location.state as { simulation?: string } | null)?.simulation === simulationId
  const closeSimulation = () => navigate(-1)
  function simulate() {
    if (!defenderModel || !result) return
    const request = mixed && allocated
      ? {
          ...allocationRequest(shots, groups, {
            groups: mixed.groups, defenderKeywords, overwatch: overwatchActive, precision: mixed.precision, order: mixed.order, mortals,
          }),
          orders: allocated.orders,
          mortalOrder: allocated.mortalOrder,
        }
      : {
          weapons: groups.map(({ weapon, mods, qty, extraAttacks }) => ({ weapon, mods, qty, extraAttacks })),
          groups: [{
            id: 'all', label: defenderName, count: defenderModels, character: false, bodyguard: true,
            T: defenderModel.T, W: Number(defenderModel.W) || 1, Sv: defenderModel.Sv, invSv: defenderModel.invSv,
            invSvRangedOnly: defenderModel.invSvRangedOnly,
          }],
          mods: groups.map(g => [g.mods]),
          defenderKeywords,
          mortals,
          orders: groups.map(() => ['all']),
          mortalOrder: ['all'],
        }
    setSimulation({
      request, kills: result.kills, damage: result.damage, attackerName, defenderName,
      result: rollVolley(request), throwId: 0, seen: false,
    })
    navigate(location.pathname + location.search, { state: { simulation: simulationId } })
  }
  const computing = !!mixed && !allocated && weapons.length > 0 && !!defenderModel
  const allocationPanel = allocation && (
    <AllocationPanel
      allocation={allocation}
      result={allocated}
      hasPrecision={weapons.some(w => w.isPrecision)}
    />
  )

  // Shown in both the empty and the full-breakdown views below.
  const namesHeader = (
    <p className="text-xs font-mono text-parchment-dim flex items-center justify-center gap-2">
      <span className="text-crimson">{attackerName || '—'}</span>
      <span className="text-rim-bright">▶</span>
      <span className="text-gold">{defenderName || '—'}</span>
    </p>
  )

  if (weapons.length === 0 || !defenderModel || !result) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[300px] p-6 gap-4">
        {(attackerName || defenderName) && namesHeader}
        <div className="w-px h-12 bg-gradient-to-b from-transparent via-crimson-dim to-transparent" />
        <CombatTypeSelector combatType={combatType} onChange={onCombatTypeChange} locked={weaponLocked} />
        <ActionsRow
          onSwapSides={onSwapSides}
          canOverwatch={canOverwatch}
          onOverwatchToggle={onOverwatchToggle}
          overwatchActive={overwatchActive}
          showOverwatch={weapons.length > 0}
        />
        {allocationPanel}
        <p className="text-crimson-dim font-display text-xs uppercase tracking-[4px] text-center leading-loose">
          {computing ? '// calculando\nreparto…'
            : weapons.length === 0 ? '// selecciona arma\ndel atacante'
            : allocation?.lines.length && !allocation.groups.length ? '// sin modelos\nen el objetivo' : '// selecciona\ndefensor'}
        </p>
        <div className="w-px h-12 bg-gradient-to-b from-crimson-dim via-transparent to-transparent" />
      </div>
    )
  }

  const isSingle = weapons.length === 1
  const calc = isSingle ? calculateDamage(weapons[0], defenderModel, groups[0].mods, defenderKeywords, defenderModels, groups[0].extraAttacks) : null
  const singleQty = getQty(weapons[0])
  const groupResults = mixed && allocated ? allocated.groups : [{
    id: 'all', label: defenderName, count: result.models, character: false, leader: false,
    expectedKills: result.expectedKills, pWiped: result.pWipe,
  }]
  return (
    <div className="p-4 flex flex-col gap-4">
      {/* Combat type selector */}
      <CombatTypeSelector combatType={combatType} onChange={onCombatTypeChange} locked={weaponLocked} />

      {/* Overwatch toggle + attacker/defender swap */}
      <ActionsRow
        onSwapSides={onSwapSides}
        canOverwatch={canOverwatch}
        onOverwatchToggle={onOverwatchToggle}
        overwatchActive={overwatchActive}
        showOverwatch
        onSimulate={simulate}
        simulateDisabled={stale}
      />
      {simulating && simulation && (
        <DiceSimulation
          key={simulation.throwId}
          snapshot={simulation}
          onClose={closeSimulation}
          // Coming back with "forward" after seeing the end shows it resolved, not animating again.
          onSeen={() => setSimulation(s => s && !s.seen ? { ...s, seen: true } : s)}
          onAgain={() => setSimulation(s => s && { ...s, result: rollVolley(s.request), throwId: s.throwId + 1, seen: false })}
        />
      )}

      {/* Header */}
      <div className="text-center border-b border-rim-bright pb-3">
        {namesHeader}
        <p className="text-sm font-display uppercase tracking-wide text-parchment mt-1">
          {isSingle ? `${singleQty} × ${weapons[0].name}` : `${weapons.length} armas`}
        </p>
      </div>

      <div className={stale ? 'opacity-40' : ''}>
        <ResultSummary result={result} groups={groupResults} footnote={hasActiveMods ? 'con modificadores' : undefined} />
      </div>

      <Fold title="Ajustar modelos y reparto" hint={`${result.models} miniatura${result.models !== 1 ? 's' : ''}`}>
      {compText && <p className="text-[10px] font-mono text-parchment-dim">Atacante: {compText}</p>}

      {allocationPanel}

      {/* Defender models counter */}
      {(!allocation || allocation.lines.length === 0) && <div className="flex items-center justify-between bg-surface-3 border border-gold/40 px-3 py-2 rounded-sm">
        <div>
          <span className="text-xs font-display uppercase tracking-wide text-gold">Modelos en objetivo</span>
          {defenderMin !== undefined && (
            <span className="block text-[9px] font-mono text-parchment-dim mt-0.5">
              Composición: {defenderMin === defenderMax ? `${defenderMin} modelo${defenderMin !== 1 ? 's' : ''}` : `${defenderMin}–${defenderMax} modelos`}
            </span>
          )}
          {hasBlastWeapons && (
            <span className="block text-[9px] font-mono text-crimson-bright mt-0.5">
              Blast: +{getBlastBonusAttacks(defenderModels)}A extra (+1A cada 5 modelos)
            </span>
          )}
          {hasCleaveWeapons && (
            <span className="block text-[9px] font-mono text-crimson-bright mt-0.5">
              Cleave: +{getBlastBonusAttacks(defenderModels)}A extra por nivel de Cleave (+1A cada 5 modelos)
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => onDefenderModelsChange(Math.max(1, defenderMax !== undefined ? Math.min(defenderMax, defenderModels - 1) : defenderModels - 1))}
            className="w-8 h-8 border border-gold/40 text-parchment hover:border-gold hover:text-gold font-mono text-lg flex items-center justify-center transition-colors"
          >−</button>
          <span className="text-xl font-mono font-bold text-parchment w-8 text-center">{defenderModels}</span>
          <button
            onClick={() => onDefenderModelsChange(defenderMax !== undefined ? Math.min(defenderMax, defenderModels + 1) : defenderModels + 1)}
            className="w-8 h-8 border border-gold/40 text-parchment hover:border-gold hover:text-gold font-mono text-lg flex items-center justify-center transition-colors"
          >+</button>
        </div>
      </div>}

      </Fold>

      <Fold title="Desglose por arma">
      {!isSingle && (
        <p className="text-[9px] font-mono text-parchment-dim">
          Las armas se resuelven en el orden de esta lista; el daño que sobra de cada ataque se pierde.
          {mixed ? ' El desglose por arma se calcula contra un solo grupo (el elegido en el panel del defensor).' : ' Se usa un único perfil de defensor.'}
        </p>
      )}

      {/* Desglose por grupo de armas — cada arma es su propio grupo colapsable; el daño
          total del grupo (todas sus copias en la unidad) se ve sin necesidad de abrirlo. */}
      <div className="flex flex-col gap-2">
        {weapons.map((w, i) => (
          <WeaponBreakdown
            key={`${w.name}-${i}`}
            weapon={w}
            defenderModel={defenderModel}
            mods={modsFor(w)}
            qty={getQty(w)}
            blastTargetModels={defenderModels}
            defenderKeywords={defenderKeywords}
            meltaActiveKeys={meltaActiveKeys}
            rapidFireActiveKeys={rapidFireActiveKeys}
            leaderWeapons={leaderWeapons}
          />
        ))}
      </div>

      {/* Overwatch notice */}
      {overwatchActive && (
        <div className="border border-crimson/60 bg-crimson/10 px-3 py-2 text-[10px] font-mono text-crimson-bright leading-relaxed">
          <span className="font-display uppercase tracking-wide">Overwatch activo</span>
          {' '}— impactos a 6+ (tirada sin modificar).
          Las reglas que mejoran Overwatch (ej. Adeptus Astartes 5+) se aplican con el modificador de impacto correspondiente.
          Armas Torrent siguen impactando automáticamente.
        </div>
      )}

      {/* Context */}
      <div className="text-xs font-mono text-parchment-dim border border-rim-bright p-3 space-y-1 leading-relaxed">
        {calc && (() => {
          const displayMods = modsFor(weapons[0])
          return (
          <p>
            <span className="text-gold">Atacante</span>
            {' '}— F:{weapons[0].S}
            {displayMods.strengthMod !== 0
              ? ` (ef.${weapons[0].S + displayMods.strengthMod})`
              : ''}
            {' '}AP:{weapons[0].AP}
            {(displayMods.apMod !== 0 || displayMods.saveMod !== 0)
              ? ` (PA ef.${calc.effectiveAP})`
              : ''}
            {displayMods.woundModIfStronger !== 0 && ` [${displayMods.woundModIfStronger} herir si F>R]`}
            {displayMods.woundModIfNotStronger !== 0 && ` [+${displayMods.woundModIfNotStronger} herir si F≤R]`}
            {displayMods.woundModIfWeaker !== 0 && ` [+${displayMods.woundModIfWeaker} herir si F<R]`}
            {displayMods.toughnessMod !== 0 && ` [${displayMods.toughnessMod} R]`}
            {displayMods.woundMod !== 0 && ` [${displayMods.woundMod > 0 ? '+' : ''}${displayMods.woundMod} herir]`}
            {weapons[0].isTwinLinked && ' [Twin-Linked]'}
            {weapons[0].isTorrent && ' [Torrent]'}
            {(weapons[0].isDevastatingWounds || displayMods.devastatingWoundsBonus) && ' [Devastating Wounds]'}
            {(weapons[0].isLethalHits || displayMods.lethalHitsBonus) && ' [Lethal Hits]'}
            {Math.max(weapons[0].sustainedHitsValue, displayMods.sustainedHitsBonus) > 0
              && ` [Sustained ${weapons[0].sustainedHitsDice && displayMods.sustainedHitsBonus < 2
                ? weapons[0].sustainedHitsDice
                : Math.max(weapons[0].sustainedHitsValue, displayMods.sustainedHitsBonus)}]`}
            {Math.max(weapons[0].cleaveValue, displayMods.cleaveBonus) > 0
              && ` [Cleave ${Math.max(weapons[0].cleaveValue, displayMods.cleaveBonus)}]`}
            {weapons[0].isHeavy && ' [Heavy]'}
            {meltaBonusDamage(weapons[0], meltaActiveKeys, leaderWeapons) > 0 && ` [Melta ½ dist. +${weapons[0].meltaValue}D]`}
            {rapidFireDice(weapons[0], rapidFireActiveKeys, leaderWeapons) !== '' && ` [Rapid Fire ½ dist. +${weapons[0].rapidFireValue}A]`}
            {displayMods.attacksMod !== 0 && ` [${displayMods.attacksMod > 0 ? '+' : ''}${displayMods.attacksMod}A]`}
            {(displayMods.rerollOneDamage || displayMods.rerollDamageOf1 || displayMods.rerollAllDamage) && ' [RR Daño]'}
            {overwatchActive && ' [Overwatch 6+]'}
          </p>
          )
        })()}
        <p>
          <span className="text-gold">Defensor</span> — T:{defenderModel.T}
          {' '}Sv:{effectiveSv(defenderModel.Sv, mods.setSave)}
          {invSv && ` Inv:${invSv}`}
          {combatType === 'ranged' && mods.benefitOfCover && ' [Cobertura]'}
          {mods.stealth && ' [Stealth]'}
          {mods.feelNoPainThreshold !== null && ` FNP:${mods.feelNoPainThreshold}+`}
          {mods.feelNoPainMortalThreshold !== null && ` FNP mortales:${mods.feelNoPainMortalThreshold}+`}
          {mods.feelNoPainPsychicThreshold !== null && ` FNP psíquico:${mods.feelNoPainPsychicThreshold}+`}
          {mods.feelNoPainDamage1Threshold !== null && ` FNP daño 1:${mods.feelNoPainDamage1Threshold}+`}
          {mods.saveModDamage1 !== 0 && ` Sv +${mods.saveModDamage1} contra daño 1`}
          {mods.halveDamage && ' [Daño a la mitad]'}
          {mods.setDamage !== null && ` [Daño pasa a ${mods.setDamage}]`}
          {mods.zeroOneDamage && ' [Un ataque a daño 0]'}
        </p>
        {invSv && (
          <p className="text-parchment-dim/60">* Se aplica la mejor salvación disponible.</p>
        )}
        {mods.zeroOneDamage && (
          <p className="text-parchment-dim/60">* El daño 0 se descuenta en la distribución, no en la tabla por arma.</p>
        )}
      </div>
      </Fold>
    </div>
  )
}
