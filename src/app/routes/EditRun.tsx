/** Log a run (from "Hoy", from a day or from "Carrera") or change it. */
import { useRef, useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { errorText } from '../../components/reminderStyles'
import { ScreenHeader } from '../../components/ScreenHeader'
import { cancelButton, primaryButton, Sheet } from '../../components/Sheet'
import { RunGoneError } from '../../data/dexie/runs'
import { useExerciseNames, useOpenSession, useRuns, useSessionLogs, useSessionTree, useToday } from '../../data/hooks'
import { useRepos } from '../../data/ReposProvider'
import type { ExerciseNames } from '../../domain/aliases'
import { effectiveName } from '../../domain/overrides'
import {
  formatDistance, formatDuration, formatPace, lastRunNamed, MAX_INTERVALS, paceSeconds, preloadFor, preselectedItem, readRun,
  runSummary, runTotals, sameIntervals, type IntervalText, type RunText,
} from '../../domain/run'
import { formatWeight } from '../../domain/text'
import type { Run } from '../../domain/types'
import { optionLabels } from '../../domain/optionLabels'
import { formatShortDate, parseDay, plural } from '../../lib/format'

const NONE = 'none'
const SAVE_FAILED = 'No se pudo guardar la carrera. Probá de nuevo.'
const DELETE_FAILED = 'No se pudo borrar la carrera. Probá de nuevo.'
export const RUN_GONE = 'Esa carrera ya no está.'

const label = 'flex flex-col gap-1.5 text-sm font-semibold text-soft'
const inputClass = 'h-[52px] w-full min-w-0 rounded-xl border border-line2 bg-surface2 px-3.5 text-[17px] font-semibold text-fg'
const outline = 'flex h-12 items-center justify-center rounded-xl border border-line2 text-base font-semibold disabled:opacity-40'

/** The day of the open session, with the names being done and the sets that are left. */
type DayItem = { id: string; name: string; block: string; pending: number }
type OpenDay = { sessionId: string; items: DayItem[] }

export function EditRun() {
  const { id } = useParams()
  const [search] = useSearchParams()
  const fromDay = !id && search.get('de') === 'dia'
  return <Loader key={id ?? String(fromDay)} id={id} fromDay={fromDay} />
}

/** Waits for what is needed to build the form; after that, whatever changes does not erase what was typed. */
function Loader({ id, fromDay }: { id?: string; fromDay: boolean }) {
  const runs = useRuns()
  const names = useExerciseNames()
  const session = useOpenSession()
  const tree = useSessionTree(session)
  const logs = useSessionLogs(session?.id)
  const day = session && tree ? tree.days.find((d) => d.id === session.dayId) : undefined
  const live: OpenDay | undefined = session && day && logs && names
    ? {
      sessionId: session.id,
      items: day.items.map((item) => ({
        id: item.id,
        name: effectiveName(item, session.overrides, names),
        block: item.block,
        pending: item.sets - new Set(logs.filter((l) => l.itemId === item.id && l.setNumber <= item.sets).map((l) => l.setNumber)).size,
      })),
    }
    : undefined

  // what was there on opening: the run being edited and whether it was entered from a day
  const [opened, setOpened] = useState<{ runs: Run[]; day?: OpenDay }>()
  const known = session === null || (tree !== undefined && (!day || live !== undefined))
  if (!opened) {
    if (runs && names && session !== undefined && (!fromDay || known)) setOpened({ runs, day: fromDay ? live : undefined })
    return null
  }
  const run = opened.runs.find((r) => r.id === id)
  if (id && !run) return <Navigate to="/correr" replace state={{ notice: RUN_GONE }} />
  return <Form run={run} opened={opened.day} live={live} runs={runs ?? opened.runs} names={names!} />
}

const toTime = (seconds: number | undefined) => ({
  min: seconds === undefined || seconds < 60 ? '' : String(Math.floor(seconds / 60)),
  sec: seconds === undefined ? '' : String(seconds % 60).padStart(2, '0'),
})
const toRow = ({ distanceMeters, durationSeconds }: { distanceMeters?: number; durationSeconds?: number }): IntervalText =>
  ({ meters: distanceMeters === undefined ? '' : String(distanceMeters), ...toTime(durationSeconds) })
const EMPTY_ROW: IntervalText = { meters: '', min: '', sec: '' }

/** The typed text corresponding to a saved run (or to a new one). Differing intervals are seen one by one. */
function textOf(run?: Run): RunText {
  // an empty list (outside data) opens as if there were no intervals
  const intervals = run?.intervals?.length ? run.intervals : undefined
  const same = intervals !== undefined && sameIntervals(intervals)
  return {
    kind: intervals ? 'intervals' : 'continuous',
    km: run?.distanceMeters === undefined ? '' : formatWeight(run.distanceMeters / 1000),
    ...toTime(run?.durationSeconds),
    count: intervals?.length || 1,
    each: same ? toRow(intervals[0]) : EMPTY_ROW,
    rows: intervals && !same ? intervals.map(toRow) : null,
    rest: run?.restSeconds === undefined ? '' : String(run.restSeconds),
  }
}

type FormProps = { run?: Run; opened?: OpenDay; live?: OpenDay; runs: Run[]; names: ExerciseNames }

function Form({ run, opened, live, runs, names }: FormProps) {
  const repos = useRepos()
  const navigate = useNavigate()
  const location = useLocation()
  const today = useToday()

  // the day is followed while it is the same session; if it disappears, it stays as it was last seen
  const lastDay = useRef(opened)
  if (live && live.sessionId === lastDay.current?.sessionId) lastDay.current = live
  const day = lastDay.current
  const gone = day !== undefined && live?.sessionId !== day.sessionId

  const [choice, setChoice] = useState(() => (day ? preselectedItem(day.items, runs, names) ?? '' : ''))
  const item = day?.items.find((i) => i.id === choice)
  const shownName = run ? names.show(run.name) : ''
  const [name, setName] = useState(shownName)
  const [date, setDate] = useState(run?.day ?? today)
  const [notes, setNotes] = useState(run?.notes ?? '')
  const [text, setText] = useState<RunText>(() => {
    const initial = textOf(run)
    return item ? { ...initial, ...preloadFor(runs, item.name, names) } : initial
  })
  const [problem, setProblem] = useState<string>()
  const [deleting, setDeleting] = useState(false)
  const busy = useRef(false)
  /** If the type, the count, the pause, the distance or the time was already touched, nothing more is prefilled. */
  const touched = useRef(false)

  // the chosen one was deleted from the routine: "Ninguno" remains, with what was typed
  if (choice !== '' && choice !== NONE && !item) setChoice(NONE)

  const asksName = !day || choice === NONE
  const chosenName = item ? item.name : name.trim()

  function edit(change: Partial<RunText>) {
    touched.current = true
    setText((before) => ({ ...before, ...change }))
  }

  /** The type, the count and the pause of the last one with that name. */
  function preload(of: string) {
    if (run || touched.current) return
    setText((before) => ({ ...before, ...preloadFor(runs, of, names), rows: null }))
  }

  function choose(value: string) {
    setChoice(value)
    const chosen = day?.items.find((i) => i.id === value)
    preload(chosen ? chosen.name : value === NONE ? name : '')
  }

  const leave = () => (location.key !== 'default' ? navigate(-1) : navigate('/', { replace: true }))

  async function attempt(action: () => Promise<unknown>, failure: string) {
    if (busy.current) return
    busy.current = true
    setProblem(undefined)
    try {
      await action()
      leave()
    } catch (error) {
      setDeleting(false)
      if (error instanceof RunGoneError) return navigate('/correr', { replace: true, state: { notice: RUN_GONE } })
      setProblem(failure)
      busy.current = false
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (day && choice === '') return setProblem('Elegí el ejercicio.')
    if (chosenName === '') return setProblem('Poné un nombre.')
    if (!day && date === '') return setProblem('Poné una fecha.')
    if (!day && date > today) return setProblem('La fecha no puede ser futura.')
    const read = readRun(text)
    if (read.error !== undefined) return setProblem(read.error)
    const data = {
      day: day ? today : date,
      // without touching the name the stored one is kept, even if the exercise is named differently
      name: run && chosenName === shownName ? run.name : chosenName,
      ...read.measures,
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    }
    void attempt(
      () => (run ? repos.runs.update(run.id, data) : repos.runs.save(data, day && item ? { sessionId: day.sessionId, itemId: item.id } : undefined)),
      SAVE_FAILED,
    )
  }

  const previous = !run && chosenName ? lastRunNamed(runs, chosenName, names) : undefined
  // they come from the most recent to the oldest: each name stays where it was last used
  const used = [...new Map(runs.map((r) => [names.keyOf(r.name), names.show(r.name)])).values()]
  const labels = optionLabels(day?.items ?? [])
  const chosenLabel = item && labels[day!.items.indexOf(item)]
  const { intervals, ...continuous } = readRun(text).measures ?? {}
  const totals = runTotals({ intervals, ...continuous })
  const pace = paceSeconds(totals.distanceMeters, totals.durationSeconds)
  const totalText = [
    [totals.distanceMeters !== undefined && formatDistance(totals.distanceMeters), totals.durationSeconds !== undefined && formatDuration(totals.durationSeconds)]
      .filter(Boolean).join(' en '),
    pace !== undefined && formatPace(pace),
  ].filter(Boolean).join(' · ')

  const rows = text.rows
  const setRow = (index: number, row: IntervalText) => edit({ rows: rows!.map((r, i) => (i === index ? row : r)) })
  const kindButton = (kind: RunText['kind'], shown: string) => (
    <button
      type="button"
      aria-pressed={text.kind === kind}
      onClick={() => edit({ kind })}
      className={`h-12 rounded-xl border text-base font-bold ${text.kind === kind ? 'border-accent bg-accent text-onaccent' : 'border-line2 text-soft'}`}
    >
      {shown}
    </button>
  )

  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-5 px-5 pb-10 pt-6">
      <ScreenHeader title={run ? 'Editar carrera' : 'Anotar carrera'} back="/" backLabel="Volver" pop={location.key !== 'default'} />
      {/* the controls are our own: the browser's would not allow showing the texts */}
      <form noValidate onSubmit={submit} className="flex flex-col gap-5">
        {day && (
          <div className="flex flex-col gap-1.5">
            <label className={label}>
              ¿Qué ejercicio era?
              {/* in WebKit the text of a long name sticks out of the select and widens the page; clipping the select
                  itself does not affect the focus ring */}
              <select value={choice} onChange={(e) => choose(e.target.value)} className={`${inputClass} overflow-hidden`}>
                <option value="" disabled>Elegí uno</option>
                {day.items.map((i, index) => <option key={i.id} value={i.id}>{labels[index].short}</option>)}
                <option value={NONE}>Ninguno</option>
              </select>
            </label>
            {chosenLabel && chosenLabel.short !== chosenLabel.full && (
              <p className="m-0 text-sm [overflow-wrap:anywhere]">{chosenLabel.full}</p>
            )}
            {item && !gone && (
              <p className="m-0 text-sm text-muted">
                {item.pending === 0 ? 'Ya están todas hechas' : `Se ${item.pending === 1 ? 'va' : 'van'} a marcar ${plural(item.pending, 'serie', 'series')}`}
              </p>
            )}
          </div>
        )}

        {asksName && (
          <div className="flex flex-col gap-3">
            <label className={label}>
              Nombre
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => preload(name)} className={inputClass} />
            </label>
            {!day && !run && used.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {used.map((of) => (
                  <button key={of} type="button" onClick={() => { setName(of); preload(of) }} className="min-h-11 rounded-full border border-line2 px-3.5 text-[15px] font-semibold [overflow-wrap:anywhere]">
                    {of}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {!day && (
          <label className={label}>
            Fecha
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${inputClass} appearance-none leading-[normal]`} />
          </label>
        )}

        <div role="group" aria-label="Tipo" className="grid grid-cols-2 gap-2">
          {kindButton('continuous', 'Seguida')}
          {kindButton('intervals', 'Pasadas')}
        </div>

        {text.kind === 'continuous' ? (
          <>
            <label className={label}>
              Distancia (km)
              <input type="text" inputMode="decimal" value={text.km} onChange={(e) => edit({ km: e.target.value })} className={inputClass} />
            </label>
            <div className={label}>
              <span aria-hidden="true">Tiempo</span>
              <TimeFields min={text.min} sec={text.sec} onChange={edit} />
            </div>
          </>
        ) : rows === null ? (
          <>
            <div role="group" aria-label="Cuántas" className="flex items-center gap-3">
              <span className="flex-1 text-sm font-semibold text-soft">Cuántas</span>
              <button type="button" aria-label="Una pasada menos" disabled={text.count <= 1} onClick={() => edit({ count: text.count - 1 })} className={`w-12 ${outline}`}>−</button>
              <span className="w-12 text-center font-display text-[30px] font-bold tabular-nums">{text.count}</span>
              <button type="button" aria-label="Una pasada más" disabled={text.count >= MAX_INTERVALS} onClick={() => edit({ count: text.count + 1 })} className={`w-12 ${outline}`}>+</button>
            </div>
            <label className={label}>
              Cada una (m)
              <input type="text" inputMode="numeric" value={text.each.meters} onChange={(e) => edit({ each: { ...text.each, meters: e.target.value } })} className={inputClass} />
            </label>
            <div className={label}>
              <span aria-hidden="true">En</span>
              <TimeFields min={text.each.min} sec={text.each.sec} onChange={(time) => edit({ each: { ...text.each, ...time } })} />
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-2">
            {rows.map((row, i) => (
              <div key={i} role="group" aria-label={`Pasada ${i + 1}`} className="flex items-center gap-1.5">
                <span className="w-6 flex-none text-sm font-semibold text-muted">{i + 1}</span>
                <span className="flex min-w-0 flex-[1.3] items-center gap-1">
                  <input type="text" inputMode="numeric" aria-label="Metros" value={row.meters} onChange={(e) => setRow(i, { ...row, meters: e.target.value })} className={`${inputClass} !px-2 text-center`} />
                  <span aria-hidden="true" className="text-xs font-medium text-muted">m</span>
                </span>
                <div className="min-w-0 flex-[1.7]">
                  <TimeFields compact min={row.min} sec={row.sec} onChange={(time) => setRow(i, { ...row, ...time })} />
                </div>
                <button type="button" aria-label={`Quitar pasada ${i + 1}`} onClick={() => edit({ rows: rows.filter((_, at) => at !== i) })} className="h-11 w-8 flex-none text-xl text-muted">×</button>
              </div>
            ))}
            <button type="button" disabled={rows.length >= MAX_INTERVALS} onClick={() => edit({ rows: [...rows, EMPTY_ROW] })} className={outline}>+ Agregar pasada</button>
          </div>
        )}

        {text.kind === 'intervals' && (
          <label className={label}>
            Pausa (seg)
            <input type="text" inputMode="numeric" value={text.rest} onChange={(e) => edit({ rest: e.target.value })} className={inputClass} />
          </label>
        )}

        {previous && (
          <p className="m-0 text-sm text-muted">{`La vez pasada (${formatShortDate(parseDay(previous.day))}): ${runSummary(previous)}`}</p>
        )}

        {text.kind === 'intervals' && rows === null && (
          <button type="button" onClick={() => edit({ rows: Array.from({ length: text.count }, () => ({ ...text.each })) })} className="min-h-11 self-start text-sm font-semibold text-accent underline">
            Cambiar una por una
          </button>
        )}

        <label className={label}>
          Nota (opcional)
          <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className={inputClass} />
        </label>

        {text.kind === 'intervals'
          ? totalText && <p className="m-0 font-semibold tabular-nums">{`Total: ${totalText} (sin pausas)`}</p>
          : pace !== undefined && <p className="m-0 font-semibold tabular-nums">{`Ritmo: ${formatPace(pace)}`}</p>}
        {problem && <p role="alert" className={errorText}>{problem}</p>}
        <div className="flex flex-col gap-3">
          <button type="submit" className={primaryButton}>Guardar</button>
          {run && <button type="button" onClick={() => setDeleting(true)} className="h-12 font-semibold text-warn">Borrar</button>}
        </div>
      </form>

      {run && deleting && (
        <Sheet
          label="Borrar carrera"
          title="Borrar carrera"
          description="¿Borrar esta carrera? Las series tildadas quedan como están."
          onClose={() => setDeleting(false)}
          footer={(
            <>
              <button type="button" onClick={() => void attempt(() => repos.runs.remove(run.id), DELETE_FAILED)} className="flex h-14 flex-none items-center justify-center rounded-xl bg-warn text-[17px] font-bold text-ground">
                Sí, borrar
              </button>
              <button type="button" onClick={() => setDeleting(false)} className={cancelButton}>Cancelar</button>
            </>
          )}
        >
          <p className="m-0 font-semibold [overflow-wrap:anywhere]">{`${formatShortDate(parseDay(run.day))} · ${runSummary(run)}`}</p>
        </Sheet>
      )}
    </main>
  )
}

/**
 * Minutes and seconds separately, with a numeric keypad. Minutes allow more than 59. `compact`, in one row: "1 : 45".
 */
function TimeFields({ min, sec, onChange, compact }: { min: string; sec: string; onChange(time: { min?: string; sec?: string }): void; compact?: boolean }) {
  const box = (shown: string, value: string, unit: string, key: 'min' | 'sec') => (
    <span className="flex min-w-0 flex-1 items-center gap-1">
      <input type="text" inputMode="numeric" aria-label={shown} value={value} onChange={(e) => onChange({ [key]: e.target.value })} className={`${inputClass} ${compact ? '!px-2 text-center' : ''}`} />
      {!compact && <span aria-hidden="true" className="text-xs font-medium text-muted">{unit}</span>}
    </span>
  )
  return (
    <div className={`flex items-center ${compact ? 'gap-1' : 'gap-2'}`}>
      {box('Minutos', min, 'min', 'min')}
      {compact && <span aria-hidden="true" className="font-semibold text-muted">:</span>}
      {box('Segundos', sec, 'seg', 'sec')}
    </div>
  )
}
