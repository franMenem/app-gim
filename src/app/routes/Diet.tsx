import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Confirm, DietEditor, type Hold } from '../../components/food/DietEditor'
import { DietPending } from '../../components/food/DietPending'
import { FoodPage } from '../../components/food/FoodPage'
import { dietButton } from '../../components/food/WriteBox'
import { NotFetchedNotice } from '../../components/NotFetchedNotice'
import { ScreenHeader } from '../../components/ScreenHeader'
import { primaryButton } from '../../components/Sheet'
import { useDietDays, useDietSync } from '../../data/dietHooks'
import { useEntriesBetween, useMarksBetween } from '../../data/foodHooks'
import { useToday } from '../../data/hooks'
import { useRepos } from '../../data/ReposProvider'
import { fromNoted, hasFood } from '../../domain/food/diet'
import { addDays, toDate } from '../../domain/food/days'
import { weekdaysText } from '../../domain/food/weekdays'
import type { DietDay } from '../../domain/types'
import { formatShortDate, plural } from '../../lib/format'
import { DIET_NOTES_PATH, dietDayPath, nextStep, stepsBack } from '../foodPaths'
import { useDietAction, useOnce } from '../useDietAction'

/** Cuántos días con algo anotado se ofrecen para armar la dieta, y hasta dónde se busca. */
const NOTED_DAYS = 14
const LOOK_BACK = 90

export function NotesLink() {
  return (
    <Link to={DIET_NOTES_PATH} state={nextStep(null)} className="flex min-h-11 items-center justify-between rounded-2xl border border-line bg-surface px-3.5 font-semibold text-fg">
      Pautas<span aria-hidden="true" className="text-muted">›</span>
    </Link>
  )
}

export function Diet() {
  const days = useDietDays()
  const sync = useDietSync()
  const { state } = useLocation()
  const pop = stepsBack(state) > 0
  // campos abiertos: una segunda dieta que llega mientras se escribe no cambia la pantalla hasta que se cierran
  const [held, setHeld] = useState(0)
  const hold = useCallback(() => {
    setHeld((n) => n + 1)
    return () => setHeld((n) => n - 1)
  }, [])
  const header = <ScreenHeader title="Tu dieta" back="/comida" backLabel="Volver a Comida" pop={pop} />

  if (!days || !sync || sync === 'waiting') {
    return <FoodPage>{header}<NotesLink /><DietPending loading={!days || !sync} /></FoodPage>
  }

  return (
    <FoodPage>
      {header}
      {sync === 'failed' && <NotFetchedNotice />}
      {days.length >= 2 && held === 0 ? <DayList days={days} /> : <Single day={days[0]} onWriting={hold} />}
    </FoodPage>
  )
}

/** El caso normal: un solo tipo de día, sin nombre ni días. */
function Single({ day, onWriting }: { day?: DietDay; onWriting: Hold }) {
  const { diet } = useRepos()
  const navigate = useNavigate()
  const { state, pathname } = useLocation()
  const { failure, run } = useDietAction()
  const [noted, setNoted] = useState(false)
  const once = useOnce()
  const filled = day !== undefined && hasFood([day])
  const writing = filled || Boolean((state as { escribir?: boolean } | null)?.escribir)
  const keep = () => navigate(pathname, { replace: true, state: { ...(state as object | null), escribir: true } })
  // una vez que hubo alimentos, sacar el último no vuelve a la pantalla vacía
  useEffect(() => {
    if (filled && !(state as { escribir?: boolean } | null)?.escribir) keep()
  }, [filled])

  if (noted) return <FromNoted dietId={day?.id ?? 'new'} onDone={() => { setNoted(false); keep() }} onCancel={() => setNoted(false)} />

  if (!writing) {
    return (
      <>
        <p className="m-0 text-muted">Cargá lo que comés según tu dieta para verlo al anotar. La app no arma dietas ni da indicaciones.</p>
        <button type="button" onClick={keep} className={primaryButton}>Escribir tu dieta</button>
        <button type="button" onClick={() => setNoted(true)} className={`${dietButton} flex-none`}>Usar lo que anoté</button>
        <NotesLink />
      </>
    )
  }

  return (
    <>
      <NotesLink />
      <DietEditor day={day} onWriting={onWriting} />
      {day && (
        <>
          <button
            type="button"
            onClick={() => once(() => run(async () => {
              const id = await diet.create()
              navigate(dietDayPath(id), { state: nextStep(null) })
            }))}
            className={`${dietButton} flex-none`}
          >
            Agregar otra dieta para ciertos días
          </button>
          <Confirm label="Borrar la dieta" confirm="Tocá otra vez para borrar" onConfirm={() => void run(async () => {
            await diet.remove(day.id)
            // borrada a propósito: vuelve la pantalla vacía
            navigate(pathname, { replace: true, state: { ...(state as object | null), escribir: false } })
          })} />
        </>
      )}
      {failure && <p role="alert" className="m-0 text-sm font-semibold text-warn">{failure}</p>}
    </>
  )
}

