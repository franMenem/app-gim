/** Reminders and supplements: validating and calculating, with no database and no screens. */
import type { Reminder, ReminderLog, ReminderPlan } from './types'

const NAME_MAX = 80
/** What the server counts as whitespace (Python's `str.strip()`), which is not the same as `trim()`. */
const BLANK = /^[\t-\r\x1c- \x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]*$/
/** Postgres does not store the null character or lone surrogates. */
const UNSTORABLE = /[\0\ud800-\udfff]/u

/** The server's rule: the backup uses it. Length is counted by code point, as in Python. */
export const isReminderName = (v: unknown): v is string =>
  typeof v === 'string' && !BLANK.test(v) && !UNSTORABLE.test(v) && [...v].length <= NAME_MAX

/** What is accepted while typing: in addition, no spaces at the ends. */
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

/** The day according to the phone's clock: `toISOString` would give the UTC one. */
export const localDay = (date: Date): string => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

/** The usual time (identifier `''`) leaves the id without a suffix, as before there were several. */
export const reminderLogId = (reminderId: string, day: string, slot = ''): string => `${reminderId}:${day}${slot && `:${slot}`}`
export const logSlot = (logId: string): string => logId.split(':')[2] ?? ''

/** Maximum times of day per reminder: a screen limit. */
export const MAX_TIMES = 6

export type ReminderTime = { slot: string; time: string }
type TimedReminder = Pick<Reminder, 'timeOfDay' | 'updatedAt'>
type TimedPlan = Pick<ReminderPlan, 'mainSlot' | 'mainTime' | 'moreTimes' | 'removedTimes' | 'updatedAt'>

/**
 * The main time. The reminder and its plan are two rows and may arrive out of step (the same rule as the server):
 * if they do not match, the plan's wins when the reminder row is older, or when the row's time is that of an extra
 * time or of an already deleted main one; otherwise the reminder's wins, which is what an app without extra times
 * writes.
 */
export function mainTimeOf(reminder: TimedReminder, plan?: TimedPlan): string {
  if (!plan || reminder.timeOfDay === plan.mainTime) return reminder.timeOfDay
  const older = Date.parse(reminder.updatedAt) < Date.parse(plan.updatedAt)
  const extra = plan.moreTimes.some(t => t.slot !== plan.mainSlot && t.time === reminder.timeOfDay)
  const removed = plan.removedTimes?.includes(reminder.timeOfDay) ?? false
  return older || extra || removed ? plan.mainTime : reminder.timeOfDay
}

/** All the times of day, sorted, without repeating an identifier. */
export function reminderTimes(reminder: TimedReminder, plan?: TimedPlan): ReminderTime[] {
  const times = new Map([[plan?.mainSlot ?? '', mainTimeOf(reminder, plan)]])
  for (const { slot, time } of plan?.moreTimes ?? []) if (!times.has(slot)) times.set(slot, time)
  return [...times].map(([slot, time]) => ({ slot, time })).sort((a, b) => a.time.localeCompare(b.time) || a.slot.localeCompare(b.slot))
}

/** The plan exists as long as there is something the reminder alone does not say. */
export const planNeeded = (plan: Pick<ReminderPlan, 'mainSlot' | 'moreTimes' | 'unit'>): boolean =>
  plan.moreTimes.length > 0 || plan.unit !== undefined || plan.mainSlot !== ''

/** 1 = Monday … 7 = Sunday. */
function weekdayOf(day: string): number {
  const [year, month, date] = day.split('-').map(Number)
  return ((new Date(year, month - 1, date).getDay() + 6) % 7) + 1
}

export const byName = (a: string, b: string) => a.localeCompare(b, 'es')

export const sortReminders = (reminders: Reminder[]): Reminder[] =>
  [...reminders].sort((a, b) => a.timeOfDay.localeCompare(b.timeOfDay) || byName(a.name, b.name))

/** The active ones due that day, by time and then name. */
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
  /** `expected`: how many doses that day had; with a lower `count`, some were missed. */
  days: Array<{ day: string; count: number; expected: number }>
  /** Days taken, not doses. */
  total: number
}

/**
 * The history of one month ("AAAA-MM"), joined by name: two reminders with the same one (two doses a day)
 * go together. With `names` (id → current name), what was taken from a renamed reminder stays in a single row.
 */
export function monthSummary(logs: ReminderLog[], month: string, names?: ReadonlyMap<string, string>): ReminderSummary[] {
  // name → day → reminder → how many doses and how many were expected
  const found = new Map<string, Map<string, Map<string, { count: number; expected: number }>>>()
  for (const { name, day, reminderId, dayTimes } of logs) {
    if (!day.startsWith(`${month}-`)) continue
    const shown = names?.get(reminderId) ?? name
    const days = found.get(shown) ?? new Map<string, Map<string, { count: number; expected: number }>>()
    const reminders = days.get(day) ?? new Map<string, { count: number; expected: number }>()
    const before = reminders.get(reminderId) ?? { count: 0, expected: 0 }
    reminders.set(reminderId, { count: before.count + 1, expected: Math.max(before.expected, dayTimes ?? 1, before.count + 1) })
    found.set(shown, days.set(day, reminders))
  }
  return [...found].sort(([a], [b]) => byName(a, b)).map(([name, days]) => ({
    name,
    days: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([day, reminders]) => {
      const rows = [...reminders.values()]
      return { day, count: rows.reduce((n, r) => n + r.count, 0), expected: rows.reduce((n, r) => n + r.expected, 0) }
    }),
    total: days.size,
  }))
}
