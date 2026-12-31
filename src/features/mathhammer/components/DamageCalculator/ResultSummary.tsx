import type { DamageDistribution } from '../../utils/distribution'
import type { GroupResult } from '../../utils/allocation'
import { likelyRange } from '../../utils/summary'

const MAX_BARS = 12
const MAX_DOTS = 20

const pct = (p: number) => p > 0 && p < 0.005 ? '<1%' : p < 1 && p > 0.995 ? '>99%' : `${(p * 100).toFixed(0)}%`
const dec = (n: number) => n.toFixed(1).replace('.', ',')

/** Vertical bars for P(exactly k), grouped into ranges when long; the likely ones stand out. */
function Chart({ values, lo, hi }: { values: number[]; lo: number; hi: number }) {
  let last = values.length - 1
  while (last > 0 && values[last] < 0.005) last--
  const step = Math.max(1, Math.ceil((last + 1) / MAX_BARS))
  const bars = []
  for (let from = 0; from <= last; from += step) {
    // The last bar holds everything beyond it.
    const tail = from + step > last
    const to = tail ? last : from + step - 1
    const p = values.slice(from, tail ? values.length : to + 1).reduce((s, v) => s + v, 0)
    const more = tail && values.slice(to + 1).reduce((s, v) => s + v, 0) >= 0.005
    const label = more ? `${from}+` : from === to ? `${from}` : `${from}–${to}`
    bars.push({ label, p, on: from <= hi && to >= lo })
  }
  // Totals the dice cannot produce (a single 3-damage shot never does 1) only add noise.
  const shown = bars.filter(b => b.p > 1e-9)
  const peak = Math.max(...shown.map(b => b.p), 1e-9)
  return (
    <div className="flex items-end gap-1.5">
      {shown.map(b => (
        <div key={b.label} className={`flex-1 min-w-0 flex flex-col items-center gap-1 font-mono ${b.on ? 'text-parchment' : 'text-parchment-dim'}`}>
          <span className="text-[9px]">{pct(b.p)}</span>
          <div
            className={`w-full rounded-t-sm ${b.on ? 'bg-crimson-bright' : 'bg-crimson-bright/30'}`}
            style={{ height: `${Math.max(2, (b.p / peak) * 96)}px` }}
          />
          <span className="text-[10px] font-bold whitespace-nowrap">{b.label}</span>
        </div>
      ))}
    </div>
  )
}

/**
 * A lone model as its life bar: one box per wound, the last ones lost first. Each box empties from
 * the top as much as that wound is likely to be lost.
 */
function LifeBar({ damage, wounds }: { damage: number[]; wounds: number }) {
  // P(loses at least k wounds)
  const atLeast = Array.from({ length: wounds + 1 }, (_, k) => damage.slice(k).reduce((s, v) => s + v, 0))
  const numbered = wounds <= 12
  // Too long to number every box: the wounds it loses in 3, 2 and 1 cases out of 4.
  const found = [0.75, 0.5, 0.25].map(t => atLeast.findLastIndex(p => p >= t)).filter(k => k > 0)
  // Rarely hurt: still say how much, and how often.
  const any = atLeast[1] ?? 0
  const marks = [...new Set(found.length || any < 0.005 ? found : [atLeast.findLastIndex(p => p >= any - 1e-9)])]
  return (
    <div>
      <div className={`flex ${wounds > 30 ? '' : 'gap-0.5'}`}>
        {Array.from({ length: wounds }, (_, i) => {
          const p = atLeast[wounds - i]
          return (
            <div key={i} className="flex-1 min-w-0">
              <div className="h-10 flex flex-col bg-crimson-bright">
                {p >= 0.005 && <div className="bg-gold" style={{ height: `${Math.max(8, p * 100)}%` }} />}
              </div>
              {numbered && <span className="block text-center text-[9px] font-mono text-gold mt-1">{p < 0.005 ? '' : pct(p)}</span>}
            </div>
          )
        })}
      </div>
      {!numbered && marks.length > 0 && (
        <p className="text-[10px] font-mono text-gold text-center mt-2">
          {marks.map(k => `pierde ${k} o más: ${pct(atLeast[k])}`).join(' · ')}
        </p>
      )}
      <p className="text-[9px] font-mono text-parchment-dim text-center mt-2">
        Cada casilla es una herida. En dorado, la probabilidad de perderla
      </p>
    </div>
  )
}

