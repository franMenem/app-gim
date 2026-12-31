import { useRef, useState, type MutableRefObject } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AddRunLink } from '../../components/AddRunLink'
import { BackupReminder } from '../../components/BackupReminder'
import { InstallNotice } from '../../components/InstallNotice'
import { NoRoutine } from '../../components/NoRoutine'
import { RemindersNotice, RemindersToday } from '../../components/RemindersToday'
import { WaterCard } from '../../components/water/WaterCard'
import { WeekPicker } from '../../components/WeekPicker'
import { useRepos } from '../../data/ReposProvider'
import { useActiveTree, useOpenSession, useRoutineSessions, useRoutineWeek, useSessionTree, useStalePending } from '../../data/hooks'
import { lastDoneByDay, nextDayId, weekCompletedAt, type RoutineWeek } from '../../domain/schedule'
import type { RoutineTree } from '../../domain/types'
import { daysSince, formatShortDate, formatWeekday, plural } from '../../lib/format'
import { DOUBLE_TAP_MS } from '../../lib/touch'

const INSTALL_TEXT = 'Instalá la app: Compartir → Agregar a inicio. La primera vez te va a pedir que entres de nuevo; tu historial aparece solo.'

const sectionTitle = 'm-0 font-display text-[15px] font-semibold uppercase tracking-[0.09em] text-muted'

