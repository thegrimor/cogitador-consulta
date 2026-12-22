import type { Datasheet, RosterEntry, Weapon, WeaponOptionRule, WargearCost } from '@/types'
import { isChoiceLimitFootnote, resolveRoleCounts, ruleEligibleCount, stripHtml } from '@/core/utils/weaponOptions'
import {
  getRuleSelection,
  replaceWeaponRemaining,
  ruleChoiceLimit,
  ruleChoiceMax,
  ruleSelectionCap,
  ruleSelectionTotal,
  wargearRuleCoverage,
  squadBossRole,
  resolveSquadWeaponSplit,
  resolveWeaponQuantities,
  weaponBaseName,
  weaponKeyResolver,
} from '@/core/utils/roster'
import { resolveCarriedLoadout } from '@/core/utils/rosterView'
import { WeaponProfileStats } from '@/shared/components/WeaponSelector/WeaponProfile'

interface Props {
  datasheet: Datasheet
  entry: RosterEntry
  wargearCosts: WargearCost[]
  onChangeSelection: (ruleId: string, selection: number[]) => void
  onChangeWargearSelections: (selections: Record<string, number>) => void
}

function stepperButtonClass(disabled: boolean): string {
  return `w-5 h-5 flex items-center justify-center border text-[11px] font-mono leading-none transition-colors ${
    disabled
      ? 'border-rim-bright/40 text-parchment-dim/30 cursor-not-allowed'
      : 'border-rim-bright text-parchment-dim hover:border-crimson hover:text-parchment'
  }`
}

/** Points a pick of `choice` adds: the paid-wargear items (`wargearCosts`) whose weapon it grants. */
function choicePrice(choice: string[], wargearCosts: WargearCost[]): number {
  const probe = (name: string): boolean => choice.some(w => w.toLowerCase().replace(/s$/, '') === name)
  return wargearCosts.reduce((sum, wc) => {
    const core = wc.name.replace(/^per\s+/i, '').replace(/\s*\([^)]*\)\s*$/, '').toLowerCase().replace(/s$/, '')
    return probe(core) ? sum + wc.points : sum
  }, 0)
}

const MODE_SUFFIX = /\s+[-–—]\s+(\S.*)$/

type KeyOf = (name: string) => string

/** Every profile row of the weapon `name` (a weapon with several firing modes has one row per mode). */
function profilesOf(datasheet: Datasheet, keyOf: KeyOf, name: string): Weapon[] {
  const key = keyOf(name)
  return datasheet.weapons.filter(w => weaponBaseName(w.name) === key)
}

/** Display name: the profile's own (without a " – mode" suffix), or the option text when no profile matches. */
function weaponTitle(profiles: Weapon[], fallback: string): string {
  return profiles.length > 0 ? profiles[0].name.replace(MODE_SUFFIX, '').trim() : fallback
}

/** Stat boxes of one weapon (all its firing modes). A name with no profile shows nothing. */
function WeaponProfiles({ profiles, dim }: { profiles: Weapon[]; dim?: boolean }) {
  return (
    <div className="space-y-1.5">
      {profiles.map(w => {
        const mode = w.name.match(MODE_SUFFIX)?.[1]
        return (
          <div key={`${w.line}:${w.name}:${w.range}`} className="space-y-1">
            {profiles.length > 1 && mode && (
              <p className="text-[9px] font-mono uppercase tracking-widest text-parchment-dim">Modo: {mode}</p>
            )}
            <WeaponProfileStats weapon={w} dim={dim} />
          </div>
        )
      })}
    </div>
  )
}

/** The weapons of one option (a choice can bundle several) with their stats. */
function BundleBody({
  datasheet,
  keyOf,
  names,
  dim,
}: {
  datasheet: Datasheet
  keyOf: KeyOf
  names: string[]
  dim?: boolean
}) {
  const bundle = names.length > 1
  return (
    <div className="space-y-1.5 mt-1">
      {names.map((n, i) => {
        const profiles = profilesOf(datasheet, keyOf, n)
        return (
          <div key={`${n}:${i}`} className="space-y-1">
            {bundle && (
              <p className="text-[10px] font-mono uppercase tracking-widest text-parchment-dim">{weaponTitle(profiles, n)}</p>
            )}
            <WeaponProfiles profiles={profiles} dim={dim} />
          </div>
        )
      })}
    </div>
  )
}

