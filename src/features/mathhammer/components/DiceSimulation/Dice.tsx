const PIPS: Record<number, number[]> = {
  1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8],
}
/** Above this many, each side of the tray counts its dice by face instead of drawing them all. */
const MAX_LOOSE = 48

export interface DieView {
  face: number
  /** Did not make it: set apart, dimmed. */
  out?: boolean
  crit?: boolean
  /** A small mark: re-rolled or turned into a 6. */
  mark?: string
  /** About to be thrown again. */
  again?: boolean
}

export type DiceColor = 'attack' | 'defend'

export function Die({ face, out, crit, mark, again, color, size = 48, index = 0 }: DieView & { color: DiceColor; size?: number; index?: number }) {
  // A D3 shares the pips of a D6.
  const pips = PIPS[face] ?? []
  return (
    <span
      className={`die die-${color}${out ? ' die-out' : ''}${crit ? ' die-crit' : ''}${again ? ' die-again' : ''}`}
      style={{ ['--s' as string]: `${size}px`, animationDelay: `${(index % 10) * 35}ms`, rotate: `${((index * 53) % 31) - 15}deg` }}
      role="img"
      aria-label={`${face}${out ? ', no pasa' : ''}${crit ? ', crítico' : ''}`}
    >
      {Array.from({ length: 9 }, (_, i) => <i key={i} className={pips.includes(i) ? 'on' : undefined} />)}
      {mark && <b>{mark}</b>}
    </span>
  )
}

function Pile({ dice, color, size, counted }: { dice: DieView[]; color: DiceColor; size: number; counted: boolean }) {
  if (!counted) {
    return (
      <div className="pile">
        {dice.map((x, i) => <Die key={i} {...x} color={color} size={size} index={i} />)}
      </div>
    )
  }
  // One die per face (criticals apart) with how many came up.
  const faces = new Map<string, { die: DieView; count: number }>()
  for (const x of dice) {
    const key = `${x.face}${x.crit ? 'c' : ''}${x.again ? 'a' : ''}`
    const found = faces.get(key)
    if (found) found.count++
    else faces.set(key, { die: { face: x.face, out: x.out, crit: x.crit, again: x.again, mark: x.mark }, count: 1 })
  }
  return (
    <div className="pile">
      {[...faces.entries()].sort().map(([key, f], i) => (
        <span key={key} className="flex flex-col items-center gap-1.5">
          <Die {...f.die} color={color} size={36} index={i} />
          <span className="text-sm font-bold">×{f.count}</span>
        </span>
      ))}
    </div>
  )
}

/** The dice tray: the ones that go on at the top, the rest set apart below. */
export function DiceTray({ dice, color }: { dice: DieView[]; color: DiceColor }) {
  const on = dice.filter(x => !x.out)
  const out = dice.filter(x => x.out)
  const counted = dice.length > MAX_LOOSE
  const size = dice.length > 24 ? 30 : dice.length > 10 ? 44 : 54
  return (
    <div className="tray">
      <div className="felt">
        {on.length > 0 && <Pile dice={on} color={color} size={size} counted={counted} />}
        {out.length > 0 && (
          <div className={on.length ? 'felt-apart' : undefined}>
            <Pile dice={out} color={color} size={Math.round(size * 0.8)} counted={counted} />
          </div>
        )}
      </div>
    </div>
  )
}
