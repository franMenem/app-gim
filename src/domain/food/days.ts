import { formatShortDate } from '../../lib/format'
import { isCalendarDay, localDay } from '../reminders'

export { localDay }

/* Days are local `AAAA-MM-DD` text and are converted by parts: `new Date(text)` would read them as
   UTC. */

/** The parts of a date that exists; otherwise, `undefined`. */
export function parseDay(text: string): { y: number; m: number; d: number } | undefined {
  if (!isCalendarDay(text)) return undefined
  const [y, m, d] = text.split('-').map(Number)
  return { y, m, d }
}

/** Local midnight of the day, plus `offset` days. */
export function toDate(day: string, offset = 0): Date {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d + offset)
}

export const addDays = (day: string, n: number): string => localDay(toDate(day, n))

/** The Monday of the day's week. */
export const weekStart = (day: string): string => addDays(day, -((toDate(day).getDay() + 6) % 7))

/** "Hoy", "Ayer" or "sáb 26 dic". */
export function dayTitle(day: string, today: string): string {
  if (day === today) return 'Hoy'
  if (day === addDays(today, -1)) return 'Ayer'
  return formatShortDate(toDate(day))
}

/** The day requested in the address: invalid, future or absent is today. */
export function resolveDay(param: string | null, today: string): string {
  return param !== null && parseDay(param) && param <= today ? param : today
}

const AWAY_MS = 30 * 60_000

/** Whether the app was hidden so long that Food has to go back to today. */
export const awayTooLong = (hiddenAt: number, now: number): boolean =>
  now - hiddenAt > AWAY_MS || localDay(new Date(hiddenAt)) !== localDay(new Date(now))