/** "ayer", "el viernes" (within the last week) or "el vie 3 oct". */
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
  // the session in progress is continued in its own routine, even if it is no longer the active one
  const openTree = useSessionTree(open)
  const finished = useRoutineSessions(tree?.routine.id)
  const week = useRoutineWeek(tree)
  const stalePending = useStalePending()
  const starting = useRef(false)
  const weekAnsweredAt = useRef(0)
  const [startError, setStartError] = useState(false)

  if (tree === undefined || open === undefined || openTree === undefined || finished === undefined || week === undefined) {
    return (
      <main className="mx-auto max-w-[480px] px-4 pb-24 pt-6">
        <p aria-busy="true" className="m-0 text-muted">Cargando…</p>
      </main>
    )
  }

  const openDay = open ? openTree?.days.find((d) => d.id === open.dayId) : undefined

  if (tree === null) {
    if (!open) {
      return <NoRoutine top={<InstallNotice>{INSTALL_TEXT}</InstallNotice>} notice={<RemindersNotice />} bottom={<><AddRunLink /><WaterCard more fetchingShown /><RemindersToday /></>} />
    }
    return (
      <main className="mx-auto flex max-w-[480px] flex-col gap-5 px-4 pb-24 pt-6">
        <RemindersNotice />
        {stalePending && <StaleNotice />}
        {openDay ? (
          <FeaturedDay day={openDay} label="Sesión en curso" action="Seguir" onClick={() => navigate(`/dia/${open.dayId}`)} />
        ) : (
          <StrandedSession sessionId={open.id} />
        )}
        <AddRunLink />
        <WaterCard more />
        <RemindersToday />
      </main>
    )
  }

  const { routine, days } = tree
  const lastDone = lastDoneByDay(finished)
  const lastFinishedAt = finished.reduce<string | undefined>((max, s) => (s.finishedAt && (!max || s.finishedAt > max) ? s.finishedAt : max), undefined)
  const suggestedId = nextDayId(tree, finished, week ?? undefined)
  // there is a single card about the week: first find out which one it is, then whether it was already completed
  const completedAt = week && !week.ask && !open ? weekCompletedAt(tree, finished, week.week) : undefined
  const featured = open ? openDay : days.find((d) => d.id === suggestedId)

  async function startDay(dayId: string) {
    // on answering about the week the card goes away and this moves up to its place: a second tap of the same gesture
    // does not count
    if (starting.current || Date.now() - weekAnsweredAt.current < DOUBLE_TAP_MS) return
    starting.current = true
    setStartError(false)
    try {
      const session = await sessions.start(routine.id, dayId)
      navigate(`/dia/${session.dayId}`)
    } catch {
      // another tab or a double tap may have opened the session first: that one is resumed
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

      <RemindersNotice />
      <InstallNotice>{INSTALL_TEXT}</InstallNotice>
      {stalePending && <StaleNotice />}
      <BackupReminder />

      {week?.ask && !open && (
        <WeekQuestion key={`${routine.id}-${week.week}`} routineId={routine.id} shown={week} answeredAt={weekAnsweredAt} />
      )}
      {week && completedAt !== undefined && (
        <WeekDone
          key={`${routine.id}-${week.week}`}
          routineId={routine.id}
          shown={week}
          completedAt={completedAt}
          days={days.filter((d) => d.items.length > 0).length}
          answeredAt={weekAnsweredAt}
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

      <AddRunLink />
      <WaterCard more />

      <RemindersToday />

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

/** There are changes that have gone more than a day without uploading. */
function StaleNotice() {
  return (
    <section aria-label="Cambios sin subir" className="flex flex-col rounded-2xl bg-powerbg px-3.5 pb-1 pt-3.5">
      <p className="m-0 text-[15px] font-semibold text-power">Hay cambios sin subir hace más de un día.</p>
      <Link to="/cuenta" className="flex min-h-11 items-center text-sm font-semibold text-accent underline">Ver Cuenta</Link>
    </section>
  )
}

const weekCard = 'flex flex-col gap-2.5 rounded-2xl border border-accent bg-surface p-4'
const weekPrimary = 'flex min-h-14 items-center justify-center rounded-xl bg-accent px-3 text-center text-[17px] font-bold text-onaccent'

/**
 * Saving the answer to a week card. `answeredAt` is the moment of the last answer: the second tap of a double tap
 * neither answers the card that appears in its place nor starts the day that moves up.
 */
function useWeekAnswer(answeredAt: MutableRefObject<number>) {
  const saving = useRef(false)
  const [failed, setFailed] = useState(false)

  async function answer(save: () => Promise<void>) {
    if (saving.current || Date.now() - answeredAt.current < DOUBLE_TAP_MS) return
    saving.current = true
    setFailed(false)
    answeredAt.current = Date.now()
    try {
      await save()
      answeredAt.current = Date.now()
    } catch {
      answeredAt.current = 0 // nothing changed on screen: it can be retried right away
      setFailed(true)
    } finally {
      saving.current = false
    }
  }

  const problem = failed && <p role="alert" className="m-0 text-sm font-semibold text-warn">No se pudo guardar. Probá de nuevo.</p>
  return { answer, problem }
}

/** The routine has already been trained and does not have a week chosen yet. */
function WeekQuestion({ routineId, shown, answeredAt }: { routineId: string; shown: RoutineWeek; answeredAt: MutableRefObject<number> }) {
  const { routines } = useRepos()
  const [week, setWeek] = useState(shown.week)
  const { answer, problem } = useWeekAnswer(answeredAt)

  return (
    <section aria-label="Qué semana te toca" className={weekCard}>
      <p className="m-0 text-lg font-bold">¿Qué semana de la rutina te toca?</p>
      <div className="flex justify-center">
        <WeekPicker week={week} of={shown.of} onChange={(delta) => setWeek((w) => w + delta)} />
      </div>
      <button type="button" onClick={() => void answer(() => routines.setWeek(routineId, week))} className={weekPrimary}>Listo</button>
      {problem}
    </section>
  )
}

/** All the days were finished: the week only changes if it is answered. */
function WeekDone({ routineId, shown: { week, of }, completedAt, days, answeredAt }: {
  routineId: string
  shown: RoutineWeek
  /** When the session that completed the week finished. */
  completedAt: string
  days: number
  answeredAt: MutableRefObject<number>
}) {
  const { routines } = useRepos()
  const { answer, problem } = useWeekAnswer(answeredAt)
  const last = week >= of
  // the days of this week stop counting; what was trained after completing it stays for the repeat
  const repeat = () => routines.setWeek(routineId, week, completedAt)
  // the number is written, not added onto the stored one: two taps cannot move two weeks
  const advance = () => (last
    ? routines.setWeek(routineId, 1, new Date().toISOString()) // nothing from this cycle counts in the next one
    : routines.setWeek(routineId, week + 1))

  return (
    <section aria-label="Semana completa" className={weekCard}>
      <p className="m-0 text-lg font-bold">
        {days === 1 ? 'Completaste el día' : `Completaste los ${days} días`} de la semana {week}.
      </p>
      {/* in a single-week routine continuing and going back are the same */}
      {of === 1 ? (
        <button type="button" onClick={() => void answer(repeat)} className={weekPrimary}>Empezar otra vez</button>
      ) : (
        <>
          <button type="button" onClick={() => void answer(advance)} className={weekPrimary}>
            {last ? 'Volver a la semana 1' : `Pasar a la semana ${week + 1}`}
          </button>
          <button type="button" onClick={() => void answer(repeat)} className="flex min-h-12 items-center justify-center rounded-xl border border-line px-3 text-center font-semibold">
            Seguir en la {week}
          </button>
        </>
      )}
      {problem}
    </section>
  )
}

/** The featured day: the one that is next, or that of the session in progress. */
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

/**
 * The open session points to a day that is no longer in the routine: there is nowhere to "Seguir", so closing it is
 * offered.
 */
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
