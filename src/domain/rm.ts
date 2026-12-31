import { NO_NAMES, type ExerciseNames } from './aliases'
import { cleanKg, halfKg, rmOf, type Body, type BodyResolver, type BodyState, type Rm } from './bodyweight'
import { summarizeHistory } from './history'
import { hasPercent } from './load'
import type { ExerciseMax, RoutineItem, SetLog } from './types'

/**
 * `kg` is the added-weight 1RM and `weightKg`, what was logged in the set. Counting the body, `totalKg` is the whole
 * estimate.
 */
export type Estimate = { kg: number; weightKg: number; reps: number; doneAt: string; rough: boolean; totalKg?: number }

const MAX_REPS = 20
const MAX_PRECISE_REPS = 10
const RECENT_DAYS = 90
const DAY_MS = 24 * 60 * 60 * 1000
const MAX_POINTS = 12

/** Epley, down to the half kilo. With 1 rep the weight is the max. */
export function estimateMax(weightKg: number, reps: number): number | undefined {
  if (!(weightKg > 0) || reps < 1 || reps > MAX_REPS) return undefined
  if (reps === 1) return weightKg
  const raw = Math.round(((weightKg * (30 + reps)) / 30) * 1e6) / 1e6
  return Math.floor(raw * 2) / 2
}

/** The highest; on a tie, the most recent. */
function highest(estimates: Estimate[]): Estimate | undefined {
  return estimates.reduce<Estimate | undefined>(
    (best, e) => (!best || e.kg > best.kg || (e.kg === best.kg && Date.parse(e.doneAt) > Date.parse(best.doneAt)) ? e : best),
    undefined)
}

export function bestEstimate(sets: SetLog[], body?: Body): Estimate | undefined {
  // counting the body, the calculation is done on the totals, each set with the weight of its day
  const estimates = sets.flatMap((s): Array<Estimate & { written: number }> => {
    const { weightKg, reps, durationSeconds, doneAt } = s
    if (weightKg === undefined || reps === undefined || durationSeconds !== undefined) return []
    const lifted = body ? cleanKg(weightKg + body.kgAt(doneAt)) : weightKg
    const kg = estimateMax(lifted, reps)
    return kg === undefined ? [] : [{ kg, weightKg: lifted, written: weightKg, reps, doneAt, rough: reps > MAX_PRECISE_REPS }]
  })
  const precise = highest(estimates.filter((e) => !e.rough))
  const rough = estimates.filter((e) => e.rough)
  // If a long set lifted more than the max the short one gives, the short one was light and does not count.
  const best = (precise ? (highest(rough.filter((e) => e.weightKg > precise.kg)) ?? precise) : highest(rough)) as
    (Estimate & { written: number }) | undefined
  if (!best) return undefined
  const { written, ...estimate } = best
  return body
    ? { ...estimate, weightKg: written, totalKg: estimate.kg, kg: halfKg(estimate.kg - body.nowKg) }
    : estimate
}

/** First the one with the newest `setAt` and, on a tie, the one with the greater `id`. */
export const newestFirst = (a: ExerciseMax, b: ExerciseMax): number =>
  Date.parse(b.setAt) - Date.parse(a.setAt) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)

/** The current one. */
export function currentMax(rows: ExerciseMax[]): ExerciseMax | undefined {
  return [...rows].sort(newestFirst)[0]
}

export function currentMaxes(rows: ExerciseMax[]): Map<string, ExerciseMax> {
  const byKey = new Map<string, ExerciseMax[]>()
  for (const row of rows) byKey.set(row.exerciseKey, [...(byKey.get(row.exerciseKey) ?? []), row])
  return new Map([...byKey].map(([key, keyRows]) => [key, currentMax(keyRows)!]))
}

