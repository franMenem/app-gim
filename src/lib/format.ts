import { formatAmount } from '../domain/food/numbers'
const SHORT_DATE = new Intl.DateTimeFormat('es-AR', { weekday: 'short', day: 'numeric', month: 'short' })
const WEEKDAY = new Intl.DateTimeFormat('es-AR', { weekday: 'long' })
const TIME = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const DAY_MS = 24 * 60 * 60 * 1000

const NO_DATE = '—'
const toDate = (value: string | Date): Date => (typeof value === 'string' ? new Date(value) : value)
const isValid = (date: Date) => !Number.isNaN(date.getTime())

/** "lun 6 oct": short es-AR date, in local time and without periods. An invalid date is written "—". */
export function formatShortDate(value: string | Date): string {
  const date = toDate(value)
  if (!isValid(date)) return NO_DATE
  const parts = SHORT_DATE.formatToParts(date)
  const pick = (type: string) => (parts.find((p) => p.type === type)?.value ?? '').replace(/\./g, '')
  return `${pick('weekday')} ${pick('day')} ${pick('month')}`
}

/** "viernes": full day of the week in es-AR. */
export function formatWeekday(value: string | Date): string {
  const date = toDate(value)
  return isValid(date) ? WEEKDAY.format(date) : NO_DATE
}

/** Full calendar days between `iso` and `now` (local time); never negative. */
export function daysSince(iso: string, now: Date): number {
  const start = new Date(iso)
  if (!isValid(start)) return 0
  const a = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime()
  const b = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  return Math.max(0, Math.round((b - a) / DAY_MS))
}

/** "hoy", "ayer", "hace 5 días". */
export function formatDaysAgo(days: number): string {
  if (days === 0) return 'hoy'
  if (days === 1) return 'ayer'
  return `hace ${days} días`
}

/** Whole minutes elapsed since `startedAt`; never negative. */
export function minutesSince(startedAt: string, now: Date): number {
  const minutes = Math.floor((now.getTime() - Date.parse(startedAt)) / 60000)
  return Number.isNaN(minutes) ? 0 : Math.max(0, minutes)
}

/** "1 ejercicio" / "24 ejercicios". */
export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

/** "20 s", "3 min", "1 min 30 s". */
export function formatRest(seconds: number): string {
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`
}

/** "4 × 5"; with a single set only the reps ("60 seg c/zona"). */
export function formatDose(sets: number, reps: string): string {
  return sets === 1 ? reps : `${sets} × ${reps}`
}

/** Splits the day's title at the first " · ": "Gym A · Piernas…" → { head: "Gym A", rest: "Piernas…" }. */
export function splitDayTitle(title: string | undefined): { head?: string; rest?: string } {
  if (title === undefined) return {}
  const at = title.indexOf(' · ')
  if (at === -1) return { head: title }
  return { head: title.slice(0, at), rest: title.slice(at + 3) }
}

/** Name suggested on import: without extension, `-` and `_` as spaces and the first letter capitalized. */
export function defaultRoutineName(fileName: string): string {
  const spaced = fileName.replace(/\.[^./\\]+$/, '').replace(/[-_]+/g, ' ').trim()
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

/** "1:47", "0:05", "12:00": minutes and seconds with two digits for the seconds. */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/** "8 sep": short es-AR day and month, without the day of the week. */
export function formatDayMonth(value: string | Date): string {
  const short = formatShortDate(value)
  return short === NO_DATE ? NO_DATE : short.split(' ').slice(1).join(' ')
}

/** "28 dic, 21:40", in local time. */
export function formatDateTime(value: string | Date): string {
  const date = toDate(value)
  return isValid(date) ? `${formatDayMonth(date)}, ${TIME.format(date)}` : NO_DATE
}

/** "8/9": day and month number, for the chart axes. */
export function formatDayMonthNumeric(value: string | Date): string {
  const d = toDate(value)
  if (!isValid(d)) return NO_DATE
  return `${d.getDate()}/${d.getMonth() + 1}`
}

const SHORT_DAYS: Record<string, string> = {
  lunes: 'Lu', martes: 'Ma', miercoles: 'Mi', jueves: 'Ju', viernes: 'Vi', sabado: 'Sá', domingo: 'Do',
}

/** "Lunes" → "Lu" (with or without accent); a name that is not a weekday comes back the same, without extra spaces. */
export function dayLabel(name: string): string {
  const clean = name.trim().replace(/\s+/g, ' ')
  const key = clean.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  return SHORT_DAYS[key] ?? clean
}

/** "9:04", in local time. */
export function formatTime(value: string | Date): string {
  const date = toDate(value)
  return isValid(date) ? `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}` : NO_DATE
}

/** "09:00" → "9:00". */
export const formatTimeOfDay = (timeOfDay: string): string => timeOfDay.replace(/^0/, '')

/** "AAAA-MM-DD" as a local date: `new Date(day)` would take it as UTC. */
export function parseDay(day: string): Date {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year, month - 1, date)
}

export const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

/* Supplement amounts. */

const SINGULAR: Record<string, string> = { cápsulas: 'cápsula', comprimidos: 'comprimido', scoops: 'scoop', gotas: 'gota', sobres: 'sobre' }

/** "5 g", "1 comprimido", "1.500 ml". */
export const formatQuantity = (amount: number, unit: string): string =>
  `${formatAmount(amount)} ${amount === 1 ? SINGULAR[unit] ?? unit : unit}`

/** "9:00, 15:00 y 21:00". */
export function formatTimes(times: string[]): string {
  const all = times.map(formatTimeOfDay)
  const last = all.pop() ?? ''
  return all.length > 0 ? `${all.join(', ')} y ${last}` : last
}

/** For how many days of doses: "menos de un día", "1 día", "3 días". */
export const formatDoseDays = (days: number): string => (days === 0 ? 'menos de un día' : plural(days, 'día', 'días'))

/** The running-low banner. */
export const stockWarning = (name: string, { remaining, days }: { remaining: number; days: number }): string =>
  remaining === 0 ? `No queda nada de ${name}, según la cuenta.` : `Te queda ${name} para ${formatDoseDays(days)}. Comprá más.`