function bundleLabel(datasheet: Datasheet, keyOf: KeyOf, names: string[], either = false): string {
  return names.map(n => weaponTitle(profilesOf(datasheet, keyOf, n), n)).join(either ? ' o ' : ' + ')
}

/** One selectable option of a single-pick group (radio semantics, whole card is the target). */
function RadioOption({
  selected,
  disabled,
  onSelect,
  label,
  qty,
  tag,
  price,
  children,
}: {
  selected: boolean
  disabled: boolean
  onSelect: () => void
  label: string
  qty?: number
  tag?: string
  price?: number
  children?: React.ReactNode
}) {
  return (
    // A div, not a button: the stat boxes inside are block content, which a button may not hold.
    <div
      role="radio"
      aria-checked={selected}
      aria-disabled={disabled}
      tabIndex={disabled ? -1 : 0}
      onClick={() => { if (!disabled) onSelect() }}
      onKeyDown={e => {
        if (disabled || (e.key !== ' ' && e.key !== 'Enter')) return
        e.preventDefault()
        onSelect()
      }}
      className={`px-2 py-1.5 border-l-2 transition-colors ${
        selected
          ? 'border-gold-bright bg-gold/10'
          : disabled
            ? 'border-transparent opacity-40 cursor-not-allowed'
            : 'border-transparent opacity-70 hover:opacity-100 cursor-pointer'
      }`}
    >
      <div className="flex items-center gap-2 mb-1">
        <span className={`w-3 h-3 shrink-0 rounded-full border flex items-center justify-center ${selected ? 'border-gold-bright' : 'border-rim-bright'}`}>
          {selected && <span className="w-1.5 h-1.5 rounded-full bg-gold-bright" />}
        </span>
        <span className="text-[11px] font-mono text-parchment min-w-0">{label}</span>
        {qty !== undefined && qty > 1 && <span className="text-[10px] font-mono font-bold text-crimson-bright">×{qty}</span>}
        {tag && (
          <span className="text-[8px] font-mono uppercase tracking-widest text-parchment-dim border border-rim-bright px-1 leading-tight">
            {tag}
          </span>
        )}
        {price !== undefined && price > 0 && (
          <span className="ml-auto text-[10px] font-mono text-gold-bright shrink-0">+{price}pts</span>
        )}
      </div>
      {children}
    </div>
  )
}

/** One weapon-option rule drawn as a group: the weapon it swaps out and every alternative, each with
 * its stats. A rule that gives each eligible model exactly one pick (`exclusive`, one eligible model)
 * is a single-pick group; anything else (several models, "any number of", stacking) keeps steppers.
 * Either way the pick is written through `onChange` as the same per-choice quantity vector the
 * steppers always produced — the base weapon is the all-zero vector. */
