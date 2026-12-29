import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { BackupReminder } from '../../components/BackupReminder'
import { InstallNotice } from '../../components/InstallNotice'
import { NoRoutine } from '../../components/NoRoutine'
import { useRepos } from '../../data/ReposProvider'
import { useActiveTree, useFinishedSessions, useOpenSession, useSessionTree, useStalePending } from '../../data/hooks'
import { lastDoneByDay, routineWeek, suggestedDayId, weekDone } from '../../domain/schedule'
import type { RoutineTree } from '../../domain/types'
import { daysSince, formatShortDate, formatWeekday, plural } from '../../lib/format'
import { DOUBLE_TAP_MS } from '../../lib/touch'

const INSTALL_TEXT = 'Instalá la app: Compartir → Agregar a inicio. La primera vez te va a pedir que entres de nuevo; tu historial aparece solo.'

const sectionTitle = 'm-0 font-display text-[15px] font-semibold uppercase tracking-[0.09em] text-muted'

/** "ayer", "el viernes" (dentro de la última semana) o "el vie 3 oct". */
function lastWorkoutText(finishedAt: string, now: Date): string {
  const days = daysSince(finishedAt, now)
  if (days === 0) return 'hoy'
  if (days === 1) return 'ayer'
  return days <= 6 ? `el ${formatWeekday(finishedAt)}` : `el ${formatShortDate(finishedAt)}`
}

export function Home() {
  const { sessions } = useRepos()
  const navigate = useNavigate()
  const tree = useActiveTree()
  const open = useOpenSession()
  // la sesión en curso se sigue en su propia rutina, aunque ya no sea la activa
  const openTree = useSessionTree(open)
  const finished = useFinishedSessions(tree?.routine.id)
  const stalePending = useStalePending()
  const starting = useRef(false)
  const weekAnsweredAt = useRef(0)
  const [startError, setStartError] = useState(false)

  if (tree === undefined || open === undefined || openTree === undefined || finished === undefined) {
    return (
      <main className="mx-auto max-w-[480px] px-4 pb-24 pt-6">
        <p aria-busy="true" className="m-0 text-muted">Cargando…</p>
      </main>
    )
  }

  const openDay = open ? openTree?.days.find((d) => d.id === open.dayId) : undefined

  if (tree === null) {
    if (!open) return <NoRoutine top={<InstallNotice>{INSTALL_TEXT}</InstallNotice>} />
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
  const week = routineWeek(tree)
  const lastDone = lastDoneByDay(finished)
  const lastFinishedAt = finished.reduce<string | undefined>((max, s) => (s.finishedAt && (!max || s.finishedAt > max) ? s.finishedAt : max), undefined)
  const suggestedId = suggestedDayId(days, finished)
  const featured = open ? openDay : days.find((d) => d.id === suggestedId)

  async function startDay(dayId: string) {
    // al contestar sobre la semana la tarjeta se va y esto sube a su lugar: un segundo toque del mismo gesto no cuenta
    if (starting.current || Date.now() - weekAnsweredAt.current < DOUBLE_TAP_MS) return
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

      <InstallNotice>{INSTALL_TEXT}</InstallNotice>
      {stalePending && <StaleNotice />}
      <BackupReminder />

      {week && !open && weekDone(tree, finished) && (
        <WeekDone
          key={`${routine.id}-${week.week}`}
          routineId={routine.id}
          {...week}
          days={days.filter((d) => d.items.length > 0).length}
          onAnswer={() => { weekAnsweredAt.current = Date.now() }}
        />
      )}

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

/** Hay cambios que llevan más de un día sin subir. */
function StaleNotice() {
  return (
    <section aria-label="Cambios sin subir" className="flex flex-col rounded-2xl bg-powerbg px-3.5 pb-1 pt-3.5">
      <p className="m-0 text-[15px] font-semibold text-power">Hay cambios sin subir hace más de un día.</p>
      <Link to="/cuenta" className="flex min-h-11 items-center text-sm font-semibold text-accent underline">Ver Cuenta</Link>
    </section>
  )
}

/** Se terminaron todos los días: la semana solo cambia si se contesta. */
function WeekDone({ routineId, week, of, days, onAnswer }: { routineId: string; week: number; of: number; days: number; onAnswer: () => void }) {
  const { routines } = useRepos()
  const saving = useRef(false)
  const [failed, setFailed] = useState(false)
  const last = week >= of
  // el número va escrito, no se suma sobre lo guardado: dos toques no pueden pasar dos semanas
  const following = last ? 1 : week + 1

  async function answer(chosen: number) {
    if (saving.current) return
    saving.current = true
    setFailed(false)
    onAnswer()
    try {
      await routines.setWeek(routineId, chosen)
      onAnswer()
    } catch {
      setFailed(true)
    } finally {
      saving.current = false
    }
  }

  return (
    <section aria-label="Semana completa" className="flex flex-col gap-2.5 rounded-2xl border border-accent bg-surface p-4">
      <p className="m-0 text-lg font-bold">
        {days === 1 ? 'Completaste el día' : `Completaste los ${days} días`} de la semana {week}{last ? ', la última de la rutina' : ''}.
      </p>
      <button type="button" onClick={() => void answer(following)} className="flex min-h-14 items-center justify-center rounded-xl bg-accent px-3 text-center text-[17px] font-bold text-onaccent">
        {last ? 'Volver a la semana 1' : `Pasar a la semana ${following}`}
      </button>
      {/* en una rutina de una sola semana seguir y volver son lo mismo */}
      {of > 1 && (
        <button type="button" onClick={() => void answer(week)} className="flex min-h-12 items-center justify-center rounded-xl border border-line px-3 text-center font-semibold">
          Seguir en la {week}
        </button>
      )}
      {failed && <p role="alert" className="m-0 text-sm font-semibold text-warn">No se pudo guardar. Probá de nuevo.</p>}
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
