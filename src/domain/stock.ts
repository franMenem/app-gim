/**
 * How much is left of a supplement. There is no counter that gets overwritten: it comes from what was counted, what was
 * bought and the doses marked, so two offline devices do not deduct twice. The server does the same calculation
 * (`server/reminders/stock.py`); the cases in `fixtures/stock.json` apply to both.
 */
import type { ReminderLog, ReminderPlan, StockEvent } from './types'

export const UNITS = ['g', 'ml', 'cápsulas', 'comprimidos', 'scoops', 'gotas', 'sobres'] as const
export const DEFAULT_WARN_DAYS = 3
export const MAX_WARN_DAYS = 60

/** With 2 decimals at most. */
export const hasTwoDecimals = (n: number): boolean => Math.abs(n * 100 - Math.round(n * 100)) < 1e-7
export const isDose = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0.01 && hasTwoDecimals(v)

export type StockPlan = Pick<ReminderPlan, 'unit' | 'dose' | 'warnDays'>

export type Stock = {
  remaining: number
  /** How many days of doses it covers. */
  days: number
  low: boolean
  /** There was a dose deducted after the last count or purchase: only then does the notification go out. */
  taken: boolean
  /** The movement that identifies the package: there is a single notification for each one. */
  container: string
}

/** In whole hundredths, so decimals do not accumulate error. */
const cents = (n: number) => Math.round(n * 100)
const byMoment = (a: { at: number; id: string }, b: { at: number; id: string }) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** The current package, among the already sorted movements; there is at least one count in `unit`. */
function containerOf(events: StockEvent[], unit: string, threshold: number): string {
  const counts = events.map((e, i) => ({ e, i })).filter(({ e }) => e.kind === 'count')
  // the streak: the counts in the current unit with none in another in between; the cutoff is before it
  let last = counts.length - 1
  while (counts[last].e.unit !== unit) last--
  let first = last
  while (first > 0 && counts[first - 1].e.unit === unit) first--
  const cut = first > 0 ? counts[first - 1].i : -1
  const opening = events.slice(cut + 1).filter(e => e.unit === unit && (e.kind === 'add' || cents(e.amount) > threshold))
  return (opening.length > 0 ? opening[opening.length - 1] : counts[first].e).id
}

/**
 * `timesPerDay`: how many times of day the reminder has. Without a count, or any count in its unit, there is no
 * answer.
 */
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