function RuleGroup({
  rule,
  allRules,
  roleCounts,
  modelCount,
  entry,
  wargearCosts,
  datasheet,
  keyOf,
  defaultQuantities,
  baseCount,
  onChange,
}: {
  rule: WeaponOptionRule
  allRules: WeaponOptionRule[]
  roleCounts: Record<string, number>
  modelCount: number
  entry: RosterEntry
  wargearCosts: WargearCost[]
  datasheet: Datasheet
  keyOf: KeyOf
  /** Loadout before any pick, for the group this rule belongs to (to print "×2" on a double base weapon). */
  defaultQuantities: Map<string, number>
  /** Base weapons still unswapped in the group this rule belongs to (boss / normal models). */
  baseCount?: number
  onChange: (selection: number[]) => void
}) {
  const eligible = ruleEligibleCount(rule, roleCounts, modelCount)
  const cap = ruleSelectionCap(rule, allRules, entry, roleCounts, modelCount)
  const selection = getRuleSelection(entry, rule)
  const total = ruleSelectionTotal(selection)
  const choiceLimit = ruleChoiceLimit(rule, modelCount)

  if (eligible === 0) return null

  const head = rule.label
    ? rule.label
    : rule.kind === 'replace'
      ? `Sustituye \u00b7 ${rule.fromWeapons.join(' / ')}`
      : 'Equipar'
  const singlePick = rule.exclusive && eligible === 1
  const changed = total > 0

  const baseRemaining = baseCount ?? replaceWeaponRemaining(rule, allRules, entry, modelCount)
  const baseQty = rule.fromAnyOf
    ? rule.fromWeapons.reduce((sum, w) => sum + (defaultQuantities.get(keyOf(w)) ?? 0), 0) || undefined
    : rule.fromWeapons.length === 1
      ? defaultQuantities.get(keyOf(rule.fromWeapons[0]))
      : undefined

  let body: React.ReactNode
  let right: string

  if (singlePick) {
    const picked = selection.findIndex(q => q > 0)
    const blocked = cap < 1
    right = blocked ? 'sin arma que sustituir' : 'elige 1'
    const pick = (i: number) => onChange(rule.choices.map((_, j) => (j === i ? 1 : 0)))
    body = (
      <div role="radiogroup" aria-label={head} className="divide-y divide-rim-bright/40">
        {rule.kind === 'replace' ? (
          <RadioOption
            selected={picked === -1}
            disabled={false}
            onSelect={() => pick(-1)}
            label={bundleLabel(datasheet, keyOf, rule.fromWeapons, rule.fromAnyOf)}
            qty={baseQty}
            tag="base"
          >
            <BundleBody datasheet={datasheet} keyOf={keyOf} names={rule.fromWeapons} />
          </RadioOption>
        ) : (
          <RadioOption selected={picked === -1} disabled={false} onSelect={() => pick(-1)} label="Sin añadir" />
        )}
        {rule.choices.map((choice, i) => {
          const price = choicePrice(choice, wargearCosts)
          const qty = choice.length === 1 ? rule.choiceQty?.[i]?.[0] : undefined
          return (
            <RadioOption
              key={i}
              selected={picked === i}
              disabled={blocked && picked !== i}
              onSelect={() => pick(i)}
              label={bundleLabel(datasheet, keyOf, choice)}
              qty={qty}
              price={price}
            >
              <BundleBody datasheet={datasheet} keyOf={keyOf} names={choice} />
            </RadioOption>
          )
        })}
      </div>
    )
  } else {
    const left = Math.max(0, cap - total)
    right = `${left} disponible${left === 1 ? '' : 's'}`
    const setQty = (i: number, qty: number) => {
      const next = [...selection]
      next[i] = qty
      onChange(next)
    }
    body = (
      <div className="divide-y divide-rim-bright/40">
        {rule.kind === 'replace' && (
          <div className="px-2 py-1.5">
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-[11px] font-mono text-parchment-dim min-w-0">
                {bundleLabel(datasheet, keyOf, rule.fromWeapons, rule.fromAnyOf)} (equipo base)
              </span>
              <span className="text-[11px] font-mono text-parchment-dim shrink-0">x{baseRemaining}</span>
            </div>
            <BundleBody datasheet={datasheet} keyOf={keyOf} names={rule.fromWeapons} dim />
          </div>
        )}
        {rule.choices.map((choice, i) => {
          const max = ruleChoiceMax(rule, i, selection, cap, modelCount)
          const qty = selection[i]
          const price = choicePrice(choice, wargearCosts)
          return (
            <div key={i} className={`px-2 py-1.5 border-l-2 ${qty > 0 ? 'border-gold-bright bg-gold/10' : 'border-transparent'}`}>
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-[11px] font-mono text-parchment min-w-0">
                  {bundleLabel(datasheet, keyOf, choice)}
                  {price > 0 && <span className="text-gold-bright"> (+{price}pts)</span>}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={qty === 0}
                    onClick={() => setQty(i, qty - 1)}
                    className={stepperButtonClass(qty === 0)}
                  >
                    −
                  </button>
                  <span className="w-4 text-center text-[11px] font-mono text-parchment">{qty}</span>
                  <button
                    type="button"
                    disabled={qty >= max}
                    onClick={() => setQty(i, qty + 1)}
                    className={stepperButtonClass(qty >= max)}
                  >
                    +
                  </button>
                </div>
              </div>
              <BundleBody datasheet={datasheet} keyOf={keyOf} names={choice} />
            </div>
          )
        })}
        {cap > 1 && (
          <p className="text-[9px] font-mono text-parchment-dim/60 px-2 py-1">
            {total} / {cap} usados
            {Number.isFinite(choiceLimit) && ` \u00b7 m\u00e1x. ${choiceLimit} de la misma arma`}
          </p>
        )}
      </div>
    )
  }

  return (
    <div className={`border ${changed ? 'border-gold' : 'border-rim-bright'}`}>
      <div className="flex items-baseline justify-between gap-2 px-2 py-1 bg-surface-3 border-b border-rim-bright">
        <p className="text-[10px] font-mono uppercase tracking-widest text-parchment-dim min-w-0">{head}</p>
        <p className="text-[10px] font-mono uppercase tracking-widest text-gold-bright shrink-0">{right}</p>
      </div>
      {body}
    </div>
  )
}

