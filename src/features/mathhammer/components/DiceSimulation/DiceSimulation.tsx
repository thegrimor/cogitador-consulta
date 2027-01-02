import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { DamageEvent, RolledDie, RollInput, RollResult, WeaponRoll } from '../../utils/rollSimulation'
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
  result: RollResult
  /** Changes with every new throw. */
  throwId: number
  /** Already watched: opening it again goes straight to the end. */
  seen: boolean
}

const STAGES: Stage[] = ['attacks', 'hit', 'wound', 'save', 'damage']
const PAUSE: Record<Stage, number> = { attacks: 2000, hit: 2800, wound: 2800, save: 2800, damage: 1700 }

const pct = (p: number) => (p > 0 && p < 0.005 ? '<1%' : p < 1 && p > 0.995 ? '>99%' : `${(p * 100).toFixed(0)}%`)
const atLeast = (pmf: number[], k: number) => Math.min(1, pmf.slice(k).reduce((s, p) => s + p, 0))
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

const view = (x: RolledDie): DieView => ({
  face: x.face, out: x.result === 'miss', crit: x.result === 'crit',
  mark: x.changed ? '★' : x.from !== undefined ? '↻' : undefined,
})

function Heading({ title, sub }: { title: string; sub?: string }) {
  return (
    <div>
      <h2 className="text-3xl font-bold tracking-tight leading-tight">{title}</h2>
      {sub && <p className="text-sm text-parchment-dim mt-0.5">{sub}</p>}
    </div>
  )
}

function Said({ strong, rest, notes }: { strong: string; rest?: string; notes?: (string | false)[] }) {
  return (
    <p className="text-lg leading-snug">
      <b>{strong}</b>{rest}
      {notes?.filter(Boolean).map(n => <span key={n as string} className="block text-[13px] text-parchment-dim mt-1">{n}</span>)}
    </p>
  )
}

function RollStage({ kind, need, dice, notes }: { kind: 'hit' | 'wound'; need: number | null; dice: RolledDie[]; notes: (string | false)[] }) {
  const passed = dice.filter(x => x.result !== 'miss').length
  const crits = dice.filter(x => x.result === 'crit').length
  const failed = dice.length - passed
  const verb = kind === 'hit' ? plural(passed, 'impacta', 'impactan') : plural(passed, 'hiere', 'hieren')
  return (
    <>
      <Heading title={`${kind === 'hit' ? 'Impactar' : 'Herir'}${need ? ` a ${need}+` : ''}`} sub={plural(dice.length, 'dado', 'dados')} />
      <DiceTray color="attack" dice={dice.map(view)} />
      <Said
        strong={verb} rest={`, ${plural(failed, 'falla', 'fallan')}`}
        notes={[
          crits > 0 && `Borde dorado: ${plural(crits, 'crítico', 'críticos')}`,
          dice.some(x => x.from !== undefined && !x.changed) && `↻ ${plural(dice.filter(x => x.from !== undefined && !x.changed).length, 'dado repetido', 'dados repetidos')}`,
          dice.some(x => x.changed) && '★ dado cambiado a 6',
          ...notes,
        ]}
      />
    </>
  )
}

/** What one damage event did, in a few words. */
function outcome(e: DamageEvent): string {
  if (e.zeroed) return 'daño anulado a 0'
  const lost = e.killed ? 'cae' : e.lost ? `pierde ${plural(e.lost, 'herida', 'heridas')}` : 'no pierde nada'
  return e.wasted ? `${lost}, ${e.wasted} de daño se pierde` : lost
}

/** The Damage of an event, with the dice it came from when the rules changed the result. */
function damageText(e: DamageEvent): string {
  const rolled = e.dice.reduce((s, x) => s + x, 0)
  return e.dice.length === 0 ? `daño ${e.damage}`
    : rolled === e.damage ? `daño ${e.damage} (dados ${e.dice.join(' y ')})`
    : `daño ${e.damage} (dados ${e.dice.join(' y ')}, con modificadores)`
}

