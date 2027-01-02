import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { rollVolley, type DamageEvent, type RolledDie, type RollInput, type WeaponRoll } from '../../utils/rollSimulation'
import { buildFrames, type Frame, type Stage } from './frames'
import { DiceTray, Die, type DieView } from './Dice'
import { Models } from './Models'
import './DiceSimulation.css'

/** What was on screen when "Simular" was pressed: later changes behind do not touch the throw. */
export interface SimulationSnapshot {
  request: RollInput
  /** P(exactly k models destroyed) and P(exactly k wounds lost), from the exact calculation. */
  kills: number[]
  damage: number[]
  attackerName: string
  defenderName: string
}

const STAGES: [Stage, string][] = [['attacks', 'Ataques'], ['hit', 'Impactar'], ['wound', 'Herir'], ['save', 'Salvar'], ['damage', 'Daño']]
const PAUSE: Record<Stage, number> = { attacks: 2000, hit: 2600, wound: 2600, save: 2600, damage: 1300 }

const pct = (p: number) => (p > 0 && p < 0.005 ? '<1%' : p < 1 && p > 0.995 ? '>99%' : `${(p * 100).toFixed(0)}%`)
const atLeast = (pmf: number[], k: number) => Math.min(1, pmf.slice(k).reduce((s, p) => s + p, 0))

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many)

const view = (x: RolledDie): DieView => ({
  face: x.face, out: x.result === 'miss', crit: x.result === 'crit',
  mark: x.changed ? '★' : x.from !== undefined ? '↻' : undefined,
})

function Title({ name, note }: { name: string; note?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h2 className="text-2xl font-display uppercase tracking-wide text-parchment">{name}</h2>
      {note && <span className="text-xs font-mono text-gold text-right">{note}</span>}
    </div>
  )
}

function Chips({ items }: { items: [number | string, string][] }) {
  return (
    <div className="flex flex-wrap justify-center gap-2">
      {items.map(([n, label]) => (
        <div key={label} className="border border-rim-bright px-3 py-1.5 text-xs font-mono text-parchment-dim">
          <b className="text-base text-parchment mr-1.5">{n}</b>{label}
        </div>
      ))}
    </div>
  )
}

const Note = ({ children }: { children: ReactNode }) => <p className="text-xs font-mono text-parchment-dim text-center">{children}</p>

function RollStage({ name, need, dice, extra }: { name: string; need: number | null; dice: RolledDie[]; extra: [number, string][] }) {
  const passed = dice.filter(x => x.result !== 'miss').length
  const crits = dice.filter(x => x.result === 'crit').length
  const marked = dice.some(x => x.changed || x.from !== undefined)
  return (
    <>
      <Title name={name} note={need ? `a ${need}+` : undefined} />
      <DiceTray color="attack" dice={dice.map(view)} />
      <Chips items={[
        [passed, name === 'Impactar' ? plural(passed, 'impacta', 'impactan') : plural(passed, 'hiere', 'hieren')],
        [dice.length - passed, plural(dice.length - passed, 'falla', 'fallan')],
        ...(crits ? [[crits, plural(crits, 'crítico', 'críticos')] as [number, string]] : []), ...extra.filter(([n]) => n > 0),
      ]} />
      {marked && <Note>↻ repetido · ★ cambiado a 6</Note>}
    </>
  )
}

function eventText(e: DamageEvent): string {
  if (e.zeroed) return 'Daño cambiado a 0'
  const parts = [e.killed ? 'Cae la miniatura' : e.lost ? `Pierde ${e.lost} ${e.lost === 1 ? 'herida' : 'heridas'}` : 'No pierde nada']
  if (e.wasted) parts.push(`${e.wasted} de daño se ${e.wasted === 1 ? 'pierde' : 'pierden'}`)
  return parts.join(' · ')
}

function DamageStage({ snapshot, events, shown, mortalsFromRules }: {
  snapshot: SimulationSnapshot; events: DamageEvent[]; shown: DamageEvent[]; mortalsFromRules: boolean
}) {
  const e = shown[shown.length - 1]
  const group = snapshot.request.groups[e.group]
  return (
    <>
      <Title name={e.fnpOn ? 'No hay dolor' : 'Daño'} note={e.fnpOn ? `${e.fnpOn}+ por cada punto` : undefined} />
      <Note>{mortalsFromRules ? 'Heridas mortales de reglas' : e.mortal ? 'Herida mortal' : 'Herida sin salvar'} {shown.length} de {events.length}</Note>
      <div className="dice-tray flex flex-col items-center gap-3">
        <p className="text-xs font-mono text-parchment-dim text-center">
          {group.label} · daño <b className="text-parchment">{e.damage}</b>
          {e.dice.length > 0 && ` (dados: ${e.dice.join(', ')})`}
        </p>
        {e.fnp.length > 0 && (
          <div key={shown.length} className="flex flex-wrap justify-center gap-4">
            {e.fnp.map((face, i) => <Die key={i} face={face} out={face < e.fnpOn!} color="defend" size={e.fnp.length > 4 ? 40 : 56} index={i} />)}
          </div>
        )}
        <p className={`text-sm font-mono text-center ${e.killed ? 'text-crimson-bright' : 'text-parchment'}`}>{eventText(e)}</p>
      </div>
    </>
  )
}