/** Weapon keys of the datasheet in profile order, one per weapon (firing modes share a key). */
function weaponKeys(datasheet: Datasheet): string[] {
  const seen = new Set<string>()
  for (const w of datasheet.weapons) seen.add(weaponBaseName(w.name))
  return [...seen]
}

/** Weapons a group carries that no rule of that group touches: nothing can change them. */
function FixedWeapons({
  datasheet,
  quantities,
  touched,
}: {
  datasheet: Datasheet
  quantities: Map<string, number>
  touched: Set<string>
}) {
  const keys = weaponKeys(datasheet).filter(k => (quantities.get(k) ?? 0) > 0 && !touched.has(k))
  if (keys.length === 0) return null
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-[10px] font-mono uppercase tracking-widest text-parchment-dim flex justify-between">
        <span>Armas fijas</span>
        <span className="text-parchment-dim/60">no se pueden cambiar</span>
      </p>
      {keys.map(k => {
        const profiles = datasheet.weapons.filter(w => weaponBaseName(w.name) === k)
        const qty = quantities.get(k) ?? 0
        return (
          <div key={k} className="border border-dashed border-rim-bright px-2 py-1.5 opacity-80">
            <p className="text-[11px] font-mono text-parchment mb-1 flex items-center gap-2">
              <span aria-hidden="true" className="text-[10px]">🔒</span>
              {weaponTitle(profiles, k)}
              {qty > 1 && <span className="text-[10px] font-bold text-crimson-bright">×{qty}</span>}
            </p>
            <WeaponProfiles profiles={profiles} />
          </div>
        )
      })}
    </div>
  )
}

/** Profiles that neither a rule nor the loadout mentions (a data gap): listed dimmed so no weapon of the
 * datasheet ever disappears from the screen. */
function OtherWeapons({ datasheet, keys }: { datasheet: Datasheet; keys: string[] }) {
  if (keys.length === 0) return null
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-[10px] font-mono uppercase tracking-widest text-parchment-dim">Otras armas del perfil</p>
      {keys.map(k => {
        const profiles = datasheet.weapons.filter(w => weaponBaseName(w.name) === k)
        return (
          <div key={k} className="border border-rim-bright/60 px-2 py-1.5 opacity-60">
            <p className="text-[11px] font-mono text-parchment-dim mb-1">{weaponTitle(profiles, k)}</p>
            <WeaponProfiles profiles={profiles} dim />
          </div>
        )
      })}
    </div>
  )
}

/** A named upgrade priced via `wargearCosts` (e.g. a squad model equipped as a named character
 * — Chapter Ancient, Vexilla bearer, ...) rendered with the same bordered-box/stepper look as a
 * parsed weapon-swap rule, so it reads as one consistent "Opciones de Equipo" list rather than a
 * separately-styled surcharge panel. */
function WargearCostBox({
  wc,
  modelCount,
  current,
  onChange,
}: {
  wc: WargearCost
  modelCount: number
  current: number
  onChange: (qty: number) => void
}) {
  const effectiveMax = wc.max !== undefined ? Math.min(wc.max, modelCount) : modelCount
  const label = wc.name.replace(/^per /i, '')
  const priceSuffix = wc.points > 0 ? ` (+${wc.points}pts${effectiveMax > 1 ? '/modelo' : ''})` : ''

  if (effectiveMax === 0) return null

  return (
    <div className="border border-rim-bright px-2 py-1.5">
      <p className="text-[10px] font-mono uppercase tracking-widest text-parchment-dim mb-1">
        {label}
        {priceSuffix}
      </p>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-mono text-parchment truncate">
          {current > 0 ? 'Equipado' : 'Sin equipar'}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={current === 0}
            onClick={() => onChange(Math.max(0, current - 1))}
            className={stepperButtonClass(current === 0)}
          >
            −
          </button>
          <span className="w-4 text-center text-[11px] font-mono text-parchment">{current}</span>
          <button
            type="button"
            disabled={current >= effectiveMax}
            onClick={() => onChange(Math.min(effectiveMax, current + 1))}
            className={stepperButtonClass(current >= effectiveMax)}
          >
            +
          </button>
        </div>
      </div>
    </div>
  )
}

