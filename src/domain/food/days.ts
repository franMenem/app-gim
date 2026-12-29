import { formatShortDate } from '../../lib/format'
import { isCalendarDay, localDay } from '../reminders'

export { localDay }

/* Los días son texto `AAAA-MM-DD` local y se convierten por partes: `new Date(texto)` los leería en UTC. */

/** Las partes de una fecha que existe; si no, `undefined`. */
export function parseDay(text: string): { y: number; m: number; d: number } | undefined {
  if (!isCalendarDay(text)) return undefined
  const [y, m, d] = text.split('-').map(Number)
  return { y, m, d }
}

/** La medianoche local del día, más `offset` días. */
export function toDate(day: string, offset = 0): Date {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d + offset)
}

export const addDays = (day: string, n: number): string => localDay(toDate(day, n))

/** El lunes de la semana del día. */
export const weekStart = (day: string): string => addDays(day, -((toDate(day).getDay() + 6) % 7))

/** "Hoy", "Ayer" o "sáb 26 dic". */
export function dayTitle(day: string, today: string): string {
  if (day === today) return 'Hoy'
  if (day === addDays(today, -1)) return 'Ayer'
  return formatShortDate(toDate(day))
}

/** El día pedido en la dirección: inválido, futuro o ausente es hoy. */
export function resolveDay(param: string | null, today: string): string {
  return param !== null && parseDay(param) && param <= today ? param : today
}

const AWAY_MS = 30 * 60_000

/** Si la app estuvo oculta tanto que Comida tiene que volver a hoy. */
export const awayTooLong = (hiddenAt: number, now: number): boolean =>
  now - hiddenAt > AWAY_MS || localDay(new Date(hiddenAt)) !== localDay(new Date(now))
