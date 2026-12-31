import { Link } from 'react-router-dom'

/** "Anotar carrera": from "Hoy", from a day (`?de=dia`) and from "Carrera". */
export function AddRunLink({ to = '/correr/nueva' }: { to?: string }) {
  return (
    <Link to={to} className="flex h-[52px] flex-none items-center justify-center rounded-xl border border-line2 text-base font-bold text-fg">
      Anotar carrera
    </Link>
  )
}
