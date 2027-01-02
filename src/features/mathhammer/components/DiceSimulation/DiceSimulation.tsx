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
const PAUSE: Record<Stage, number> = { attacks: 2000, hit: 2800, wound: 2800, save: 2800, damage: 900 }

const pct = (p: number) => (p > 0 && p < 0.005 ? '<1%' : p < 1 && p > 0.995 ? '>99%' : `${(p * 100).toFixed(0)}%`)
const atLeast = (pmf: number[], k: number) => Math.min(1, pmf.slice(k).reduce((s, p) => s + p, 0))
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

const view = (x: RolledDie): DieView => ({
  face: x.face, out: x.result === 'miss', crit: x.result === 'crit',
  mark: x.changed ? '★' : x.from !== undefined ? '↻' : undefined,
})
/** The die as first thrown, before any re-roll. */
const firstView = (x: RolledDie): DieView =>
  x.from === undefined ? view(x) : { face: x.from, out: true, again: true, mark: x.changed ? '★' : '↻' }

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

function RollStage({ kind, need, dice, notes, again }: {
  kind: 'hit' | 'wound'; need: number | null; dice: RolledDie[]; notes: (string | false)[]; again?: boolean
}) {
  const passed = dice.filter(x => x.result !== 'miss').length
  const failed = dice.length - passed
  const repeated = dice.filter(x => x.from !== undefined)
  const shown = again ? repeated : dice
  // Before the second throw, only what the first one did.
  const now = again ? repeated.map(view) : dice.map(firstView)
  const passedNow = again
    ? repeated.filter(x => x.result !== 'miss').length
    : dice.filter(x => x.from === undefined && x.result !== 'miss').length
  const crits = shown.filter(x => x.result === 'crit' && (again || x.from === undefined)).length
  const verb = (n: number) => kind === 'hit' ? plural(n, 'impacta', 'impactan') : plural(n, 'hiere', 'hieren')
  const name = `${kind === 'hit' ? 'Impactar' : 'Herir'}${need ? ` a ${need}+` : ''}`
  const changedOnly = repeated.every(x => x.changed)
  return (
    <>
      <Heading
        title={again ? (changedOnly ? 'Cambiar a 6' : `Repetir ${name.toLowerCase()}`) : name}
        sub={again ? `${plural(repeated.length, 'dado que había fallado', 'dados que habían fallado')}` : plural(dice.length, 'dado', 'dados')}
      />
      <DiceTray color="attack" dice={now} />
      <Said
        strong={again ? `${verb(passedNow)} ahora` : verb(passedNow)}
        rest={`, ${plural(shown.length - passedNow, 'falla', 'fallan')}`}
        notes={[
          crits > 0 && `Borde dorado: ${plural(crits, 'crítico', 'críticos')}`,
          !again && repeated.length > 0 && `Borde discontinuo: ${plural(repeated.length, 'dado se repite', 'dados se repiten')}`,
          !!again && `En total: ${verb(passed)}, ${plural(failed, 'falla', 'fallan')}`,
          ...(again || !repeated.length ? notes : []),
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

const rerolled = (e: DamageEvent) => !!e.diceFrom && e.diceFrom.join() !== e.dice.join()

/** The Damage of an event, with the dice it came from when the rules changed the result. */
function damageText(e: DamageEvent): string {
  const rolled = e.dice.reduce((s, x) => s + x, 0)
  if (rerolled(e)) return `daño ${e.damage} (↻ antes ${e.diceFrom!.join(' y ')}, ahora ${e.dice.join(' y ')})`
  return e.dice.length === 0 ? `daño ${e.damage}`
    : rolled === e.damage ? `daño ${e.damage}`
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
          {e.dice.length > 0 && (
            <div key={`d${shown.length}`} className="flex items-center justify-center gap-4 py-1" aria-label="Dados de daño">
              <span className="text-sm text-parchment-dim">Daño</span>
              {rerolled(e) && <>
                {e.diceFrom!.map((face, i) => <Die key={`f${i}`} face={face} out color="attack" size={34} index={i} />)}
                <span className="text-xl">↻</span>
              </>}
              {e.dice.map((face, i) => <Die key={i} face={face} color="attack" size={48} index={i + 2} />)}
            </div>
          )}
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
              <span className="flex-1 min-w-0 text-parchment-dim">{snapshot.request.groups[x.group].label}{x.mortal && ' (mortal)'}{rerolled(x) && ' ↻ daño'}</span>
              <span className="text-right">{outcome(x)}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

/** How this throw compares with every throw there could be, in words. */
function Verdict({ pmf, value, unit }: { pmf: number[]; value: number; unit: 'bajas' | 'heridas' }) {
  const more = atLeast(pmf, value + 1)
  const same = pmf[value] ?? 0
  const less = Math.max(0, 1 - more - same)
  // The middle result: half of the throws do at least this much.
  let usual = 0
  while (usual + 1 < pmf.length && atLeast(pmf, usual + 1) >= 0.5) usual++
  const verb = unit === 'bajas' ? 'Matas' : 'Haces'
  const title = more >= 0.6 ? 'Mala tirada' : less >= 0.6 ? 'Buena tirada' : 'Tirada normal'
  const rows = [
    { label: `${verb} más de ${value}`, p: more },
    { label: `${verb} justo ${value}`, p: same, yours: true },
    { label: `${verb} menos de ${value}`, p: less },
  ].filter(r => r.yours || r.p > 0)
  return (
    <div className="tray">
      <div className="felt felt-short">
        <div className="w-full flex flex-col gap-3 px-1">
          <p className="text-xl font-bold text-center">{title}</p>
          {rows.map(r => (
            <div key={r.label} className={r.yours ? 'text-gold-bright font-bold' : ''}>
              <p className="flex justify-between text-sm">
                <span>{r.label}{r.yours && ' (tu tirada)'}</span>
                <span>{pct(r.p)}</span>
              </p>
              <span className="block h-2.5 mt-1 rounded bg-black/30">
                <span className={`block h-full rounded ${r.yours ? 'bg-gold-bright' : 'bg-white/40'}`} style={{ width: `${r.p * 100}%` }} />
              </span>
            </div>
          ))}
          <p className="text-[13px] text-center opacity-80">Lo normal son {usual} {usual === 1 ? unit.slice(0, -1) : unit}</p>
        </div>
      </div>
    </div>
  )
}

function Summary({ snapshot }: { snapshot: SimulationSnapshot }) {
  const { kills, totalLost, skipped, weapons } = snapshot.result
  // Against a lone model the question is how many wounds, not how many models.
  const single = snapshot.kills.length === 2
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
      {single
        ? <Verdict pmf={snapshot.damage} value={totalLost} unit="heridas" />
        : <Verdict pmf={snapshot.kills} value={kills} unit="bajas" />}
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
    case 'attacks': {
      const again = weapon.attackRerolled
      if (frame.again) {
        return (
          <>
            <Heading title="Repetir ataques" sub={plural(again.length, 'dado', 'dados')} />
            <DiceTray color="attack" dice={again.map(i => ({ face: weapon.attackDice[i], mark: '↻' }))} />
            <Said strong={plural(weapon.attacks, 'ataque', 'ataques')} rest=" en total" />
          </>
        )
      }
      return (
        <>
          <Heading title={again.length ? 'Ataques' : plural(weapon.attacks, 'ataque', 'ataques')} sub={weapon.copies > 1 ? `${weapon.copies} armas` : undefined} />
          {weapon.attackDice.length > 0
            ? <DiceTray color="attack" dice={weapon.attackFirst.map((face, i) => ({ face, again: again.includes(i) }))} />
            : <div className="tray"><div className="felt"><p className="text-8xl font-bold text-center">{weapon.attacks}</p></div></div>}
          {again.length > 0 && <p className="text-[13px] text-parchment-dim">Borde discontinuo: se repiten</p>}
          {!again.length && weapon.attackDice.length > 0 && weapon.attackDice.reduce((s, x) => s + x, 0) !== weapon.attacks && (
            <p className="text-[13px] text-parchment-dim">El total incluye lo que suman el arma y las reglas a los dados</p>
          )}
          {weapon.autoHits > 0 && <Said strong="Torrente" rest=": impactan todos, sin tirar" />}
        </>
      )
    }
    case 'hit':
      return (
        <RollStage kind="hit" again={frame.again} need={weapon.hitOn} dice={weapon.hits} notes={[
          weapon.extraHits > 0 && `${plural(weapon.extraHits, 'impacto extra', 'impactos extra')} por Sustained Hits`,
          weapon.autoWounds > 0 && `${plural(weapon.autoWounds, 'herida automática', 'heridas automáticas')} por Lethal Hits`,
        ]} />
      )
    case 'wound': {
      const mortal = weapon.devastating
      return (
        <RollStage kind="wound" again={frame.again} need={weapon.woundOn} dice={weapon.wounds} notes={[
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

  // How many events this damage screen adds over the one before.
  const before = frames[index - 1]
  const step = !done && frame.stage === 'damage'
    ? frame.upto - (before?.stage === 'damage' && before.weapon === frame.weapon ? before.upto : 0) : 0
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
    // A single wound has its own dice to read.
    const time = frame.stage === 'damage' && step === 1 ? 1200 : PAUSE[frame.stage]
    const timer = setTimeout(() => setIndex(i => i + 1), time)
    return () => clearTimeout(timer)
  }, [index, paused, frame.stage, step])

  const weaponIndex = done ? -1 : frame.weapon
  const weapon = weaponIndex >= 0 ? result.weapons[weaponIndex] : null
  // Everything that has already landed on the unit, plus what this screen shows.
  const earlier = (done || weaponIndex < 0 ? result.weapons : result.weapons.slice(0, weaponIndex)).flatMap(w => w.damage)
  const own = done ? [] : weapon ? weapon.damage : result.ruleMortals
  const shown = !done && frame.stage === 'damage' ? own.slice(0, frame.upto) : []
  const landed = done ? [...earlier, ...result.ruleMortals] : [...earlier, ...shown]
  const stageAt = done ? STAGES.length : STAGES.indexOf(frame.stage)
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