function Summary({ snapshot, kills, totalLost }: { snapshot: SimulationSnapshot; kills: number; totalLost: number }) {
  const single = snapshot.kills.length === 2
  // A few bars around what came up.
  const last = snapshot.kills.length - 1
  const from = Math.max(0, Math.min(kills - 2, last - 4))
  const bars = Array.from({ length: Math.min(5, last + 1) }, (_, i) => from + i)
  const most = Math.max(...bars.map(k => snapshot.kills[k]), 1e-9)
  return (
    <div className="flex flex-col gap-4">
      <div className="text-center">
        <p className="text-xs font-mono uppercase tracking-widest text-parchment-dim">Esta tirada</p>
        <p className="text-8xl font-display font-bold text-crimson-bright leading-none my-2">{kills || totalLost}</p>
        <p className="text-lg font-display uppercase tracking-widest text-parchment">
          {kills ? plural(kills, 'miniatura caída', 'miniaturas caídas')
            : totalLost ? `${plural(totalLost, 'herida', 'heridas')}, sin bajas` : 'sin daño'}
        </p>
        {kills > 0 && <p className="text-xs font-mono text-parchment-dim mt-1">{totalLost} heridas en total</p>}
      </div>
      <Note>
        {kills > 0 ? <>Matar <b className="text-parchment">{kills} o más</b> pasa un <b className="text-parchment">{pct(atLeast(snapshot.kills, kills))}</b> de las veces</>
          : totalLost > 0 ? <>Hacer <b className="text-parchment">{totalLost} {totalLost === 1 ? 'herida' : 'heridas'} o más</b> pasa un <b className="text-parchment">{pct(atLeast(snapshot.damage, totalLost))}</b> de las veces</>
          : <>No hacer nada pasa un <b className="text-parchment">{pct(snapshot.damage[0])}</b> de las veces</>}
      </Note>
      {!single && (
        <div className="border border-rim-bright p-3">
          <p className="text-[10px] font-mono uppercase tracking-widest text-parchment-dim mb-2">Bajas exactas: dónde cae tu tirada</p>
          <div className="flex items-end gap-2">
            {bars.map(k => (
              <div key={k} className={`flex-1 text-center text-[10px] font-mono ${k === kills ? 'text-gold-bright' : 'text-parchment-dim'}`}>
                {pct(snapshot.kills[k])}
                <div className={`my-1 rounded-t-sm ${k === kills ? 'bg-gold-bright' : 'bg-crimson/50'}`} style={{ height: Math.max(3, (snapshot.kills[k] / most) * 70) }} />
                {k}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function StageView({ weapon, frame }: { weapon: WeaponRoll; frame: Exclude<Frame, { stage: 'summary' }> }) {
  switch (frame.stage) {
    case 'attacks':
      return (
        <>
          <Title name="Ataques" note={weapon.copies > 1 ? `${weapon.copies} armas` : undefined} />
          {weapon.attackDice.length > 0 && <DiceTray color="attack" dice={weapon.attackDice.map(face => ({ face }))} />}
          <p className="text-7xl font-display font-bold text-gold-bright text-center">{weapon.attacks}</p>
          <Note>{weapon.attacks === 1 ? 'ataque' : 'ataques'}{weapon.autoHits > 0 && ' · [Torrente]: impactan solos'}</Note>
        </>
      )
    case 'hit':
      return <RollStage name="Impactar" need={weapon.hitOn} dice={weapon.hits} extra={[[weapon.extraHits, 'impactos extra'], [weapon.autoWounds, 'hieren solos']]} />
    case 'wound':
      return <RollStage name="Herir" need={weapon.woundOn} dice={weapon.wounds} extra={[[weapon.autoWounds, 'automáticas']]} />
    case 'save': {
      const saved = weapon.saves.filter(x => x.saved).length
      return (
        <>
          <Title name="Salvar" note="tira el defensor" />
          <DiceTray color="defend" dice={weapon.saves.map(x => ({ face: x.face, out: !x.saved }))} />
          <Chips items={[
            [saved, plural(saved, 'salvada', 'salvadas')],
            [weapon.saves.length - saved, plural(weapon.saves.length - saved, 'pasa', 'pasan')],
          ]} />
          <Note>Se asignan de menor a mayor. Brillan las salvadas.</Note>
        </>
      )
    }
    default:
      return null
  }
}

export function DiceSimulation({ snapshot, onClose }: { snapshot: SimulationSnapshot; onClose: () => void }) {
  const [result, setResult] = useState(() => rollVolley(snapshot.request))
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  const frames = buildFrames(result)
  const frame = frames[Math.min(index, frames.length - 1)]
  const done = frame.stage === 'summary'

  useEffect(() => { close.current = onClose })
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panel.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current() }
    document.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = overflow
      document.removeEventListener('keydown', onKey)
      previous?.focus()
    }
  }, [])
  useEffect(() => {
    if (paused || frame.stage === 'summary') return
    const timer = setTimeout(() => setIndex(i => i + 1), PAUSE[frame.stage])
    return () => clearTimeout(timer)
  }, [index, paused, frame.stage])

  const again = () => { setResult(rollVolley(snapshot.request)); setIndex(0); setPaused(false) }

  const weaponIndex = done ? -1 : frame.weapon
  const weapon = weaponIndex >= 0 ? result.weapons[weaponIndex] : null
  // Everything that has already landed on the unit, plus what this screen shows.
  const earlier = (done || weaponIndex < 0 ? result.weapons : result.weapons.slice(0, weaponIndex)).flatMap(w => w.damage)
  const own = done ? [] : weapon ? weapon.damage : result.ruleMortals
  const shown = !done && frame.stage === 'damage' ? own.slice(0, frame.upto) : []
  const landed = done ? [...earlier, ...result.ruleMortals] : [...earlier, ...shown]
  const stageAt = done ? STAGES.length : STAGES.findIndex(([s]) => s === frame.stage)
  const button = 'flex-1 border border-rim-bright py-3.5 text-xs font-display uppercase tracking-widest text-parchment-dim hover:border-gold-bright hover:text-gold-bright'

  return createPortal(
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-label="Simulación de la tirada"
      tabIndex={-1}
      className="dice-screen fixed inset-0 z-[70] flex flex-col bg-surface text-parchment outline-none"
    >
      <div className="w-full max-w-md mx-auto flex flex-col flex-1 min-h-0">
        <header className="flex items-start gap-3 px-4 pt-3 pb-2 border-b border-rim-bright">
          <div className="flex-1 min-w-0">
            <p className="text-xs font-mono flex gap-2 min-w-0">
              <span className="text-crimson-bright truncate">{snapshot.attackerName}</span>
              <span className="text-parchment-dim">▶</span>
              <span className="text-gold truncate">{snapshot.defenderName}</span>
            </p>
            <p className="text-sm font-display uppercase tracking-widest mt-1 truncate">
              {weapon ? `${weapon.copies} × ${weapon.name}` : done ? 'Resultado' : 'Heridas mortales'}
              {weapon && result.weapons.length > 1 && <span className="text-parchment-dim font-mono text-[10px] ml-2">{weaponIndex + 1}/{result.weapons.length}</span>}
            </p>
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="w-9 h-9 shrink-0 border border-rim-bright text-parchment-dim">✕</button>
        </header>

        <ol className="flex gap-1 px-4 py-2.5">
          {STAGES.map(([stage, label], i) => (
            <li key={stage} className={`flex-1 border-t-2 pt-1 text-center text-[9px] font-mono uppercase ${
              i === stageAt ? 'border-gold-bright text-gold-bright' : i < stageAt ? 'border-crimson-dim text-parchment-dim' : 'border-rim-bright text-parchment-dim/50'
            }`}>{label}</li>
          ))}
        </ol>

        <main className="flex-1 min-h-0 overflow-y-auto px-4 pb-4 flex flex-col gap-3" aria-live="polite">
          {frame.stage === 'summary' ? <Summary snapshot={snapshot} kills={result.kills} totalLost={result.totalLost} />
            : frame.stage === 'damage' ? <DamageStage snapshot={snapshot} events={own} shown={shown} mortalsFromRules={!weapon} />
            : weapon && <StageView key={index} weapon={weapon} frame={frame} />}
          {(done || frame.stage === 'damage') && <Models groups={snapshot.request.groups} events={landed} current={shown[shown.length - 1]} />}
        </main>

        <footer className="flex gap-2 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] border-t border-rim-bright">
          {done ? (
            <>
              <button onClick={onClose} className={button}>Cerrar</button>
              <button onClick={again} className="flex-1 bg-crimson border border-crimson-bright py-3.5 text-xs font-display uppercase tracking-widest text-parchment">Otra vez</button>
            </>
          ) : (
            <>
              <button onClick={() => setPaused(p => !p)} className={button}>{paused ? 'Seguir' : 'Pausa'}</button>
              <button onClick={() => setIndex(i => i + 1)} className={button}>Siguiente</button>
              <button onClick={() => setIndex(frames.length - 1)} className={button}>Saltar ▸▸</button>
            </>
          )}
        </footer>
      </div>
    </div>,
    document.body,
  )
}
