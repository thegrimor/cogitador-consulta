import { useState } from 'react'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { selectSettings } from '@/store/authSlice'
import { updateSettings } from '@/store/authThunks'
import { Modal } from '@/shared/components/Modal'
import type { UserSettings } from '@/types'

const OPTIONS: { key: keyof UserSettings; label: string; hint: string }[] = [
  {
    key: 'confirmRemoveUnit',
    label: 'Confirmar antes de quitar una unidad',
    hint: 'Evita borrar una unidad con un toque sin querer.',
  },
  {
    key: 'nestAttachedUnits',
    label: 'Mostrar las unidades adjuntas bajo su líder',
    hint: 'Si la desactivas, cada unidad sale en su sección.',
  },
]

/** The account's preferences; they apply to every list. */
export function SettingsModal({ onClose }: { onClose: () => void }) {
  const dispatch = useAppDispatch()
  const settings = useAppSelector(selectSettings)
  const [failed, setFailed] = useState(false)

  async function toggle(key: keyof UserSettings, value: boolean) {
    setFailed(false)
    try {
      await dispatch(updateSettings({ [key]: value })).unwrap()
    } catch {
      setFailed(true)
    }
  }

  return (
    <Modal title="Ajustes" onClose={onClose}>
      <div className="flex flex-col gap-3">
        {OPTIONS.map(option => (
          <label key={option.key} className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={settings[option.key]}
              onChange={e => toggle(option.key, e.target.checked)}
              className="mt-0.5 w-4 h-4 shrink-0 accent-gold"
            />
            <span>
              <span className="block text-[11px] font-mono uppercase tracking-widest text-parchment">
                {option.label}
              </span>
              <span className="block text-[10px] font-mono text-parchment-dim mt-0.5">{option.hint}</span>
            </span>
          </label>
        ))}
      </div>
      {failed && (
        <p role="alert" className="text-[11px] font-mono text-crimson-bright mt-3">
          No se pudo guardar el ajuste. Comprueba la conexión y vuelve a probar.
        </p>
      )}
      <button
        type="button"
        data-autofocus
        onClick={onClose}
        className="mt-4 w-full text-[11px] font-mono uppercase tracking-widest px-3 py-2 border border-rim-bright text-parchment-dim hover:border-crimson hover:text-parchment transition-colors"
      >
        Cerrar
      </button>
    </Modal>
  )
}
