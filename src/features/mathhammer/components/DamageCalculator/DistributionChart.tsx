const MAX_BARS = 16

const pct = (p: number) => p > 0 && p < 0.005 ? '<1%' : `${(p * 100).toFixed(0)}%`

/** Horizontal bars for P(exactly k), k = 0..values.length-1, grouped into ranges when long. */
export function DistributionChart({ title, values, unit }: { title: string; values: number[]; unit: string }) {
  // Leave out the impossible / negligible top end.
  let last = values.length - 1
  while (last > 0 && values[last] < 0.001) last--
  const step = Math.max(1, Math.ceil((last + 1) / MAX_BARS))
  const bars = []
  for (let from = 0; from <= last; from += step) {
    const to = Math.min(values.length - 1, from + step - 1)
    const p = values.slice(from, to + 1).reduce((s, v) => s + v, 0)
    // "At least `from`" adds everything from here up.
    const atLeast = values.slice(from).reduce((s, v) => s + v, 0)
    bars.push({ label: from === to ? `${from}` : `${from}–${to}`, p, atLeast })
  }
  const peak = Math.max(...bars.map(b => b.p), 1e-9)

  return (
    <div className="border border-rim-bright bg-surface-2 px-3 py-2">
      <p className="text-xs font-display uppercase tracking-wide text-gold-bright mb-1">{title}</p>
      <div className="flex text-[9px] font-mono text-parchment-dim uppercase">
        <span className="w-14">{unit}</span>
        <span className="flex-1">exacto</span>
        <span className="w-12 text-right">o más</span>
      </div>
      {bars.map(b => (
        <div key={b.label} className="flex items-center gap-1 text-[10px] font-mono">
          <span className="w-13 shrink-0 text-parchment">{b.label}</span>
          <div className="flex-1 flex items-center gap-1 min-w-0">
            <div className="h-2 bg-crimson-bright/70" style={{ width: `${(b.p / peak) * 75}%` }} />
            <span className="text-parchment-dim">{pct(b.p)}</span>
          </div>
          <span className="w-12 shrink-0 text-right text-gold">{pct(b.atLeast)}</span>
        </div>
      ))}
    </div>
  )
}