/** One kind of model: who is left standing, on average. */
function GroupRow({ group }: { group: GroupResult }) {
  const single = group.count === 1
  const dead = single ? (group.pWiped >= 0.5 ? 1 : 0) : Math.round(group.expectedKills)
  const note = single
    ? group.pWiped < 0.005 ? 'intacto' : `muere ${pct(group.pWiped)}`
    : group.expectedKills < 0.05 ? 'intactos' : `caen ${dec(group.expectedKills)} de ${group.count}`
  return (
    <div className="flex items-center justify-between gap-3 py-1">
      <div className="min-w-0">
        <span className="block text-[11px] font-mono text-parchment">{group.label}{group.character && <span className="text-gold"> · personaje</span>}</span>
        <span className="block text-[9px] font-mono text-parchment-dim">{note}</span>
      </div>
      {group.count <= MAX_DOTS && (
        <div className="flex flex-wrap justify-end gap-1 max-w-[55%] shrink-0" aria-hidden>
          {Array.from({ length: group.count }, (_, i) => (
            <span
              key={i}
              className={`w-2.5 h-2.5 rounded-full ${i < group.count - dead ? 'bg-crimson-bright' : 'border border-dashed border-gold'}`}
            />
          ))}
        </div>
      )}
    </div>
  )
}

/** The answer first: what dies, how likely each outcome is and who is left. */
export function ResultSummary({ result, groups, footnote }: {
  result: DamageDistribution
  groups: GroupResult[]
  footnote?: string
}) {
  const oneModel = result.models === 1
  const values = oneModel ? result.damage : result.kills
  const { lo, hi, p } = likelyRange(values)
  const range = lo === hi ? `${lo}` : lo === 0 ? `hasta ${hi}` : `${lo}–${hi}`
  const plural = hi === 1 ? '' : 's'
  // All or nothing: say the chance of the one thing that can happen.
  const outcomes = values.flatMap((v, k) => v > 1e-9 ? [k] : [])
  const only = outcomes.length === 2 && outcomes[0] === 0 ? outcomes[1] : null
  // "Lo normal", not "nunca": the chart still shows what can happen.
  // A lone model does not die in pieces: what matters is the wounds done to it.
  const headline = oneModel
    ? only !== null ? `${pct(values[only])} de ${only} herida${only === 1 ? ' hecha' : 's hechas'}` : `Heridas hechas: ${range}`
    : only !== null ? `${pct(values[only])} de matar ${only} miniatura${only === 1 ? '' : 's'}`
    : hi === 0 ? 'Lo normal: no muere nadie' : `${hi === 1 ? 'Muere' : 'Mueren'} ${range} miniatura${plural}`

  const notes: string[] = []
  // Characters and squad leaders are what the player asks about first.
  for (const g of groups) {
    if (oneModel || g.count !== 1 || !(g.character || g.leader)) continue
    notes.push(g.pWiped < 0.005 ? `${g.label}: sobrevive` : `${g.label}: muere ${pct(g.pWiped)}`)
  }
  if (only !== null) notes.push(`si no, ${oneModel ? 'ninguna' : 'no muere nadie'}`)
  else if (oneModel) {
    notes.push(result.pNoDamage > 0.995 ? 'no puede dañarlo' : `${pct(1 - result.pNoDamage)} de hacer alguna`)
  }
  if (oneModel) {
    notes.push(`tiene ${result.wounds}`)
    if (result.pWipe >= 0.005) notes.push(`lo destruye ${pct(result.pWipe)}`)
  } else if (only === null) {
    notes.push(values[0] > 0.995 ? 'prácticamente imposible matar a nadie' : `${pct(1 - values[0])} de matar al menos una`)
    if (result.pWipe >= 0.005) notes.push(`aniquila ${pct(result.pWipe)}`)
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="text-center">
        <p className="text-2xl font-display font-black text-parchment leading-tight">{headline}</p>
        <p className="text-[11px] font-mono text-gold mt-1">{notes.join(' · ')}</p>
      </div>
      <div className="border border-rim-bright bg-surface-2 px-3 py-3">
        {oneModel ? <LifeBar damage={result.damage} wounds={result.wounds} /> : <Chart values={values} lo={lo} hi={hi} />}
        <p className="text-[9px] font-mono text-parchment-dim text-center mt-2">
          {oneModel
            ? `Media: ${dec(result.expectedDamage)} heridas`
            : `Bajas · destacado, lo más probable (${pct(p)}) · media ${dec(result.expectedKills)} (${dec(result.expectedDamage)} heridas)`}
        </p>
        {footnote && <p className="text-[9px] font-mono text-gold text-center uppercase tracking-wider mt-1">{footnote}</p>}
      </div>
      {!oneModel && groups.length > 0 && (
        <div className="border border-rim-bright bg-surface-2 px-3 py-2">
          {groups.map(g => <GroupRow key={g.id} group={g} />)}
        </div>
      )}
    </div>
  )
}