export function WeaponOptionsEditor({ datasheet, entry, wargearCosts, onChangeSelection, onChangeWargearSelections }: Props) {
  const roleCounts = resolveRoleCounts(datasheet.unitSlots, entry.modelCount)
  const parsedRules = datasheet.weaponOptionRules.filter(r => r.scope !== 'unparsed' && r.choices.length > 0)
  // A wargearCosts item's core name (its text before any trailing "(...)" annotation) is
  // expected to appear in the plain-English option sentence that documents it (e.g. wargearCost
  // "chapter ancient (banner of macragge)" ↔ option text "...equipped as a Chapter Ancient,
  // carrying..."), so that sentence is dropped from the inert "revisar manualmente" fallback
  // once it has a real interactive control instead.
  const wargearCoreNames = wargearCosts.map(w => w.name.replace(/\s*\([^)]*\)\s*$/, '').toLowerCase())
  const unparsedRules = datasheet.weaponOptionRules.filter(
    r => r.scope === 'unparsed' && !isChoiceLimitFootnote(r.raw) && !wargearCoreNames.some(name => stripHtml(r.raw).toLowerCase().includes(name)),
  )
  const wargearSelections = entry.wargearSelections ?? {}
  // A paid weapon that a swap/add rule grants is priced by that rule's pick (see
  // `wargearRuleCoverage`), so it gets no control of its own — only the rest do.
  const standaloneWargear = wargearCosts.filter(wc => !wargearRuleCoverage(wc, datasheet, entry).covered)

  if (parsedRules.length === 0 && unparsedRules.length === 0 && standaloneWargear.length === 0) return null

  // A unit with a boss model ("jefe") lists its options per group: the boss's own, the other
  // models', and what applies to the squad as a whole (rules naming no role, standalone wargear).
  const bossRole = squadBossRole(datasheet.unitSlots)
  const normalRoles = datasheet.unitSlots.map(sl => sl.role).filter(r => r !== bossRole)

  // What the group the rule belongs to still carries of the weapon it swaps out (so a boss's
  // "base" reads x1, not the whole squad's count).
  const split = bossRole ? resolveSquadWeaponSplit(datasheet, entry) : null
  const keyOf = weaponKeyResolver(datasheet)
  const groupBaseCount = (rule: WeaponOptionRule): number | undefined => {
    if (!split || rule.kind !== 'replace' || rule.roleName === undefined || rule.fromWeapons.length === 0) return undefined
    const group = rule.roleName === bossRole ? split.boss : split.normal
    const carried = rule.fromWeapons.map(w => group.get(keyOf(w)) ?? 0)
    return rule.fromAnyOf ? carried.reduce((a, b) => a + b, 0) : Math.min(...carried)
  }

  // The loadout before any pick, per group: lets a base weapon carried twice print "×2" (the
  // "x{n}" of a stepper group counts models still unswapped, not weapons).
  const noPicks: RosterEntry = { ...entry, weaponOptionSelections: {} }
  const defaultSplit = bossRole ? resolveSquadWeaponSplit(datasheet, noPicks) : null
  const defaultQuantities = resolveWeaponQuantities(datasheet, noPicks)
  const defaultsFor = (rule: WeaponOptionRule): Map<string, number> =>
    defaultSplit ? (rule.roleName === bossRole ? defaultSplit.boss : defaultSplit.normal) : defaultQuantities

  // What the unit carries right now, and which weapons some visible rule can change. A rule with no
  // eligible model is not drawn, so it must not hide the weapons it names.
  const loadout = resolveCarriedLoadout(datasheet, entry, wargearCosts)
  const activeRules = parsedRules.filter(r => ruleEligibleCount(r, roleCounts, entry.modelCount) > 0)
  const touchedBy = (rules: WeaponOptionRule[]): Set<string> =>
    new Set(rules.flatMap(r => [...r.fromWeapons, ...r.choices.flat()].map(keyOf)))
  const rulesOfAll = parsedRules.filter(r => r.roleName === undefined)
  const unlistedKeys = weaponKeys(datasheet).filter(k => {
    if ((loadout.quantities.get(k) ?? 0) > 0) return false
    return !touchedBy(activeRules).has(k)
  })

  const renderWargear = (wc: WargearCost) => (
    <WargearCostBox
      key={wc.name}
      wc={wc}
      modelCount={entry.modelCount}
      current={wargearSelections[wc.name] ?? 0}
      onChange={qty => onChangeWargearSelections({ ...wargearSelections, [wc.name]: qty })}
    />
  )
  const renderRule = (rule: WeaponOptionRule) => (
    <RuleGroup
      key={rule.id}
      rule={rule}
      allRules={datasheet.weaponOptionRules}
      roleCounts={roleCounts}
      modelCount={entry.modelCount}
      entry={entry}
      wargearCosts={wargearCosts}
      datasheet={datasheet}
      keyOf={keyOf}
      defaultQuantities={defaultsFor(rule)}
      baseCount={groupBaseCount(rule)}
      onChange={selection => onChangeSelection(rule.id, selection)}
    />
  )

  // Fixed weapons of one group: carried by it, named by none of its rules (nor by a squad-wide rule).
  const sectionActive = (rules: WeaponOptionRule[]) => rules.filter(r => activeRules.includes(r))
  const bossRules = bossRole ? parsedRules.filter(r => r.roleName === bossRole) : []
  const normalRules = bossRole ? parsedRules.filter(r => r.roleName !== undefined && r.roleName !== bossRole) : []
  const hasFixed = (quantities: Map<string, number>, touched: Set<string>) =>
    weaponKeys(datasheet).some(k => (quantities.get(k) ?? 0) > 0 && !touched.has(k))
  const bossTouched = touchedBy(sectionActive([...bossRules, ...rulesOfAll]))
  const normalTouched = touchedBy(sectionActive([...normalRules, ...rulesOfAll]))
  const allTouched = touchedBy(activeRules)

  const sections = bossRole && loadout.split
    ? [
        {
          title: `Jefe · ${bossRole}`,
          wargear: [] as WargearCost[],
          rules: bossRules,
          fixed: { quantities: loadout.split.boss, touched: bossTouched },
        },
        {
          title: `Normales · ${normalRoles.join(' / ')}${loadout.split.normalCount > 0 ? ` ×${loadout.split.normalCount}` : ''}`,
          wargear: [] as WargearCost[],
          rules: normalRules,
          fixed: { quantities: loadout.split.normal, touched: normalTouched },
        },
        { title: 'Todo el escuadr\u00f3n', wargear: standaloneWargear, rules: rulesOfAll, fixed: null },
      ].filter(
        sec => sec.wargear.length > 0 || sec.rules.length > 0 || (sec.fixed && hasFixed(sec.fixed.quantities, sec.fixed.touched)),
      )
    : []

  return (
    <div className="space-y-2">
      {(parsedRules.length > 0 || standaloneWargear.length > 0) && (
        <div>
          <p className="text-[10px] font-mono uppercase tracking-widest text-parchment-dim mb-1">
            Opciones de Equipo
          </p>
          {bossRole && loadout.split ? (
            <div className="flex flex-col gap-3">
              {sections.map(sec => (
                <div key={sec.title} className="flex flex-col gap-1.5">
                  <p className="text-[10px] font-mono uppercase tracking-widest text-crimson-bright">{sec.title}</p>
                  {sec.wargear.map(renderWargear)}
                  {sec.rules.map(renderRule)}
                  {sec.fixed && <FixedWeapons datasheet={datasheet} quantities={sec.fixed.quantities} touched={sec.fixed.touched} />}
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {standaloneWargear.map(renderWargear)}
              {parsedRules.map(renderRule)}
              {parsedRules.length > 0 && (
                <FixedWeapons datasheet={datasheet} quantities={loadout.quantities} touched={allTouched} />
              )}
            </div>
          )}
          {parsedRules.length > 0 && <div className="mt-1.5"><OtherWeapons datasheet={datasheet} keys={unlistedKeys} /></div>}
        </div>
      )}
      {unparsedRules.length > 0 && (
        <div>
          <p className="text-[10px] font-mono uppercase tracking-widest text-parchment-dim mb-1">
            Otras Opciones (revisar manualmente)
          </p>
          <div className="flex flex-col gap-1">
            {unparsedRules.map(rule => (
              <p key={rule.id} className="text-[10px] font-mono text-parchment-dim/70 italic leading-relaxed">
                {stripHtml(rule.raw)}
              </p>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
