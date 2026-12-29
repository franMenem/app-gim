/**
 * Cuánto queda de un suplemento. No hay un contador que se pise: sale de lo contado, lo comprado y las tomas marcadas,
 * así dos dispositivos sin señal no descuentan dos veces. El servidor hace la misma cuenta
 * (`server/reminders/stock.py`); los casos de `fixtures/stock.json` valen para los dos.
 */
import type { ReminderLog, ReminderPlan, StockEvent } from './types'

export const UNITS = ['g', 'ml', 'cápsulas', 'comprimidos', 'scoops', 'gotas', 'sobres'] as const
export const DEFAULT_WARN_DAYS = 3
export const MAX_WARN_DAYS = 60

/** Con 2 decimales como máximo. */
export const hasTwoDecimals = (n: number): boolean => Math.abs(n * 100 - Math.round(n * 100)) < 1e-7
export const isDose = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0.01 && hasTwoDecimals(v)

export type StockPlan = Pick<ReminderPlan, 'unit' | 'dose' | 'warnDays'>

export type Stock = {
  remaining: number
  /** Para cuántos días de toma alcanza. */
  days: number
  low: boolean
  /** Hubo una toma restada después del último conteo o compra: recién ahí sale la notificación. */
  taken: boolean
  /** El movimiento que identifica el envase: hay una sola notificación por cada uno. */
  container: string
}

/** En centésimas enteras, para que los decimales no acumulen error. */
const cents = (n: number) => Math.round(n * 100)
const byMoment = (a: { at: number; id: string }, b: { at: number; id: string }) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** El envase actual, entre los movimientos ya ordenados; hay al menos un conteo en `unit`. */
function containerOf(events: StockEvent[], unit: string, threshold: number): string {
  const counts = events.map((e, i) => ({ e, i })).filter(({ e }) => e.kind === 'count')
  // la racha: los conteos en la unidad actual sin uno en otra en el medio; antes de ella está el corte
  let last = counts.length - 1
  while (counts[last].e.unit !== unit) last--
  let first = last
  while (first > 0 && counts[first - 1].e.unit === unit) first--
  const cut = first > 0 ? counts[first - 1].i : -1
  const opening = events.slice(cut + 1).filter(e => e.unit === unit && (e.kind === 'add' || cents(e.amount) > threshold))
  return (opening.length > 0 ? opening[opening.length - 1] : counts[first].e).id
}

/** `timesPerDay`: cuántas horas tiene el aviso. Sin cuenta, o sin ningún conteo en su unidad, no hay respuesta. */
export function stockOf(plan: StockPlan, timesPerDay: number, events: StockEvent[], logs: ReminderLog[]): Stock | undefined {
  const { unit, dose, warnDays = DEFAULT_WARN_DAYS } = plan
  if (unit === undefined || dose === undefined) return
  const sorted = events.map(event => ({ at: Date.parse(event.happenedAt), id: event.id, event })).sort(byMoment)
  const steps = [
    ...sorted.filter(s => s.event.unit === unit),
    ...logs.map(log => ({ at: Date.parse(log.takenAt), id: log.id, log })),
  ].sort(byMoment)

  let remaining: number | undefined
  let countDay = ''
  let taken = false
  for (const step of steps) {
    if ('event' in step) {
      const { kind, amount, day } = step.event
      if (kind === 'count') [remaining, countDay] = [cents(amount), day]
      else if (remaining !== undefined) remaining += cents(amount)
      else continue
      taken = false
    } else if (remaining !== undefined && step.log.day >= countDay) {
      remaining = Math.max(0, remaining - cents(step.log.amount ?? dose))
      taken = true
    }
  }
  if (remaining === undefined) return

  const daily = cents(dose) * timesPerDay
  return {
    remaining: remaining / 100,
    days: Math.floor(remaining / daily),
    low: remaining <= warnDays * daily,
    taken,
    container: containerOf(sorted.map(s => s.event), unit, warnDays * daily),
  }
}
