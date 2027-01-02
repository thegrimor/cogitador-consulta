import type { Datasheet, Weapon } from '@/types'
import { WeaponCard } from '../WeaponCard'

interface Props {
  slots: number
  used: number
  /** Las armas prestadas que el transporte tiene ahora. */
  weapons: Weapon[]
  passengers: Datasheet[]
  available: Datasheet[]
  selected: Weapon[]
  quantity: (w: Weapon) => number
  onAdd: (id: string) => void
  onRemove: (id: string) => void
  onSelect: (w: Weapon) => void
  onAdjust: (w: Weapon, delta: number) => void
}

const STEP = 'w-5 h-5 border border-rim-bright text-parchment hover:border-gold hover:text-gold font-mono text-xs flex items-center justify-center transition-colors'

/** Unidades embarcadas en un transporte con Firing Deck y las armas que disparan desde dentro. */
export function FiringDeck({ slots, used, weapons, passengers, available, selected, quantity, onAdd, onRemove, onSelect, onAdjust }: Props) {
  const options = available.filter(a => !passengers.some(p => p.id === a.id))
  return (
    <div className="mt-1">
      <div className="px-3 py-2 text-xs font-display uppercase tracking-wide text-gold border-y border-rim-bright bg-surface-2">
        Firing Deck {slots}
        <span className="text-parchment-dim normal-case tracking-normal font-mono ml-2 text-[10px]">
          {used}/{slots} miniaturas disparando
        </span>
      </div>
      <div className="px-3 py-2 border-b border-rim-bright">
        <select
          value=""
          onChange={e => { if (e.target.value) onAdd(e.target.value) }}
          className="w-full bg-surface-2 border border-rim-bright text-parchment font-mono text-xs px-2 py-1.5 outline-none focus:border-gold"
        >
          <option value="">+ Unidad embarcada…</option>
          {options.map(ds => <option key={ds.id} value={ds.id}>{ds.name}</option>)}
        </select>
      </div>
      {passengers.map(p => (
        <div key={p.id}>
          <div className="flex items-center justify-between px-3 py-1.5 bg-surface-2 border-b border-rim-bright">
            <span className="text-[10px] font-display uppercase tracking-wide text-gold-bright">{p.name}</span>
            <button
              onClick={() => onRemove(p.id)}
              aria-label={`Desembarcar ${p.name}`}
              className="text-[9px] font-display uppercase tracking-widest text-parchment-dim hover:text-crimson transition-colors"
            >
              Quitar
            </button>
          </div>
          {weapons.filter(w => w.deck?.unitId === p.id).map(w => {
            const isSelected = selected.includes(w)
            return (
              <div key={w.line + w.name}>
                <WeaponCard weapon={w} isSelected={isSelected} onSelect={onSelect} />
                {isSelected && (
                  <div className="flex items-center justify-between px-3 py-1.5 bg-surface-3 border-b border-rim-bright">
                    <span className="text-[9px] font-display uppercase tracking-wide text-gold">
                      Atacantes{w.deck && w.deck.cost > 1 ? ` (cuentan ×${w.deck.cost})` : ''}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button onClick={() => onAdjust(w, -1)} className={STEP}>−</button>
                      <span className="text-xs font-mono font-bold text-parchment w-6 text-center">×{quantity(w)}</span>
                      <button onClick={() => onAdjust(w, +1)} className={STEP}>+</button>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}
