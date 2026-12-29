/** Reglas de las carreras: totales, ritmo, cómo se escriben, qué se lee del formulario y qué se precarga. */
import { formatClock, parseDay, plural } from '../lib/format'
import type { ExerciseNames } from './aliases'
import { localDay } from './reminders'
import { exerciseKey, formatWeight, parseReps, parseWeight } from './text'
import type { Run, RunInterval } from './types'

export const MAX_INTERVALS = 100
/** El mayor entero que guarda el servidor. */
const MAX_INT = 2 ** 31 - 1

export type RunMeasures = Pick<Run, 'distanceMeters' | 'durationSeconds' | 'intervals' | 'restSeconds'>
export type Totals = RunInterval

/** La suma de un dato, solo si todas las pasadas lo tienen. */
function sumOf(intervals: RunInterval[], pick: (i: RunInterval) => number | undefined): number | undefined {
  return intervals.length > 0 && intervals.every((i) => pick(i) !== undefined) ? intervals.reduce((sum, i) => sum + pick(i)!, 0) : undefined
}

/** Distancia y tiempo de la carrera entera; en pasadas, sin las pausas. */
export function runTotals({ distanceMeters, durationSeconds, intervals }: RunMeasures): Totals {
  const distance = intervals ? sumOf(intervals, (i) => i.distanceMeters) : distanceMeters
  const duration = intervals ? sumOf(intervals, (i) => i.durationSeconds) : durationSeconds
  return { ...(distance !== undefined ? { distanceMeters: distance } : {}), ...(duration !== undefined ? { durationSeconds: duration } : {}) }
}

/** Segundos por kilómetro. */
export function paceSeconds(distanceMeters: number | undefined, durationSeconds: number | undefined): number | undefined {
  return distanceMeters && durationSeconds ? Math.round(durationSeconds / (distanceMeters / 1000)) : undefined
}

export const paceOf = (run: RunMeasures): number | undefined => {
  const { distanceMeters, durationSeconds } = runTotals(run)
  return paceSeconds(distanceMeters, durationSeconds)
}

/** "400 m" o "5,2 km". Los metros son enteros: en km nunca hay más de tres decimales y no se recortan. */
export const formatDistance = (meters: number): string => (meters < 1000 ? `${meters} m` : `${formatWeight(meters / 1000)} km`)

