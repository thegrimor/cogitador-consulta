import type { AllocationResult } from '../../utils/allocation'
import { legalOrders } from '../../utils/allocation'
import type { GroupWithMods, ModelLine } from '../../utils/defenderGroups'

export interface LineStepper {
  key: string
  label: string
  count: number
  character: boolean
}

export interface AllocationProps {
  groups: GroupWithMods[]
  /** One stepper per kind of model, when the unit has more than one. */
  lines: LineStepper[]
  onLineChange: (key: string, patch: Partial<Pick<ModelLine, 'count' | 'character'>>) => void
  /** The wargear rules that are on, with how many models carry each. */
  bearers: Array<{ id: string; label: string; count: number }>
  onBearersChange: (id: string, n: number) => void
  order: string[] | null
  onOrderChange: (order: string[] | null) => void
  protectBoss: boolean
  onProtectBossChange: (on: boolean) => void
  precision: boolean
  onPrecisionChange: (on: boolean) => void
}

const STEP = 'w-7 h-7 border border-gold/40 text-parchment hover:border-gold hover:text-gold font-mono flex items-center justify-center'

function Stepper({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <div className="flex items-center gap-2 shrink-0">
      <button aria-label={`Menos ${label}`} className={STEP} onClick={() => onChange(Math.max(0, value - 1))}>−</button>
      <span className="w-6 text-center text-sm font-mono font-bold text-parchment">{value}</span>
      <button aria-label={`Más ${label}`} className={STEP} onClick={() => onChange(value + 1)}>+</button>
    </div>
  )
}

/** Who is in the target and in which order they take the damage. */
export function AllocationPanel({ allocation, result, hasPrecision }: {
  allocation: AllocationProps
  result: AllocationResult | null
  hasPrecision: boolean
}) {
  const { groups, lines, bearers, order } = allocation
  const several = groups.length > 1
  if (!several && lines.length === 0 && bearers.length === 0) return null
  const name = (id: string) => groups.find(g => g.id === id)?.label ?? id
  const orders = several ? legalOrders(groups).map(o => o.map(i => groups[i].id)) : []
  const varies = !!result && new Set(result.orders.filter(o => o.length).map(o => o.join())).size > 1
  return (
    <div className="bg-surface-3 border border-gold/40 px-3 py-2 rounded-sm flex flex-col gap-2">
      {lines.length > 0 && <span className="text-xs font-display uppercase tracking-wide text-gold">Modelos en objetivo</span>}
      {lines.map(line => (
        <div key={line.key} className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="block text-[10px] font-mono text-parchment">{line.label}</span>
            <label className="flex items-center gap-1 text-[9px] font-mono text-parchment-dim">
              <input type="checkbox" checked={line.character} onChange={e => allocation.onLineChange(line.key, { character: e.target.checked })} />
              Personaje
            </label>
          </div>
          <Stepper label={line.label} value={line.count} onChange={count => allocation.onLineChange(line.key, { count })} />
        </div>
      ))}
      {bearers.map(b => (
        <div key={b.id} className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-mono text-parchment">Modelos con {b.label}</span>
          <Stepper label={b.label} value={b.count} onChange={n => allocation.onBearersChange(b.id, n)} />
        </div>
      ))}
      {hasPrecision && groups.some(g => g.character) && (
        <label className="flex items-center gap-2 text-[10px] font-mono text-parchment">
          <input type="checkbox" checked={allocation.precision} onChange={e => allocation.onPrecisionChange(e.target.checked)} />
          [PRECISION]: el atacante apunta al personaje
        </label>
      )}
      {groups.some(g => g.boss) && (
        <label className="flex flex-col gap-1 text-[10px] font-mono text-parchment">
          Jefe de escuadra ({groups.filter(g => g.boss).map(g => g.label).join(', ')})
          <select
            value={allocation.protectBoss ? 'last' : 'free'}
            onChange={e => allocation.onProtectBossChange(e.target.value === 'last')}
            className="bg-surface-2 border border-rim-bright text-[10px] font-mono text-parchment px-1 py-1 w-full"
          >
            <option value="last">Protegerlo: muere el último</option>
            <option value="free">Perder menos miniaturas, aunque caiga él</option>
          </select>
        </label>
      )}
      {several && result && (
        <>
          <label className="text-[10px] font-display uppercase tracking-wide text-gold" htmlFor="reparto">Reparto del daño</label>
          <select
            id="reparto"
            value={order ? order.join('|') : ''}
            onChange={e => allocation.onOrderChange(e.target.value ? e.target.value.split('|') : null)}
            className="bg-surface-2 border border-rim-bright text-[10px] font-mono text-parchment px-1 py-1 w-full"
          >
            <option value="">Automático: lo mejor para el defensor</option>
            {orders.map(o => <option key={o.join('|')} value={o.join('|')}>{o.map(name).join(' → ')}</option>)}
          </select>
          {!order && (
            <p className="text-[9px] font-mono text-parchment-dim">
              Orden elegido: {result.order.map(name).join(' → ')}{varies && ' (cambia según el arma)'}
            </p>
          )}
          <table className="w-full text-[10px] font-mono">
            <tbody>
              {result.groups.map(g => (
                <tr key={g.id} className="border-t border-rim-bright">
                  <td className="py-1 text-parchment">{g.label}{g.character && <span className="text-gold"> · personaje</span>}</td>
                  <td className="py-1 text-right text-crimson-bright whitespace-nowrap">
                    {g.count === 1 ? `muere ${(g.pWiped * 100).toFixed(0)}%` : `${g.expectedKills.toFixed(2)} de ${g.count} bajas`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  )
}
