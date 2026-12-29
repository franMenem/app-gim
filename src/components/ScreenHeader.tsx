import { Link, useNavigate } from 'react-router-dom'

/** Volver y título de las pantallas que se abren desde otra. */
export function ScreenHeader({ title, back, backLabel, pop }: {
  title: string
  back: string
  backLabel: string
  /** `back` es la entrada anterior del historial: se vuelve a ella en vez de sumar otra. Con `false`, se reemplaza. */
  pop?: boolean
}) {
  const navigate = useNavigate()
  return (
    <header className="-ml-2.5 flex items-center gap-1">
      <Link
        to={back}
        replace={pop !== undefined}
        onClick={(e) => {
          if (!pop) return
          e.preventDefault()
          navigate(-1)
        }}
        aria-label={backLabel}
        className="flex h-11 w-11 flex-none items-center justify-center text-fg"
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" />
        </svg>
      </Link>
      <h1 className="m-0 min-w-0 break-words font-display text-[28px] font-bold leading-[1.05]">{title}</h1>
    </header>
  )
}
