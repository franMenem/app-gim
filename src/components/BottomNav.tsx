import type { ReactNode } from 'react'
import { matchPath, NavLink, useLocation } from 'react-router-dom'

const HIDDEN_PREFIXES = ['/dia/', '/descanso', '/cierre', '/editar/', '/historial/', '/avisos/', '/correr/', '/analisis/']
// exactas: en `/cuenta/link` se sigue viendo
const HIDDEN_PATHS = ['/rutinas/agregar', '/cuenta', '/perfil', '/analisis', '/comida/agregar', '/comida/cantidad', '/comida/codigo', '/comida/anotado/:id', '/comida/alimento', '/comida/alimento/:id', '/comida/objetivo', '/comida/calorias', '/agua', '/agua/ajustes', '/comida/dieta', '/comida/dieta/:id', '/comida/dieta/renglon', '/comida/dieta/pautas', '/comida/dieta/agregar', '/comida/dieta/cantidad', '/comida/dieta/alimento', '/comida/dieta/alimento/:id', '/comida/renglon', '/comida/marca/:id']

const iconProps = {
  width: 24,
  height: 24,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
}

const tabs: Array<{ to: string; label: string; end?: boolean; icon: ReactNode }> = [
  {
    to: '/',
    label: 'Hoy',
    end: true,
    icon: (
      <svg {...iconProps}>
        <path d="M3 11.5 12 4l9 7.5" />
        <path d="M5.5 10v10h13V10" />
      </svg>
    ),
  },
  {
    to: '/rutina',
    label: 'Rutina',
    icon: (
      <svg {...iconProps}>
        <path d="M8 6h12M8 12h12M8 18h12" />
        <path d="M4 6h.01M4 12h.01M4 18h.01" />
      </svg>
    ),
  },
  {
    to: '/comida',
    label: 'Comida',
    icon: (
      <svg {...iconProps}>
        <path d="M6 3v6a2.5 2.5 0 0 0 5 0V3M8.5 3v18M17 3c-1.7 1.5-2.5 3.5-2.5 6.5 0 2 .8 3 2.5 3V21" />
      </svg>
    ),
  },
  {
    to: '/progreso',
    label: 'Progreso',
    icon: (
      <svg {...iconProps}>
        <path d="M4 4v16h16" />
        <path d="M7 15l4-4 3 3 6-6" />
      </svg>
    ),
  },
  {
    to: '/rutinas',
    label: 'Mis rutinas',
    icon: (
      <svg {...iconProps}>
        <path d="M4 7h16M4 12h16M4 17h10" />
      </svg>
    ),
  },
]

export function BottomNav() {
  const { pathname } = useLocation()
  if (HIDDEN_PREFIXES.some((p) => pathname === p.replace(/\/$/, '') || pathname.startsWith(p)) || HIDDEN_PATHS.some((p) => matchPath(p, pathname))) {
    return null
  }
  return (
    <nav
      aria-label="Secciones"
      className="fixed inset-x-0 bottom-0 z-10 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]"
    >
      {tabs.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          end={tab.end}
          className={({ isActive }) =>
            `flex min-h-[56px] min-w-[44px] flex-1 flex-col items-center justify-center gap-1 whitespace-nowrap text-xs font-medium ${
              isActive ? 'text-accent' : 'text-muted'
            }`
          }
        >
          {tab.icon}
          <span>{tab.label}</span>
        </NavLink>
      ))}
    </nav>
  )
}
