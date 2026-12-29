import { formatAmount } from '../domain/food/numbers'
const SHORT_DATE = new Intl.DateTimeFormat('es-AR', { weekday: 'short', day: 'numeric', month: 'short' })
const WEEKDAY = new Intl.DateTimeFormat('es-AR', { weekday: 'long' })
const TIME = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const DAY_MS = 24 * 60 * 60 * 1000

const NO_DATE = '—'
const toDate = (value: string | Date): Date => (typeof value === 'string' ? new Date(value) : value)
const isValid = (date: Date) => !Number.isNaN(date.getTime())

/** "lun 6 oct": fecha corta es-AR, en hora local y sin puntos. Una fecha inválida se escribe "—". */
export function formatShortDate(value: string | Date): string {
  const date = toDate(value)
  if (!isValid(date)) return NO_DATE
  const parts = SHORT_DATE.formatToParts(date)
  const pick = (type: string) => (parts.find((p) => p.type === type)?.value ?? '').replace(/\./g, '')
  return `${pick('weekday')} ${pick('day')} ${pick('month')}`
}

/** "viernes": día de la semana completo en es-AR. */
export function formatWeekday(value: string | Date): string {
  const date = toDate(value)
  return isValid(date) ? WEEKDAY.format(date) : NO_DATE
}

/** Días calendario completos entre `iso` y `now` (hora local); nunca negativo. */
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

/** Minutos enteros transcurridos desde `startedAt`; nunca negativo. */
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

/** "4 × 5"; con una sola serie solo las repeticiones ("60 seg c/zona"). */
export function formatDose(sets: number, reps: string): string {
  return sets === 1 ? reps : `${sets} × ${reps}`
}

/** Parte el título del día en el primer " · ": "Gym A · Piernas…" → { head: "Gym A", rest: "Piernas…" }. */
export function splitDayTitle(title: string | undefined): { head?: string; rest?: string } {
  if (title === undefined) return {}
  const at = title.indexOf(' · ')
  if (at === -1) return { head: title }
  return { head: title.slice(0, at), rest: title.slice(at + 3) }
}

/** Nombre propuesto al importar: sin extensión, `-` y `_` como espacios y primera letra en mayúscula. */
export function defaultRoutineName(fileName: string): string {
  const spaced = fileName.replace(/\.[^./\\]+$/, '').replace(/[-_]+/g, ' ').trim()
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

/** "1:47", "0:05", "12:00": minutos y segundos con dos cifras para los segundos. */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/** "8 sep": día y mes cortos es-AR, sin día de la semana. */
export function formatDayMonth(value: string | Date): string {
  const short = formatShortDate(value)
  return short === NO_DATE ? NO_DATE : short.split(' ').slice(1).join(' ')
}

/** "28 dic, 21:40", en hora local. */
export function formatDateTime(value: string | Date): string {
  const date = toDate(value)
  return isValid(date) ? `${formatDayMonth(date)}, ${TIME.format(date)}` : NO_DATE
}

/** "8/9": día y número de mes, para los ejes de los gráficos. */
export function formatDayMonthNumeric(value: string | Date): string {
  const d = toDate(value)
  if (!isValid(d)) return NO_DATE
  return `${d.getDate()}/${d.getMonth() + 1}`
}

const SHORT_DAYS: Record<string, string> = {
  lunes: 'Lu', martes: 'Ma', miercoles: 'Mi', jueves: 'Ju', viernes: 'Vi', sabado: 'Sá', domingo: 'Do',
}

/** "Lunes" → "Lu" (con o sin tilde); un nombre que no es un día de la semana vuelve igual, sin espacios de más. */
export function dayLabel(name: string): string {
  const clean = name.trim().replace(/\s+/g, ' ')
  const key = clean.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  return SHORT_DAYS[key] ?? clean
}

/** "9:04", en hora local. */
export function formatTime(value: string | Date): string {
  const date = toDate(value)
  return isValid(date) ? `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}` : NO_DATE
}

/** "09:00" → "9:00". */
export const formatTimeOfDay = (timeOfDay: string): string => timeOfDay.replace(/^0/, '')

/** "AAAA-MM-DD" como fecha local: `new Date(day)` la tomaría en UTC. */
export function parseDay(day: string): Date {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year, month - 1, date)
}

export const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

/* Cantidades de suplementos. */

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

/** Para cuántos días de toma: "menos de un día", "1 día", "3 días". */
export const formatDoseDays = (days: number): string => (days === 0 ? 'menos de un día' : plural(days, 'día', 'días'))

/** El cartel de queda poco. */
export const stockWarning = (name: string, { remaining, days }: { remaining: number; days: number }): string =>
  remaining === 0 ? `No queda nada de ${name}, según la cuenta.` : `Te queda ${name} para ${formatDoseDays(days)}. Comprá más.`
