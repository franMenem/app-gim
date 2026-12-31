import { formatWeight } from './text'
import type { SetLog } from './types'

export type SessionSummary = { sessionId: string; date: string; topWeightKg?: number; sets: SetLog[] }
export type HistorySummary = { last?: SessionSummary; monthAgo?: SessionSummary; sessions: SessionSummary[];
  points: Array<{ date: string; value: number; unit: 'kg' | 'reps' | 's' | 'pace' }> }

const DAY_MS = 24 * 60 * 60 * 1000
const MIN_AGE_DAYS = 15
const TARGET_AGE_DAYS = 30
const MAX_POINTS = 12

function maxOf(values: Array<number | undefined>): number | undefined {
  const defined = values.filter((v): v is number => v !== undefined)
  return defined.length ? Math.max(...defined) : undefined
}

/** Summarizes the records of one exercise (all its sessions) for the History screen. */
export function summarizeHistory(logs: SetLog[], now: Date): HistorySummary {
  const bySession = new Map<string, SetLog[]>()
  for (const log of logs) bySession.set(log.sessionId, [...(bySession.get(log.sessionId) ?? []), log])

  const sessions: SessionSummary[] = [...bySession.entries()].map(([sessionId, sessionLogs]) => {
    const sets = [...sessionLogs].sort((a, b) => a.setNumber - b.setNumber || a.doneAt.localeCompare(b.doneAt))
    const date = sessionLogs.reduce((min, l) => (Date.parse(l.doneAt) < Date.parse(min) ? l.doneAt : min), sessionLogs[0].doneAt)
    return { sessionId, date, topWeightKg: maxOf(sets.map((s) => s.weightKg)), sets }
  }).sort((a, b) => Date.parse(b.date) - Date.parse(a.date))

  const target = now.getTime() - TARGET_AGE_DAYS * DAY_MS
  const eligible = sessions.filter((s) => now.getTime() - Date.parse(s.date) >= MIN_AGE_DAYS * DAY_MS)
  const monthAgo = eligible.reduce<SessionSummary | undefined>(
    (best, s) => (!best || Math.abs(Date.parse(s.date) - target) < Math.abs(Date.parse(best.date) - target) ? s : best), undefined)

  // A single unit for the whole chart: kg if weight was ever logged; otherwise reps; otherwise seconds.
  const has = (pick: (l: SetLog) => number | undefined) => logs.some((l) => pick(l) !== undefined)
  const [unit, valueOf]: ['kg' | 'reps' | 's', (s: SessionSummary) => number | undefined] = has((l) => l.weightKg)
    ? ['kg', (s) => s.topWeightKg]
    : has((l) => l.reps)
      ? ['reps', (s) => maxOf(s.sets.map((l) => l.reps))]
      : ['s', (s) => maxOf(s.sets.map((l) => l.durationSeconds))]

  const points = sessions.flatMap((s) => { const value = valueOf(s); return value === undefined ? [] : [{ date: s.date, value, unit }] })
    .slice(0, MAX_POINTS).reverse()

  return { last: sessions[0], monthAgo, sessions, points }
}

/** Whether the set has something logged: weight, reps or time. */
export const hasValues = ({ weightKg, reps, durationSeconds }: SetLog): boolean =>
  weightKg !== undefined || reps !== undefined || durationSeconds !== undefined

/** Whether no set has weight, reps or time (done without values, like the ones a run ticks off). */
export const haveNoValues = (sets: SetLog[]): boolean => !sets.some(hasValues)

/** What is shown for a session whose sets have no values. */
export const DONE_WITHOUT_VALUES = 'Hecho'

/** "72,5 kg × 5" with the session's highest weight and the highest reps done with that weight. */
export function headline(session: SessionSummary): string {
  if (haveNoValues(session.sets)) return DONE_WITHOUT_VALUES
  const top = session.topWeightKg
  const pool = top === undefined ? session.sets : session.sets.filter((s) => s.weightKg === top)
  const best = (pick: (l: SetLog) => number | undefined) => {
    const values = pool.flatMap((l) => (pick(l) === undefined ? [] : [pick(l)!]))
    return values.length ? Math.max(...values) : undefined
  }
  const reps = best((l) => l.reps)
  const seconds = best((l) => l.durationSeconds)
  const amount = reps !== undefined ? `${reps}` : seconds !== undefined ? `${seconds} s` : undefined
  if (top === undefined) return amount === undefined ? '–' : reps !== undefined ? `${amount} reps` : amount
  return amount === undefined ? `${formatWeight(top)} kg` : `${formatWeight(top)} kg × ${amount}`
}

/** "Round" steps for the axis: 1, 2, 2.5 and 5 for each power of 10. */
function* niceSteps(finest: number): Generator<number> {
  for (let exp = finest; exp <= 6; exp++) for (const m of [1, 2, 2.5, 5]) yield Number((m * 10 ** exp).toPrecision(2))
}

const round3 = (n: number) => Math.round(n * 1000) / 1000

/**
 * Four round, even ticks for the Y axis that contain all the values, with a margin
 * so that the extremes do not stick to the edge. Non-negative values do not produce negative ticks.
 * `finest` is the power of 10 of the smallest step: for ranges like 1.015 to 1.025.
 */
export function axisTicks(values: number[], finest = -1): number[] {
  const min = Math.min(...values)
  const max = Math.max(...values)
  // with all values equal, the margin is at least 1, unless fine steps are requested
  const pad = max > min ? (max - min) * 0.1 : finest < -1 ? Math.abs(max) * 0.1 || 1 : Math.max(1, Math.abs(max) * 0.1)
  const round = finest < -1 ? (n: number) => Number(n.toPrecision(12)) : round3
  const low = min >= 0 ? Math.max(0, min - pad) : min - pad
  const high = max + pad

  for (const step of niceSteps(finest)) {
    const start = low >= 0 ? Math.max(0, Math.floor(low / step) * step) : Math.floor(low / step) * step
    if (start + 3 * step >= high) return [0, 1, 2, 3].map((i) => round(start + i * step))
  }
  return [low, low + (high - low) / 3, low + (2 * (high - low)) / 3, high].map(round)
}