function DayList({ days }: { days: DietDay[] }) {
  const { diet } = useRepos()
  const navigate = useNavigate()
  const { failure, run } = useDietAction()
  const once = useOnce()
  return (
    <>
      <NotesLink />
      <ul className="m-0 flex list-none flex-col overflow-hidden rounded-2xl border border-line bg-surface p-0">
        {days.map((day) => (
          <li key={day.id} className="border-t border-line first:border-t-0">
            <Link to={dietDayPath(day.id)} state={nextStep(null)} className="flex min-h-14 items-center gap-3 px-3.5 py-2 text-fg">
              <span className="min-w-0 flex-1 break-words font-semibold">{day.name}</span>
              <span className="flex-none text-sm text-muted">{weekdaysText(day.weekdays) || 'cuando no hay otra'}</span>
              <span aria-hidden="true" className="flex-none text-muted">›</span>
            </Link>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => once(() => run(async () => {
          const id = await diet.create()
          navigate(dietDayPath(id), { state: nextStep(null) })
        }))}
        className={`${dietButton} flex-none`}
      >
        Agregar otra
      </button>
      {failure && <p role="alert" className="m-0 text-sm font-semibold text-warn">{failure}</p>}
    </>
  )
}

/** "Usar lo que anoté": cada comida del día elegido queda como una opción. No toca lo anotado. */
function FromNoted({ dietId, onDone, onCancel }: { dietId: string; onDone(): void; onCancel(): void }) {
  const { diet } = useRepos()
  const today = useToday()
  const from = addDays(today, 1 - LOOK_BACK)
  const entries = useEntriesBetween(from, today)
  const marks = useMarksBetween(from, today)
  const { failure, run } = useDietAction()
  const once = useOnce()

  const found = entries && marks && [...new Set([...entries, ...marks].map((n) => n.day))]
    .sort()
    .reverse()
    .map((day) => ({ day, meals: fromNoted(entries.filter((e) => e.day === day), marks.filter((m) => m.day === day)) }))
    .filter(({ meals }) => Object.keys(meals).length > 0)
    .slice(0, NOTED_DAYS)

  return (
    <>
      <p className="m-0 text-muted">Elegí un día: cada comida queda como una opción.</p>
      {!found ? (
        <p aria-busy="true" className="m-0 text-muted">Cargando…</p>
      ) : found.length === 0 ? (
        <p className="m-0 text-muted">Todavía no anotaste nada.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {found.map(({ day, meals }) => (
            <li key={day}>
              <button
                type="button"
                onClick={() => once(() => run(async () => {
                  await diet.addMeals(dietId, meals)
                  onDone()
                }))}
                className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3.5 text-left text-fg"
              >
                <span className="font-semibold">{formatShortDate(toDate(day))}</span>
                <span className="text-sm text-muted">
                  {plural(Object.values(meals).reduce((n, options) => n + options![0].items.length, 0), 'alimento', 'alimentos')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {failure && <p role="alert" className="m-0 text-sm font-semibold text-warn">{failure}</p>}
      <button type="button" onClick={onCancel} className="h-12 font-semibold text-soft">Cancelar</button>
    </>
  )
}
