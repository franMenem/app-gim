import { Link } from 'react-router-dom'

/** Volver y título de las pantallas que se abren desde otra. */
export function ScreenHeader({ title, back, backLabel }: { title: string; back: string; backLabel: string }) {
  return (
    <header className="-ml-2.5 flex items-center gap-1">
      <Link to={back} aria-label={backLabel} className="flex h-11 w-11 flex-none items-center justify-center text-fg">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" />
        </svg>
      </Link>
      <h1 className="m-0 min-w-0 font-display text-[28px] font-bold leading-[1.05]">{title}</h1>
    </header>
  )
}