/** "31:20" o "1:02:05". */
export function formatDuration(seconds: number): string {
  if (seconds < 3600) return formatClock(seconds)
  return `${Math.floor(seconds / 3600)}:${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

export const formatPace = (secondsPerKm: number): string => `${formatClock(secondsPerKm)} /km`

/** Si todas las pasadas son iguales en distancia y en tiempo. */
export const sameIntervals = (intervals: RunInterval[]): boolean =>
  intervals.every((i) => i.distanceMeters === intervals[0].distanceMeters && i.durationSeconds === intervals[0].durationSeconds)

/** Cómo se resume una carrera en la lista y en "La vez pasada". */
export function runSummary(run: RunMeasures): string {
  const { distanceMeters, durationSeconds } = runTotals(run)
  const pace = paceSeconds(distanceMeters, durationSeconds)
  const parts: string[] = []
  const { intervals } = run
  if (intervals) {
    const one = intervals[0]?.distanceMeters
    const same = one !== undefined && intervals.every((i) => i.distanceMeters === one)
    // con la distancia en algunas, no hay total ni ritmo
    parts.push(same ? `${intervals.length} × ${formatDistance(one)}` : plural(intervals.length, 'pasada', 'pasadas'))
    if (!same && distanceMeters !== undefined) parts.push(formatDistance(distanceMeters))
  } else if (distanceMeters !== undefined) {
    parts.push(formatDistance(distanceMeters))
  }
  if (durationSeconds !== undefined) parts.push(formatDuration(durationSeconds))
  if (pace !== undefined) parts.push(formatPace(pace))
  return parts.join(' · ')
}

// ---- lo que se escribe en el formulario

export type IntervalText = { meters: string; min: string; sec: string }
export type RunText = {
  kind: 'continuous' | 'intervals'
  /** Seguida. */
  km: string; min: string; sec: string
  /** Pasadas en resumen: `count` veces `each`. Con `rows` (una por una) no cuentan. */
  count: number; each: IntervalText; rows: IntervalText[] | null
  rest: string
}
export type ReadRun = { measures: RunMeasures; error?: undefined } | { error: string; measures?: undefined }

const NOTHING = 'Poné la distancia o el tiempo.'
const NOT_POSITIVE = 'La distancia y el tiempo tienen que ser mayores que 0.'
const BAD_KM = 'Escribí la distancia con números, por ejemplo 5,2.'
const BAD_METERS = 'Escribí los metros sin puntos ni comas, por ejemplo 400.'
const BAD_SECONDS = 'Los segundos van de 0 a 59.'
const BAD_REST = 'La pausa va en segundos enteros.'
const BAD_TIME = 'Escribí los minutos y los segundos con números enteros, por ejemplo 1 y 45.'

type Field = { value?: number } | { error: string }

function positive(value: number, tooBig: string): Field {
  if (value > MAX_INT) return { error: tooBig }
  return value > 0 ? { value } : { error: NOT_POSITIVE }
}

function readKm(text: string): Field {
  const written = text.trim()
  // ",5" es medio kilómetro
  const km = parseWeight(/^[.,]\d/.test(written) ? `0${written}` : written)
  if (km === undefined) return {}
  return km === 'invalid' ? { error: BAD_KM } : positive(Math.round(km * 1000), BAD_KM)
}

function readMeters(text: string): Field {
  const written = text.trim()
  if (written === '') return {}
  return /^\d+$/.test(written) ? positive(Number(written), BAD_METERS) : { error: BAD_METERS }
}

function readTime(min: string, sec: string): Field {
  const written = [min.trim(), sec.trim()]
  if (written.every((t) => t === '')) return {}
  // nada de sacar la coma o los dos puntos: "31,5" no es 315
  if (!written.every((t) => /^\d*$/.test(t))) return { error: BAD_TIME }
  const [minutes, seconds] = written.map(Number)
  if (seconds > 59) return { error: BAD_SECONDS }
  return positive(minutes * 60 + seconds, NOT_POSITIVE)
}

/** Una distancia y un tiempo; vacío si no se cargó ninguno. */
function readPair(distance: Field, time: Field): { value: RunInterval } | { error: string } {
  if ('error' in distance) return distance
  if ('error' in time) return time
  return { value: { ...(distance.value !== undefined ? { distanceMeters: distance.value } : {}), ...(time.value !== undefined ? { durationSeconds: time.value } : {}) } }
}

const isEmpty = (i: RunInterval) => i.distanceMeters === undefined && i.durationSeconds === undefined

/** Lo cargado, o el primer error que hay. Lo vacío es "no cargado". */
export function readRun(text: RunText): ReadRun {
  if (text.kind === 'continuous') {
    const read = readPair(readKm(text.km), readTime(text.min, text.sec))
    if ('error' in read) return read
    return isEmpty(read.value) ? { error: NOTHING } : { measures: read.value }
  }
  const written = text.rows ?? Array.from({ length: text.count }, () => text.each)
  const intervals: RunInterval[] = []
  for (const row of written) {
    const read = readPair(readMeters(row.meters), readTime(row.min, row.sec))
    if ('error' in read) return read
    intervals.push(read.value)
  }
  if (intervals.length === 0 || intervals.some(isEmpty)) return { error: NOTHING }
  const rest = text.rest.trim()
  if (rest === '') return { measures: { intervals } }
  if (!/^\d+$/.test(rest) || Number(rest) > MAX_INT) return { error: BAD_REST }
  return { measures: { intervals, restSeconds: Number(rest) } }
}

// ---- la semana

export type WeekTotal = { count: number; distanceMeters: number }

/** El lunes de la semana de `day`, corrido `weeks` semanas. */
function monday(day: string, weeks = 0): string {
  const date = parseDay(day)
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7) + 7 * weeks)
  return localDay(date)
}

/** La semana de `today` y la anterior, de lunes a domingo. */
export function weekTotals(runs: Run[], today: string): { current: WeekTotal; previous: WeekTotal } {
  const between = (from: string, to: string): WeekTotal => {
    const found = runs.filter((r) => r.day >= from && r.day < to)
    return { count: found.length, distanceMeters: found.reduce((sum, r) => sum + (runTotals(r).distanceMeters ?? 0), 0) }
  }
  const start = monday(today)
  return { current: between(start, monday(today, 1)), previous: between(monday(today, -1), start) }
}

/** Los kilómetros; si no hay, la cantidad de salidas. */
export const weekText = ({ count, distanceMeters }: WeekTotal): string =>
  distanceMeters > 0 ? formatDistance(distanceMeters) : plural(count, 'salida', 'salidas')

// ---- lo que se propone

/** La más reciente primero: por día y, el mismo día, por cuándo se anotó. */
export const byRecent = (a: Run, b: Run): number => b.day.localeCompare(a.day) || b.createdAt.localeCompare(a.createdAt)

export function lastRunNamed(runs: Run[], name: string, names: ExerciseNames): Run | undefined {
  const key = names.keyOf(name)
  return runs.filter((r) => names.keyOf(r.name) === key).sort(byRecent)[0]
}

export type Preload = { kind: RunText['kind']; count: number; rest: string }

/** El tipo, cuántas pasadas y la pausa de la última con ese nombre. Distancia y tiempo quedan vacíos. */
export function preloadFor(runs: Run[], name: string, names: ExerciseNames): Preload {
  const last = lastRunNamed(runs, name, names)
  return {
    kind: last?.intervals ? 'intervals' : 'continuous',
    count: last?.intervals?.length || 1,
    rest: last?.restSeconds === undefined ? '' : String(last.restSeconds),
  }
}

const WARM_UP = ['entrada en calor', 'calentamiento']

/** El único ejercicio del día, fuera de la entrada en calor, que ya tiene carreras y cuyo nombre no se repite. */
export function preselectedItem(items: Array<{ id: string; name: string; block: string }>, runs: Run[], names: ExerciseNames): string | undefined {
  const known = new Set(runs.map((r) => names.keyOf(r.name)))
  const found = items.filter((i) => known.has(names.keyOf(i.name)) && !WARM_UP.some((w) => exerciseKey(i.block).startsWith(w)))
  if (found.length !== 1) return undefined
  const key = names.keyOf(found[0].name)
  return items.filter((i) => names.keyOf(i.name) === key).length === 1 ? found[0].id : undefined
}

/** La carrera no reparte tiempos: solo un ejercicio de una sola serie por tiempo recibe la duración total. */
export function setValuesForRun({ sets, reps }: { sets: number; reps: string }, totalSeconds: number | undefined): { durationSeconds?: number } {
  return sets === 1 && totalSeconds !== undefined && parseReps(reps).kind === 'time' ? { durationSeconds: totalSeconds } : {}
}
