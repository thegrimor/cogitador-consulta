const PIPS: Record<number, number[]> = {
  1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8],
}
/** Above this many, dice are counted by face instead of drawn one by one. */
const MAX_LOOSE = 24

export interface DieView {
  face: number
  /** Dimmed: it goes no further. */
  out?: boolean
  crit?: boolean
  /** A small mark: re-rolled or turned into a 6. */
  mark?: string
}

export type DiceColor = 'attack' | 'defend'

export function Die({ face, out, crit, mark, color, size = 48, index = 0 }: DieView & { color: DiceColor; size?: number; index?: number }) {
  // A D3 shares the pips of a D6.
  const pips = PIPS[face] ?? []
  return (
    <span
      className={`die die-${color}${out ? ' die-out' : ''}${crit ? ' die-crit' : ''}`}
      style={{ width: size, height: size, animationDelay: `${(index % 8) * 40}ms`, rotate: `${((index * 37) % 17) - 8}deg` }}
      role="img"
      aria-label={`${face}${out ? ', no pasa' : ''}`}
    >
      {Array.from({ length: 9 }, (_, i) => <i key={i} className={pips.includes(i) ? 'on' : undefined} />)}
      {mark && <b>{mark}</b>}
    </span>
  )
}

export function DiceTray({ dice, color }: { dice: DieView[]; color: DiceColor }) {
  if (dice.length <= MAX_LOOSE) {
    const size = dice.length > 12 ? 40 : 50
    return (
      <div className="dice-tray flex flex-wrap justify-center gap-3.5">
        {dice.map((x, i) => <Die key={i} {...x} color={color} size={size} index={i} />)}
      </div>
    )
  }
  const columns = [1, 2, 3, 4, 5, 6].map(face => {
    const own = dice.filter(x => x.face === face)
    return { face, count: own.length, out: own.every(x => x.out), crit: own.some(x => x.crit) }
  })
  const most = Math.max(...columns.map(c => c.count))
  return (
    <div className="dice-tray flex items-end gap-2">
      {columns.map((c, i) => (
        <div key={c.face} className="flex-1 flex flex-col items-center gap-1.5">
          <span className={`text-lg font-mono font-bold ${c.out || !c.count ? 'text-parchment-dim' : c.crit ? 'text-gold-bright' : 'text-parchment'}`}>{c.count}</span>
          <div
            className={`w-full max-w-11 rounded-md ${c.out ? 'bg-rim-bright' : c.crit ? 'bg-gold/40' : color === 'attack' ? 'bg-crimson/40' : 'bg-mode-battle/40'}`}
            style={{ height: Math.max(2, (c.count / most) * 130) }}
          />
          <Die face={c.face} out={c.out || !c.count} crit={c.crit} color={color} size={40} index={i} />
        </div>
      ))}
    </div>
  )
}
