import { NavLink, useLocation } from 'react-router-dom'
import { ROUTES } from '@/core/constants/routes'

export function NavBar() {
  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `text-[11px] sm:text-[12px] font-display uppercase tracking-wide sm:tracking-widest px-2 sm:px-3 py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
      isActive
        ? 'border-crimson-bright text-parchment'
        : 'border-transparent text-parchment-dim hover:text-parchment hover:border-rim-bright'
    }`

  // Mathhammer and the simulator share the matchup: going from one to the other keeps it.
  const { pathname, search } = useLocation()
  const matchup = pathname === ROUTES.MATHHAMMER || pathname === ROUTES.SIMULATE ? search : ''

  return (
    <nav className="flex items-center justify-center gap-1 sm:justify-start">
      <NavLink to="/catalog" className={linkClass}>
        Archivo
      </NavLink>
      <NavLink to="/roster" className={linkClass}>
        Ejército
      </NavLink>
      <NavLink to={ROUTES.MATHHAMMER + matchup} className={linkClass}>
        Mathhammer
      </NavLink>
      <NavLink to={ROUTES.SIMULATE + matchup} className={linkClass}>
        Simular
      </NavLink>
    </nav>
  )
}