function DamageStage({ snapshot, events, shown, step, fromRules }: {
  snapshot: SimulationSnapshot; events: DamageEvent[]; shown: DamageEvent[]; step: number; fromRules: boolean
}) {
  const own = shown.slice(-step)
  const e = own[own.length - 1]
  const first = shown.length - own.length + 1
  const fallen = own.filter(x => x.killed).length
  const lost = own.reduce((s, x) => s + x.lost, 0)
  const name = snapshot.request.groups[e.group].label
  const title = own.length === 1
    ? e.zeroed ? 'Daño anulado' : e.killed ? `Cae: ${name}` : e.lost ? `Pierde ${plural(e.lost, 'herida', 'heridas')}` : 'Aguanta'
    : fallen ? plural(fallen, 'baja', 'bajas') : lost ? plural(lost, 'herida', 'heridas') : 'Aguantan'
  const what = fromRules ? 'Mortal de reglas' : e.mortal ? 'Herida mortal' : 'Herida'
  return (
    <>
      <Heading
        title={title}
        sub={`${own.length > 1 ? `Heridas ${first} a ${shown.length}` : `${what} ${shown.length}`} de ${events.length}${e.fnpOn ? ` · No hay dolor a ${e.fnpOn}+` : ''}`}
      />
      {own.length === 1 ? (
        <>
          {e.fnp.length > 0 && (
            <div className="tray">
              <div className="felt felt-short">
                <div key={shown.length} className="pile">
                  {e.fnp.map((face, i) => <Die key={i} face={face} out={face < e.fnpOn!} color="defend" size={e.fnp.length > 4 ? 44 : 70} index={i} />)}
                </div>
              </div>
            </div>
          )}
          <Said strong={outcome(e).replace(/^./, c => c.toUpperCase())} notes={[`${name} · ${damageText(e)}`, e.fnp.length > 0 && 'Cada dado brillante salva 1 punto']} />
        </>
      ) : (
        <ul className="text-[13px]">
          {own.map((x, i) => (
            <li key={first + i} className={`flex items-center gap-2 border-t border-rim-bright py-1.5 ${x.killed ? 'text-crimson-bright' : ''}`}>
              <span className="flex flex-wrap gap-1.5 min-w-16">
                {x.fnp.map((face, j) => <Die key={j} face={face} out={face < x.fnpOn!} color="defend" size={22} index={j} />)}
              </span>
              <span className="flex-1 min-w-0 text-parchment-dim">{snapshot.request.groups[x.group].label}{x.mortal && ' (mortal)'}</span>
              <span className="text-right">{outcome(x)}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function Summary({ snapshot }: { snapshot: SimulationSnapshot }) {
  const { kills, totalLost, skipped, weapons } = snapshot.result
  const single = snapshot.kills.length === 2
  // Every result from one end to the other, without gaps: the likely ones and what came up.
  const likely = snapshot.kills.flatMap((p, k) => (p >= 0.01 ? [k] : []))
  const from = Math.min(kills, ...likely), to = Math.max(kills, ...likely)
  const bars = Array.from({ length: to - from + 1 }, (_, i) => from + i)
  const most = Math.max(...bars.map(k => snapshot.kills[k]), 1e-9)
  // A wide range keeps only the figures that matter, and numbers every few bars.
  const crowded = bars.length > 6
  const every = Math.ceil(bars.length / 10)
  return (
    <>
      <div className="text-center pt-2">
        <p className="text-8xl font-bold leading-none">{kills || totalLost}</p>
        <p className="text-xl mt-2">
          {kills ? (kills === 1 ? 'miniatura caída' : 'miniaturas caídas')
            : totalLost ? `${totalLost === 1 ? 'herida' : 'heridas'}, sin bajas` : 'Sin daño'}
        </p>
        <p className="text-sm text-parchment-dim mt-1">
          {plural(weapons.reduce((s, w) => s + w.attacks, 0), 'ataque', 'ataques')}, {plural(totalLost, 'herida perdida', 'heridas perdidas')}
        </p>
      </div>
      <Skipped weapons={skipped.weapons} wounds={skipped.wounds} />
      {!single && (
        <div className="tray">
          <div className="felt felt-short" style={{ gap: 2 }}>
            <div className="flex items-end justify-center w-full" style={{ gap: crowded ? 3 : 10 }}>
              {bars.map(k => (
                <div key={k} className={`flex flex-col items-center flex-1 min-w-0 max-w-11 text-[13px] ${k === kills ? 'text-gold-bright font-bold' : ''}`}>
                  <span className="mb-1 h-5 whitespace-nowrap">
                    {(!crowded || k === kills || snapshot.kills[k] === most) && pct(snapshot.kills[k])}
                  </span>
                  <span className={`w-full rounded-t ${k === kills ? 'bg-gold-bright' : 'bg-white/20'}`} style={{ height: Math.max(3, (snapshot.kills[k] / most) * 74) }} />
                  <span className="pt-1.5 h-6 whitespace-nowrap">{(k - from) % every === 0 && k}</span>
                </div>
              ))}
            </div>
            <span className="text-[13px] opacity-70">bajas</span>
          </div>
        </div>
      )}
      <p className="text-base text-center">
        {kills > 0 ? <>Matar al menos {kills} pasa un <b>{pct(atLeast(snapshot.kills, kills))}</b> de las veces</>
          : totalLost > 0 ? <>Hacer al menos {plural(totalLost, 'herida', 'heridas')} pasa un <b>{pct(atLeast(snapshot.damage, totalLost))}</b> de las veces</>
          : <>No hacer nada pasa un <b>{pct(snapshot.damage[0])}</b> de las veces</>}
      </p>
    </>
  )
}

function Skipped({ weapons, wounds }: { weapons: number; wounds: number }) {
  const verb = weapons + wounds === 1 ? 'Sobra' : 'Sobran'
  if (!weapons && !wounds) return null
  const what = [wounds > 0 && plural(wounds, 'herida', 'heridas'), weapons > 0 && plural(weapons, 'arma', 'armas')].filter(Boolean).join(' y ')
  return (
    <p className="border border-gold bg-gold/10 rounded-lg px-3 py-2 text-sm text-center text-gold-bright">
      Unidad destruida. {verb} {what}{weapons > 0 && ' sin tirar'}.
    </p>
  )
}

function StageView({ weapon, frame }: { weapon: WeaponRoll; frame: Exclude<Frame, { stage: 'summary' }> }): ReactNode {
  switch (frame.stage) {
    case 'attacks':
      return (
        <>
          <Heading title={plural(weapon.attacks, 'ataque', 'ataques')} sub={weapon.copies > 1 ? `${weapon.copies} armas` : undefined} />
          {weapon.attackDice.length > 0
            ? <DiceTray color="attack" dice={weapon.attackDice.map(face => ({ face }))} />
            : <div className="tray"><div className="felt"><p className="text-8xl font-bold text-center">{weapon.attacks}</p></div></div>}
          {weapon.attackDice.length > 0 && weapon.attackDice.reduce((s, x) => s + x, 0) !== weapon.attacks && (
            <p className="text-[13px] text-parchment-dim">El total incluye lo que suman el arma y las reglas a los dados</p>
          )}
          {weapon.autoHits > 0 && <Said strong="Torrente" rest=": impactan todos, sin tirar" />}
        </>
      )
    case 'hit':
      return (
        <RollStage kind="hit" need={weapon.hitOn} dice={weapon.hits} notes={[
          weapon.extraHits > 0 && `${plural(weapon.extraHits, 'impacto extra', 'impactos extra')} por Sustained Hits`,
          weapon.autoWounds > 0 && `${plural(weapon.autoWounds, 'herida automática', 'heridas automáticas')} por Lethal Hits`,
        ]} />
      )
    case 'wound': {
      const mortal = weapon.devastating
      return (
        <RollStage kind="wound" need={weapon.woundOn} dice={weapon.wounds} notes={[
          weapon.autoWounds > 0 && `Más ${plural(weapon.autoWounds, 'automática', 'automáticas')} por Lethal Hits`,
          mortal > 0 && `${plural(mortal, 'herida devastadora', 'heridas devastadoras')}: sin salvación`,
        ]} />
      )
    }
    case 'save': {
      const saved = weapon.saves.filter(x => x.saved).length
      return (
        <>
          <Heading title="Salvar" sub="Tira el defensor" />
          <DiceTray color="defend" dice={weapon.saves.map(x => ({ face: x.face, out: !x.saved }))} />
          <Said
            strong={plural(saved, 'salvada', 'salvadas')} rest={`, ${plural(weapon.saves.length - saved, 'pasa', 'pasan')}`}
            notes={['Se asignan de menor a mayor',
              weapon.unassigned > 0 && `${plural(weapon.unassigned, 'herida sobra', 'heridas sobran')}: la unidad cae antes`]}
          />
        </>
      )
    }
    default:
      return null
  }
}

export function DiceSimulation({ snapshot, onClose, onAgain, onSeen }: {
  snapshot: SimulationSnapshot; onClose: () => void; onAgain: () => void; onSeen: () => void
}) {
  const { result, request } = snapshot
  const frames = buildFrames(result)
  const [index, setIndex] = useState(() => (snapshot.seen ? frames.length - 1 : 0))
  const [paused, setPaused] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  // Closing goes back in history: two quick presses must not go back twice.
  const closed = useRef(false)
  const leave = () => {
    if (closed.current) return
    closed.current = true
    onClose()
  }
  const close = useRef(leave)
  const frame = frames[Math.min(index, frames.length - 1)]
  const done = frame.stage === 'summary'

  useEffect(() => { close.current = leave })
  const seen = useRef(onSeen)
  const [armed, setArmed] = useState(snapshot.seen)
  useEffect(() => {
    if (!done) return
    seen.current()
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus()
    const timer = setTimeout(() => setArmed(true), 700)
    return () => clearTimeout(timer)
  }, [done])
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panel.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current()
      if (e.key !== 'Tab' || !panel.current) return
      // Focus stays inside the dialog.
      const buttons = [...panel.current.querySelectorAll('button')]
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
      e.preventDefault()
      buttons[(at + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus()
    }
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

  const weaponIndex = done ? -1 : frame.weapon
  const weapon = weaponIndex >= 0 ? result.weapons[weaponIndex] : null
  // Everything that has already landed on the unit, plus what this screen shows.
  const earlier = (done || weaponIndex < 0 ? result.weapons : result.weapons.slice(0, weaponIndex)).flatMap(w => w.damage)
  const own = done ? [] : weapon ? weapon.damage : result.ruleMortals
  const shown = !done && frame.stage === 'damage' ? own.slice(0, frame.upto) : []
  const landed = done ? [...earlier, ...result.ruleMortals] : [...earlier, ...shown]
  const stageAt = done ? STAGES.length : STAGES.indexOf(frame.stage)
  // How many events this damage screen adds over the one before.
  const before = frames[index - 1]
  const step = !done && frame.stage === 'damage'
    ? frame.upto - (before?.stage === 'damage' && before.weapon === frame.weapon ? before.upto : 0) : 0
  // Only once everything has been thrown is it true that the unit is gone.
  const lastThrow = !done && frames[index + 1]?.stage === 'summary'
  const button = 'flex-1 rounded-xl py-3.5 text-[15px] bg-surface-3 text-parchment'
  const primary = 'rounded-xl py-3.5 text-[15px] font-bold bg-crimson text-white'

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
        <header className="flex items-center gap-3 px-4 pt-3">
          <p className="flex-1 min-w-0 text-[13px] leading-snug text-parchment-dim">
            {snapshot.attackerName} contra {snapshot.defenderName}
            {weapon && (
              <span className="block text-parchment">
                {weapon.copies > 1 && `${weapon.copies} × `}{weapon.name}
                {result.weapons.length + result.skipped.entries > 1 && <span className="text-parchment-dim whitespace-nowrap"> (arma {weaponIndex + 1} de {result.weapons.length + result.skipped.entries})</span>}
              </span>
            )}
          </p>
          <button onClick={leave} aria-label="Cerrar" className="w-10 h-10 shrink-0 text-xl text-parchment-dim">✕</button>
        </header>

        <div className="flex gap-1 px-4 py-2.5" aria-hidden>
          {STAGES.map((stage, i) => (
            <span key={stage} className={`h-1.5 flex-1 rounded ${i === stageAt ? 'bg-gold-bright' : i < stageAt ? 'bg-crimson-dim' : 'bg-rim-bright'}`} />
          ))}
        </div>

        <main className="flex-1 min-h-0 overflow-y-auto px-3 pb-4 flex flex-col gap-4" aria-live="polite">
          {frame.stage === 'summary' ? <Summary snapshot={snapshot} />
            : frame.stage === 'damage' ? <DamageStage snapshot={snapshot} events={own} shown={shown} step={step} fromRules={!weapon} />
            : weapon && <StageView key={index} weapon={weapon} frame={frame} />}
          {lastThrow && <Skipped weapons={result.skipped.weapons} wounds={result.skipped.wounds} />}
          {(done || frame.stage === 'damage') && (
            <div className="mt-auto"><Models groups={request.groups} events={landed} current={shown[shown.length - 1]} /></div>
          )}
        </main>

        <footer className="flex gap-2 px-3 pt-2 pb-[calc(0.9rem+env(safe-area-inset-bottom))]">
          {done ? (
            <>
              <button onClick={() => armed && leave()} className={button}>Cerrar</button>
              <button onClick={() => armed && onAgain()} className={`${primary} flex-[1.6]`}>Tirar otra vez</button>
            </>
          ) : (
            <>
              <button onClick={() => setPaused(p => !p)} className={button}>{paused ? 'Seguir' : 'Pausa'}</button>
              <button onClick={() => setIndex(i => i + 1)} className={`${primary} flex-[1.6]`}>Siguiente</button>
              <button onClick={() => setIndex(frames.length - 1)} className={button}>Saltar</button>
            </>
          )}
        </footer>
      </div>
    </div>,
    document.body,
  )
}
