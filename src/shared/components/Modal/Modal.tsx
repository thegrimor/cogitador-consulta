import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

interface Props {
  title: string
  /** `alertdialog` for a question that interrupts what the player was doing. */
  role?: 'dialog' | 'alertdialog'
  onClose: () => void
  children: ReactNode
}

/** Small centred dialog. Rendered into `body` so no header or sticky bar can sit above it; Escape
 * and a tap outside close it. The first element marked `data-autofocus` takes focus. */
export function Modal({ title, role = 'dialog', onClose, children }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)

  useEffect(() => {
    close.current = onClose
  })

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    ;(panel.current?.querySelector<HTMLElement>('[data-autofocus]') ?? panel.current)?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      previous?.focus()
    }
  }, [])

  return createPortal(
    <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div
        ref={panel}
        role={role}
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="bg-surface-2 border border-rim-bright w-full max-w-sm max-h-[85vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <div className="h-1 bg-crimson" />
        <p className="px-4 pt-3 text-[12px] font-display uppercase tracking-widest text-parchment">{title}</p>
        <div className="px-4 pb-4 pt-2">{children}</div>
      </div>
    </div>,
    document.body,
  )
}
