import { BackLink } from './BackLink'

/** Volver y título de las pantallas que se abren desde otra. `pop`, como en `BackLink`. */
export function ScreenHeader({ title, back, backLabel, pop }: { title: string; back: string; backLabel: string; pop?: boolean }) {
  return (
    <header className="-ml-2.5 flex items-center gap-1">
      <BackLink to={back} pop={pop} aria-label={backLabel} className="flex h-11 w-11 flex-none items-center justify-center text-fg">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" />
        </svg>
      </BackLink>
      <h1 className="m-0 min-w-0 break-words font-display text-[28px] font-bold leading-[1.05]">{title}</h1>
    </header>
  )
}
