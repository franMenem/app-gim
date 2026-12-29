/** Avisos y suplementos: validar y calcular, sin base ni pantallas. */
import type { Reminder, ReminderLog } from './types'

const NAME_MAX = 80
/** Lo que el servidor cuenta como espacio (`str.strip()` de Python), que no es lo mismo que `trim()`. */
const BLANK = /^[\t-\r\x1c- \x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]*$/
/** Postgres no guarda el carácter nulo ni mitades sueltas de un carácter. */
const UNSTORABLE = /[\0\ud800-\udfff]/u

/** La regla del servidor: la usa el respaldo. El largo se cuenta por code point, como en Python. */
export const isReminderName = (v: unknown): v is string =>
  typeof v === 'string' && !BLANK.test(v) && !UNSTORABLE.test(v) && [...v].length <= NAME_MAX

/** Lo que se acepta al escribir: además, sin espacios en las puntas. */
export const validateName = (name: string): boolean => name === name.trim() && isReminderName(name)

export const isTimeOfDay = (v: unknown): v is string => typeof v === 'string' && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(v)

export function isCalendarDay(v: unknown): v is string {
  const found = typeof v === 'string' ? /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(v) : null
  if (!found) return false
  const [year, month, day] = found.slice(1).map(Number)
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const last = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
  return year > 0 && last !== undefined && day >= 1 && day <= last
}

export const isWeekdays = (v: unknown): v is number[] =>
  Array.isArray(v) && v.length > 0 && v.every(d => Number.isInteger(d) && d >= 1 && d <= 7) && new Set(v).size === v.length

export const validateReminder = (r: { name: string; timeOfDay: string; days: number[] }): boolean =>
  validateName(r.name) && isTimeOfDay(r.timeOfDay) && isWeekdays(r.days)

export const normalizeDays = (days: number[]): number[] => [...new Set(days)].sort((a, b) => a - b)

const pad = (n: number) => String(n).padStart(2, '0')

/** El día según el reloj del teléfono: `toISOString` daría el de UTC. */
export const localDay = (date: Date): string => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

export const reminderLogId = (reminderId: string, day: string): string => `${reminderId}:${day}`

/** 1 = lunes … 7 = domingo. */
function weekdayOf(day: string): number {
  const [year, month, date] = day.split('-').map(Number)
  return ((new Date(year, month - 1, date).getDay() + 6) % 7) + 1
}

const byName = (a: string, b: string) => a.localeCompare(b, 'es')

export const sortReminders = (reminders: Reminder[]): Reminder[] =>
  [...reminders].sort((a, b) => a.timeOfDay.localeCompare(b.timeOfDay) || byName(a.name, b.name))

/** Los activos que tocan ese día, por hora y después nombre. */
export function remindersForDay(reminders: Reminder[], day: string): Reminder[] {
  const weekday = weekdayOf(day)
  return sortReminders(reminders.filter(r => r.isActive && r.days.includes(weekday)))
}

const DAY_NAMES = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom']

/** "todos los días", "lun, mié y vie", "dom". */
export function formatDays(days: number[]): string {
  const names = normalizeDays(days).map(d => DAY_NAMES[d - 1])
  if (names.length === 7) return 'todos los días'
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`
}

export type ReminderSummary = {
  name: string
  days: Array<{ day: string; count: number }>
  /** Días tomados, no tomas. */
  total: number
}

/** El historial de un mes ("AAAA-MM"), junto por nombre: dos avisos con el mismo (dos tomas por día) van juntos. */
export function monthSummary(logs: ReminderLog[], month: string): ReminderSummary[] {
  const names = new Map<string, Map<string, number>>()
  for (const { name, day } of logs) {
    if (!day.startsWith(`${month}-`)) continue
    const days = names.get(name) ?? new Map<string, number>()
    names.set(name, days.set(day, (days.get(day) ?? 0) + 1))
  }
  return [...names].sort(([a], [b]) => byName(a, b)).map(([name, days]) => ({
    name,
    days: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([day, count]) => ({ day, count })),
    total: days.size,
  }))
}
