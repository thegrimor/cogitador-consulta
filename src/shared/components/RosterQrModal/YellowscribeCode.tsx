import { useState } from 'react'
import type { RosterList } from '@/types'
import { useGameDataContext } from '@/infrastructure/data/GameDataContext'
import { useAppSelector } from '@/store/hooks'
import { api } from '@/infrastructure/api/client'
import { buildYellowscribeArmy } from '@/core/utils/yellowscribe'

type State =
  | { step: 'idle' }
  | { step: 'sending' }
  | { step: 'error'; message: string }
  | { step: 'done'; code: string; warnings: string[] }

const BUTTON =
  'text-[11px] font-mono uppercase tracking-widest px-3 py-1.5 border border-rim-bright text-parchment-dim hover:text-parchment hover:border-crimson transition-colors disabled:opacity-50'

/** Nothing leaves the app until the button is pressed. */
export function YellowscribeCode({ roster }: { roster: RosterList }) {
  const { datasheets, enhancements, detachmentAbilities, wargearCostMap } = useGameDataContext()
  const token = useAppSelector(s => s.auth.token)
  const [state, setState] = useState<State>({ step: 'idle' })
  const [copied, setCopied] = useState(false)

  async function send() {
    if (!token) return
    setState({ step: 'sending' })
    setCopied(false)
    try {
      const { army, warnings } = buildYellowscribeArmy(roster, { datasheets, enhancements, detachmentAbilities, wargearCostMap })
      if (army.order.length === 0) {
        setState({ step: 'error', message: 'La lista no tiene unidades que enviar.' })
        return
      }
      const { code } = await api.yellowscribeCode(token, army)
      setState({ step: 'done', code, warnings })
    } catch (err) {
      setState({ step: 'error', message: err instanceof Error ? err.message : 'No se pudo obtener el código.' })
    }
  }

  return (
    <div className="w-full flex flex-col items-center gap-2 border-t border-rim-bright pt-3">
      <button type="button" onClick={send} disabled={state.step === 'sending'} className={BUTTON}>
        {state.step === 'sending' ? 'Enviando…' : 'Código yellowscribe'}
      </button>

      {state.step === 'error' && (
        <p role="alert" className="text-[10px] font-mono uppercase tracking-widest text-crimson-bright text-center">
          {state.message}
        </p>
      )}

      {state.step === 'done' && (
        <>
          <button
            type="button"
            onClick={() => navigator.clipboard.writeText(state.code).then(() => setCopied(true), () => {})}
            className="text-[20px] font-mono tracking-[4px] text-parchment select-all"
          >
            {state.code}
          </button>
          <p className="text-[10px] font-mono uppercase tracking-widest text-parchment-dim text-center">
            {copied ? '¡Código copiado!' : 'Toca el código para copiarlo'} · caduca en unos 10 minutos
          </p>
          <p className="text-[10px] font-mono text-parchment-dim text-center">
            Pégalo en el mod Yellowscribe de Tabletop Simulator. Del destacamento solo incluye las habilidades de arma permanentes; no sus otras reglas ni las estratagemas.
          </p>
          {state.warnings.length > 0 && (
            <ul className="w-full text-[10px] font-mono text-parchment-dim border border-rim-bright px-2 py-1.5">
              {state.warnings.map(w => <li key={w}>{w}</li>)}
            </ul>
          )}
        </>
      )}
    </div>
  )
}
