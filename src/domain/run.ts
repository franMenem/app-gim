/** Rules for runs: totals, pace, how they are written, what is read from the form and what is prefilled. */
import { formatClock, parseDay, plural } from '../lib/format'
import type { ExerciseNames } from './aliases'
import { localDay } from './reminders'
import { exerciseKey, formatWeight, parseReps, parseWeight } from './text'
import type { Run, RunInterval } from './types'

export const MAX_INTERVALS = 100
/** The largest integer the server stores. */
const MAX_INT = 2 ** 31 - 1

export type RunMeasures = Pick<Run, 'distanceMeters' | 'durationSeconds' | 'intervals' | 'restSeconds'>
export type Totals = RunInterval

/** The sum of a value, only if every interval has it. */
function sumOf(intervals: RunInterval[], pick: (i: RunInterval) => number | undefined): number | undefined {
  return intervals.length > 0 && intervals.every((i) => pick(i) !== undefined) ? intervals.reduce((sum, i) => sum + pick(i)!, 0) : undefined
}

/** Distance and time of the whole run; for intervals, without the pauses. */
export function runTotals({ distanceMeters, durationSeconds, intervals }: RunMeasures): Totals {
  const distance = intervals ? sumOf(intervals, (i) => i.distanceMeters) : distanceMeters
  const duration = intervals ? sumOf(intervals, (i) => i.durationSeconds) : durationSeconds
  return { ...(distance !== undefined ? { distanceMeters: distance } : {}), ...(duration !== undefined ? { durationSeconds: duration } : {}) }
}

/** Seconds per kilometer. */
export function paceSeconds(distanceMeters: number | undefined, durationSeconds: number | undefined): number | undefined {
  return distanceMeters && durationSeconds ? Math.round(durationSeconds / (distanceMeters / 1000)) : undefined
}

export const paceOf = (run: RunMeasures): number | undefined => {
  const { distanceMeters, durationSeconds } = runTotals(run)
  return paceSeconds(distanceMeters, durationSeconds)
}

/**
 * "400 m" or "5,2 km". Meters are integers: in km there are never more than three decimals and they are not trimmed.
 */
export const formatDistance = (meters: number): string => (meters < 1000 ? `${meters} m` : `${formatWeight(meters / 1000)} km`)