/** Always later than the current one: correcting a 1RM takes effect even if the other device's clock is ahead. */
export function nextSetAt(now: Date, current: ExerciseMax | undefined): string {
  const after = current ? Date.parse(current.setAt) + 1 : 0
  return new Date(Math.max(now.getTime(), after)).toISOString()
}

/** It only suggests going up: a comfortable set underestimates and does not prove the 1RM has dropped. */
export function proposalFor(sets: SetLog[], current: ExerciseMax | undefined, now: Date, body?: BodyState): Estimate | undefined {
  // without knowing whether it counts the body, any number may be wrong
  if (body === 'unknown') return undefined
  const rm = rmOf(current, body)
  // an added-weight-only 1RM is not compared with an estimate that counts the body: it has to be reviewed first
  if (rm.old) return undefined
  const counts = rm.max
    ? (s: SetLog) => Date.parse(s.doneAt) > Date.parse(rm.max!.setAt)
    : (s: SetLog) => now.getTime() - Date.parse(s.doneAt) <= RECENT_DAYS * DAY_MS
  const best = bestEstimate(sets.filter(counts), body)
  if (!best) return undefined
  if (body) {
    if (best.kg < 0) return undefined
    return !rm.max || (best.totalKg! > rm.totalKg! && best.kg > rm.addedKg!) ? best : undefined
  }
  return !rm.max || best.kg > rm.max.weightKg ? best : undefined
}

export function estimatePoints(logs: SetLog[], body?: BodyState): Array<{ date: string; value: number; unit: 'kg'; rough: boolean }> {
  if (body === 'unknown') return []
  // `summarizeHistory` gives the sessions with their date, from newest to oldest
  return summarizeHistory(logs, new Date()).sessions
    .flatMap((session) => {
      const best = bestEstimate(session.sets, body)
      return best ? [{ date: session.date, value: Math.max(0, best.kg), unit: 'kg' as const, rough: best.rough }] : []
    })
    .slice(0, MAX_POINTS)
    .reverse()
}

export type ClosingProposal = { key: string; name: string; current?: ExerciseMax; rm?: Rm; body?: Body; estimate: Estimate; targetLoads: string[] }

/** What is asked on finishing: `logs` are the sets of the session being closed. */
export function closingProposals({ items, logs, maxes, now, names = NO_NAMES, bodyOf }: {
  items: RoutineItem[]; logs: SetLog[]; maxes: Map<string, ExerciseMax>; now: Date; names?: ExerciseNames; bodyOf?: BodyResolver
}): ClosingProposal[] {
  const sorted = [...items].sort((a, b) => a.position - b.position)
  // What counts is what was done, not what the routine said: so the alternative comes in with the load of the exercise
  // it replaced.
  const done = new Map<string, { name: string; targetLoads: Set<string> }>()
  const add = (log: SetLog, targetLoad?: string) => {
    const key = names.keyOf(log.exerciseName)
    const entry = done.get(key) ?? { name: names.show(log.exerciseName), targetLoads: new Set<string>() }
    if (targetLoad !== undefined && hasPercent(targetLoad)) entry.targetLoads.add(targetLoad)
    done.set(key, entry)
  }
  for (const item of sorted) for (const log of logs) if (log.itemId === item.id) add(log, item.targetLoad)
  const inRoutine = new Set(sorted.map((item) => item.id))
  for (const log of logs) if (log.itemId === undefined || !inRoutine.has(log.itemId)) add(log)

  return [...done].flatMap(([key, { name, targetLoads }]) => {
    const body = bodyOf?.(name).body
    if (body === 'unknown') return []
    const rm = rmOf(maxes.get(key), body)
    if (!rm.max && !targetLoads.size) return []
    const estimate = proposalFor(logs.filter((l) => names.keyOf(l.exerciseName) === key), maxes.get(key), now, body)
    if (!estimate || estimate.rough) return []
    return [{ key, name, current: rm.max, ...(body ? { rm, body } : {}), estimate, targetLoads: [...targetLoads] }]
  })
}
