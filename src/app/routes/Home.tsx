import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { BackupReminder } from '../../components/BackupReminder'
import { InstallNotice } from '../../components/InstallNotice'
import { NoRoutine } from '../../components/NoRoutine'
import { useRepos } from '../../data/ReposProvider'
import { useActiveTree, useFinishedSessions, useMetaValue, useOpenSession, useSessionTree, useStalePending } from '../../data/hooks'
import { lastDoneByDay, planWeek, suggestedDayId } from '../../domain/schedule'
import type { RoutineTree } from '../../domain/types'
import { daysSince, formatShortDate, formatWeekday, plural } from '../../lib/format'
import { applyPendingUpdate, PENDING_UPDATE_KEY } from '../../lib/pwa'

const sectionTitle = 'm-0 font-display text-[15px] font-semibold uppercase tracking-[0.09em] text-muted'

/** "ayer", "el viernes" (dentro de la última semana) o "el vie 3 oct". */
function lastWorkoutText(finishedAt: string, now: Date): string {
  const days = daysSince(finishedAt, now)
  if (days === 0) return 'hoy'
  if (days === 1) return 'ayer'
  return days <= 6 ? `el ${formatWeekday(finishedAt)}` : `el ${formatShortDate(finishedAt)}`
}

export function Home() {
  const { sessions, meta } = useRepos()
  const navigate = useNavigate()
  const tree = useActiveTree()
  const open = useOpenSession()
  // la sesión en curso se sigue en su propia rutina, aunque ya no sea la activa
  const openTree = useSessionTree(open)
  const finished = useFinishedSessions(tree?.routine.id)
  const pendingUpdate = useMetaValue(PENDING_UPDATE_KEY)
  const stalePending = useStalePending()
  const starting = useRef(false)
  const updateChecked = useRef(false)
  const [startError, setStartError] = useState(false)

  // Una versión nueva de la app se aplica al abrir Inicio, y solo si no hay una sesión abierta.
  useEffect(() => {
    if (updateChecked.current || pendingUpdate === undefined || open === undefined) return
    updateChecked.current = true
    if (pendingUpdate !== null && open === null) void applyPendingUpdate(meta)
  }, [pendingUpdate, open, meta])

  if (tree === undefined || open === undefined || openTree === undefined || finished === undefined) {
    return (
      <main className="mx-auto max-w-[480px] px-4 pb-24 pt-6">
        <p aria-busy="true" className="m-0 text-muted">Cargando…</p>
      </main>
    )
  }

  const openDay = open ? openTree?.days.find((d) => d.id === open.dayId) : undefined

  if (tree === null) {
    if (!open) return <NoRoutine top={<InstallNotice />} />
    return (
      <main className="mx-auto flex max-w-[480px] flex-col gap-5 px-4 pb-24 pt-6">
        {stalePending && <StaleNotice />}
        {openDay ? (
          <FeaturedDay day={openDay} label="Sesión en curso" action="Seguir" onClick={() => navigate(`/dia/${open.dayId}`)} />
        ) : (
          <StrandedSession sessionId={open.id} />
        )}
      </main>
    )
  }

  const { routine, days } = tree
  const week = planWeek(routine, new Date())
  const lastDone = lastDoneByDay(finished)
  const lastFinishedAt = finished.reduce<string | undefined>((max, s) => (s.finishedAt && (!max || s.finishedAt > max) ? s.finishedAt : max), undefined)
  const suggestedId = suggestedDayId(days, finished)
  const featured = open ? openDay : days.find((d) => d.id === suggestedId)

  async function startDay(dayId: string) {
    if (starting.current) return
    starting.current = true
    setStartError(false)
    try {
      const session = await sessions.start(routine.id, dayId)
      navigate(`/dia/${session.dayId}`)
    } catch {
      // otra pestaña o un toque doble pudo abrir la sesión primero: se retoma esa
      const existing = await sessions.getOpen()
      if (existing) navigate(`/dia/${existing.dayId}`)
      else setStartError(true)
    } finally {
      starting.current = false
    }
  }

  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-5 px-4 pb-24 pt-6">
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="font-display text-sm font-semibold uppercase tracking-[0.08em] text-accent">
            {week ? `Rutina activa · Semana ${week.week} de ${week.of}` : 'Rutina activa'}
          </span>
          <h1 className="m-0 font-display text-[30px] font-bold leading-[1.05]">{routine.name}</h1>
        </div>
        <Link
          to="/rutinas"
          aria-label="Cambiar de rutina"
          className="flex h-11 w-11 flex-none items-center justify-center rounded-xl border border-line bg-surface text-fg"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 7h6l2 2h10v10H3z" />
          </svg>
        </Link>
      </header>

      <InstallNotice />
      {stalePending && <StaleNotice />}
      <BackupReminder />

      {featured && (
        <FeaturedDay
          day={featured}
          label={open ? 'Sesión en curso' : 'Te toca'}
          detail={!open && lastFinishedAt ? `el último fue ${lastWorkoutText(lastFinishedAt, new Date())}` : undefined}
          action={open ? 'Seguir' : 'Empezar'}
          onClick={() => (open ? navigate(`/dia/${open.dayId}`) : startDay(featured.id))}
          error={startError ? 'No se pudo abrir la sesión. Probá de nuevo.' : undefined}
        />
      )}

      {open && !openDay && <StrandedSession sessionId={open.id} />}

      <section className="flex flex-col gap-2">
        <h2 className={sectionTitle}>O elegí otro día</h2>
        {open && <p className="m-0 text-sm text-muted">Terminá la sesión en curso para elegir otro día.</p>}
        <ul aria-label="Días de la rutina" className="m-0 flex list-none flex-col rounded-2xl border border-line bg-surface p-0">
          {days.map((day, i) => {
            const done = lastDone[day.id]
            const isSuggested = !open && day.id === suggestedId
            return (
              <li key={day.id} className={i > 0 ? 'border-t border-line' : ''}>
                <button
                  type="button"
                  disabled={open !== null && day.id !== open.dayId}
                  onClick={() => (open ? navigate(`/dia/${open.dayId}`) : startDay(day.id))}
                  className="flex min-h-16 w-full items-center gap-3 px-3.5 py-2.5 text-left disabled:opacity-40"
                >
                  <span className="w-11 font-display text-xl font-bold">{day.name.slice(0, 3)}</span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="font-semibold">{day.title ?? day.name}</span>
                    <span className="text-sm text-muted">{plural(day.items.length, 'ejercicio', 'ejercicios')}</span>
                  </span>
                  {isSuggested ? (
                    <span className="text-[13px] font-semibold text-accent">Sugerido</span>
                  ) : (
                    <span className="text-[13px] text-muted">{done ? formatShortDate(done) : 'Sin hacer'}</span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      </section>
    </main>
  )
}

/** Hay cambios que llevan más de un día sin llegar a la nube. */
function StaleNotice() {
  return (
    <section aria-label="Cambios sin subir" className="flex flex-col rounded-2xl bg-powerbg px-3.5 pb-1 pt-3.5">
      <p className="m-0 text-[15px] font-semibold text-power">Hay cambios sin subir hace más de un día.</p>
      <Link to="/rutinas" className="flex min-h-11 items-center text-sm font-semibold text-accent underline">Ver la nube</Link>
    </section>
  )
}

/** El día destacado: el que toca, o el de la sesión en curso. */
function FeaturedDay({ day, label, detail, action, onClick, error }: {
  day: RoutineTree['days'][number]
  label: string
  detail?: string
  action: 'Seguir' | 'Empezar'
  onClick: () => void
  error?: string
}) {
  return (
    <section className="flex flex-col gap-3.5 rounded-2xl border border-line bg-surface p-[18px]">
      <div className="flex flex-col gap-0.5">
        <span className="text-sm text-muted">{label}</span>
        <h2 className="m-0 font-display text-[40px] font-bold leading-none">{day.name}</h2>
        {day.title && <span className="font-semibold">{day.title}</span>}
        <span className="text-sm text-muted">
          {plural(day.items.length, 'ejercicio', 'ejercicios')}
          {detail && ` · ${detail}`}
        </span>
      </div>
      <button type="button" onClick={onClick} className="flex h-14 items-center justify-center gap-2.5 rounded-xl bg-accent text-lg font-bold text-onaccent">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5l11 7-11 7z" /></svg>
        {action} {day.name.toLowerCase()}
      </button>
      {error && <p role="alert" className="m-0 text-sm text-warn">{error}</p>}
    </section>
  )
}

/** La sesión abierta apunta a un día que ya no está en la rutina: no hay a dónde "Seguir", así que se ofrece cerrarla. */
function StrandedSession({ sessionId }: { sessionId: string }) {
  const { sessions, meta } = useRepos()
  const [failed, setFailed] = useState(false)
  const closing = useRef(false)

  async function close() {
    if (closing.current) return
    closing.current = true
    setFailed(false)
    try {
      await sessions.finish(sessionId, {})
      await Promise.all([meta.set('restEndAt', undefined), meta.set('restFor', undefined)])
    } catch {
      setFailed(true)
    } finally {
      closing.current = false
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-powerbg p-4">
      <p className="m-0 font-semibold text-power">La sesión abierta ya no tiene su día en la rutina</p>
      <button type="button" onClick={() => void close()} className="flex h-14 items-center justify-center rounded-xl bg-accent text-lg font-bold text-onaccent">
        Cerrar esta sesión
      </button>
      {failed && <p role="alert" className="m-0 text-sm text-warn">No se pudo cerrar la sesión. Probá de nuevo.</p>}
    </section>
  )
}