/** "31:20" or "1:02:05". */
export function formatDuration(seconds: number): string {
  if (seconds < 3600) return formatClock(seconds)
  return `${Math.floor(seconds / 3600)}:${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

export const formatPace = (secondsPerKm: number): string => `${formatClock(secondsPerKm)} /km`

/** Whether all the intervals are equal in distance and in time. */
export const sameIntervals = (intervals: RunInterval[]): boolean =>
  intervals.every((i) => i.distanceMeters === intervals[0].distanceMeters && i.durationSeconds === intervals[0].durationSeconds)

/** How a run is summarized in the list and in "La vez pasada". */
export function runSummary(run: RunMeasures): string {
  const { distanceMeters, durationSeconds } = runTotals(run)
  const pace = paceSeconds(distanceMeters, durationSeconds)
  const parts: string[] = []
  const { intervals } = run
  if (intervals) {
    const one = intervals[0]?.distanceMeters
    const same = one !== undefined && intervals.every((i) => i.distanceMeters === one)
    // with distance on only some, there is no total and no pace
    parts.push(same ? `${intervals.length} × ${formatDistance(one)}` : plural(intervals.length, 'pasada', 'pasadas'))
    if (!same && distanceMeters !== undefined) parts.push(formatDistance(distanceMeters))
  } else if (distanceMeters !== undefined) {
    parts.push(formatDistance(distanceMeters))
  }
  if (durationSeconds !== undefined) parts.push(formatDuration(durationSeconds))
  if (pace !== undefined) parts.push(formatPace(pace))
  return parts.join(' · ')
}

// ---- what is typed into the form

export type IntervalText = { meters: string; min: string; sec: string }
export type RunText = {
  kind: 'continuous' | 'intervals'
  /** Continuous. */
  km: string; min: string; sec: string
  /** Intervals in summary: `count` times `each`. With `rows` (one by one) they do not count. */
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
  // ",5" is half a kilometer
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
  // no stripping the comma or the colon: "31,5" is not 315
  if (!written.every((t) => /^\d*$/.test(t))) return { error: BAD_TIME }
  const [minutes, seconds] = written.map(Number)
  if (seconds > 59) return { error: BAD_SECONDS }
  return positive(minutes * 60 + seconds, NOT_POSITIVE)
}

/** A distance and a time; empty if neither was entered. */
function readPair(distance: Field, time: Field): { value: RunInterval } | { error: string } {
  if ('error' in distance) return distance
  if ('error' in time) return time
  return { value: { ...(distance.value !== undefined ? { distanceMeters: distance.value } : {}), ...(time.value !== undefined ? { durationSeconds: time.value } : {}) } }
}

const isEmpty = (i: RunInterval) => i.distanceMeters === undefined && i.durationSeconds === undefined

/** What was entered, or the first error there is. What is empty is "not entered". */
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

// ---- the week

export type WeekTotal = { count: number; distanceMeters: number }

/** The Monday of `day`'s week, shifted `weeks` weeks. */
function monday(day: string, weeks = 0): string {
  const date = parseDay(day)
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7) + 7 * weeks)
  return localDay(date)
}

/** `today`'s week and the previous one, Monday to Sunday. */
export function weekTotals(runs: Run[], today: string): { current: WeekTotal; previous: WeekTotal } {
  const between = (from: string, to: string): WeekTotal => {
    const found = runs.filter((r) => r.day >= from && r.day < to)
    return { count: found.length, distanceMeters: found.reduce((sum, r) => sum + (runTotals(r).distanceMeters ?? 0), 0) }
  }
  const start = monday(today)
  return { current: between(start, monday(today, 1)), previous: between(monday(today, -1), start) }
}

/** The kilometers; if there are none, the number of outings. */
export const weekText = ({ count, distanceMeters }: WeekTotal): string =>
  distanceMeters > 0 ? formatDistance(distanceMeters) : plural(count, 'salida', 'salidas')

// ---- what is suggested

/** Most recent first: by day and, on the same day, by when it was logged. */
export const byRecent = (a: Run, b: Run): number => b.day.localeCompare(a.day) || b.createdAt.localeCompare(a.createdAt)

export function lastRunNamed(runs: Run[], name: string, names: ExerciseNames): Run | undefined {
  const key = names.keyOf(name)
  return runs.filter((r) => names.keyOf(r.name) === key).sort(byRecent)[0]
}

export type Preload = { kind: RunText['kind']; count: number; rest: string }

/** The kind, how many intervals and the pause of the last one with that name. Distance and time are left empty. */
export function preloadFor(runs: Run[], name: string, names: ExerciseNames): Preload {
  const last = lastRunNamed(runs, name, names)
  return {
    kind: last?.intervals ? 'intervals' : 'continuous',
    count: last?.intervals?.length || 1,
    rest: last?.restSeconds === undefined ? '' : String(last.restSeconds),
  }
}

const WARM_UP = ['entrada en calor', 'calentamiento']

/** The only exercise of the day, outside the warm-up, that already has runs and whose name is not repeated. */
export function preselectedItem(items: Array<{ id: string; name: string; block: string }>, runs: Run[], names: ExerciseNames): string | undefined {
  const known = new Set(runs.map((r) => names.keyOf(r.name)))
  const found = items.filter((i) => known.has(names.keyOf(i.name)) && !WARM_UP.some((w) => exerciseKey(i.block).startsWith(w)))
  if (found.length !== 1) return undefined
  const key = names.keyOf(found[0].name)
  return items.filter((i) => names.keyOf(i.name) === key).length === 1 ? found[0].id : undefined
}

/** A run does not split times: only an exercise with a single timed set receives the total duration. */
export function setValuesForRun({ sets, reps }: { sets: number; reps: string }, totalSeconds: number | undefined): { durationSeconds?: number } {
  return sets === 1 && totalSeconds !== undefined && parseReps(reps).kind === 'time' ? { durationSeconds: totalSeconds } : {}
}
