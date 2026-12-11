import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import type { Datasheet, Enhancement, PointsCost, RosterList, WargearCost } from '@/types'
import { rosterEditPath } from '@/core/constants/routes'
import { resolveRosterTotalPoints } from '@/core/utils/roster'

interface Props {
  roster: RosterList
  factionName: string
  detachmentName: string | null
  datasheets: Datasheet[]
  pointsCostMap: Record<string, PointsCost[]>
  wargearCostMap: Record<string, WargearCost[]>
  enhancements: Enhancement[]
  onDelete: () => void
  onExport: () => void
  onDuplicate: () => void
}

const ICON_PROPS = {
  width: 16,
  height: 16,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'square' as const,
  'aria-hidden': true,
}

function KebabIcon() {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="10" y="3" width="4" height="4" />
      <rect x="10" y="10" width="4" height="4" />
      <rect x="10" y="17" width="4" height="4" />
    </svg>
  )
}

const ExportIcon = () => (
  <svg {...ICON_PROPS}>
    <path d="M12 3v12M7 8l5-5 5 5M4 14v7h16v-7" />
  </svg>
)

const DuplicateIcon = () => (
  <svg {...ICON_PROPS}>
    <path d="M8 8h12v12H8zM16 8V4H4v12h4" />
  </svg>
)

const DeleteIcon = () => (
  <svg {...ICON_PROPS}>
    <path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6" />
  </svg>
)

function MenuItem({
  label, icon, onClick, danger = false,
}: { label: string; icon: ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={
        'flex items-center gap-2.5 w-full min-h-[48px] px-3.5 text-left text-[11px] font-mono uppercase tracking-widest ' +
        'transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-2 focus-visible:outline-crimson-bright ' +
        (danger
          ? 'text-crimson-bright border-t border-rim-bright hover:bg-crimson/15'
          : 'text-parchment hover:bg-surface-4 [&:not(:first-child)]:border-t [&:not(:first-child)]:border-rim')
      }
    >
      {icon}
      {label}
    </button>
  )
}

export function RosterCard({
  roster, factionName, detachmentName, datasheets, pointsCostMap, wargearCostMap, enhancements,
  onDelete, onExport, onDuplicate,
}: Props) {
  const combinedTotal = resolveRosterTotalPoints(roster, datasheets, pointsCostMap, wargearCostMap, enhancements)
  const overLimit = roster.pointsLimit !== null && combinedTotal > roster.pointsLimit

  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const kebabRef = useRef<HTMLButtonElement>(null)

  // Closes on a tap outside, Escape, or scroll-free focus loss; Escape hands focus back to the trigger.
  useEffect(() => {
    if (!menuOpen) return
    function onPointerDown(e: PointerEvent) {
      const target = e.target as Node
      if (menuRef.current?.contains(target) || kebabRef.current?.contains(target)) return
      setMenuOpen(false)
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      setMenuOpen(false)
      kebabRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  function run(action: () => void) {
    setMenuOpen(false)
    action()
  }

  // The menu is a sibling of the link, not a child: a button inside an <a> is invalid HTML.
  return (
    <article
      className={
        'group relative bg-surface-2 border transition-colors ' +
        (menuOpen ? 'border-crimson-bright' : 'border-rim-bright hover:border-crimson-bright')
      }
    >
      <div className="h-1 bg-crimson group-hover:bg-crimson-bright transition-colors" />
      <NavLink to={rosterEditPath(roster.id)} className="block py-3 pl-3 pr-[52px]">
        <p className="text-[13px] font-display uppercase tracking-widest text-parchment leading-tight">
          {roster.name}
        </p>
        <p className="text-[10px] font-mono uppercase tracking-widest text-parchment-dim mt-1">
          {factionName}
          {detachmentName ? ` · ${detachmentName}` : ''}
        </p>
        <p className="text-[10px] font-mono uppercase tracking-widest text-parchment-dim mt-0.5">
          {roster.entries.length} unidades ·{' '}
          <span className={overLimit ? 'text-crimson-bright' : ''}>
            {combinedTotal}
            {roster.pointsLimit !== null ? ` / ${roster.pointsLimit}` : ''} pts
          </span>
        </p>
      </NavLink>

      <button
        ref={kebabRef}
        type="button"
        aria-label={`Acciones de ${roster.name}`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen(v => !v)}
        className={
          'absolute top-1.5 right-1 w-11 h-11 flex items-center justify-center transition-colors ' +
          'focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-2 focus-visible:outline-crimson-bright ' +
          (menuOpen
            ? 'bg-surface-3 text-parchment'
            : 'text-parchment-dim hover:bg-surface-3 hover:text-parchment')
        }
      >
        <KebabIcon />
      </button>

      {menuOpen && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={`Acciones de ${roster.name}`}
          className="absolute top-[54px] right-1 z-20 w-[210px] bg-surface-3 border border-rim-bright shadow-[0_12px_28px_rgba(0,0,0,0.7)]"
        >
          <MenuItem label="Exportar" icon={<ExportIcon />} onClick={() => run(onExport)} />
          <MenuItem label="Duplicar" icon={<DuplicateIcon />} onClick={() => run(onDuplicate)} />
          <MenuItem label="Eliminar" icon={<DeleteIcon />} onClick={() => run(onDelete)} danger />
        </div>
      )}
    </article>
  )
}
