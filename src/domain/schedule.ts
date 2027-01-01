import { parseLoad } from './load'
import type { Routine, RoutineDay, RoutineTree, Session } from './types'

function finishedOnly(sessions: Session[]): Array<Session & { finishedAt: string }> {
  return sessions.flatMap((s) => (s.finishedAt ? [{ ...s, finishedAt: s.finishedAt }] : []))
}

/** The day following the one of the last finished session, in the routine's order; with no sessions, the first. */
export function suggestedDayId(days: RoutineDay[], finished: Session[]): string | undefined {
  const ordered = [...days].sort((a, b) => a.position - b.position)
  if (ordered.length === 0) return undefined
  const ids = new Set(ordered.map((d) => d.id))
  let last: { dayId: string; at: number } | undefined
  for (const s of finishedOnly(finished)) {
    const at = Date.parse(s.finishedAt)
    if (ids.has(s.dayId) && (!last || at > last.at)) last = { dayId: s.dayId, at }
  }
  if (!last) return ordered[0].id
  const index = ordered.findIndex((d) => d.id === last!.dayId)
  return ordered[(index + 1) % ordered.length].id
}

/** dayId → date (ISO) of the last time that day was finished. */
export function lastDoneByDay(finished: Session[]): Record<string, string> {
  const result: Record<string, string> = {}
  for (const s of finishedOnly(finished)) {
    const current = result[s.dayId]
    if (!current || Date.parse(s.finishedAt) > Date.parse(current)) result[s.dayId] = s.finishedAt
  }
  return result
}

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * How many weeks the routine has: the larger of the duration and the weeks named by the weekly loads that carry a
 * percentage. 0 if it does not use weeks.
 */
export function lastWeek(durationWeeks: number | undefined, targetLoads: Array<string | undefined>): number {
  const inLoads = targetLoads.flatMap((targetLoad) => {
    const load = parseLoad(targetLoad)
    return load.kind === 'weeks' ? load.weeks.map((w) => w.to) : []
  })
  return Math.max(durationWeeks ?? 0, ...inLoads)
}

export type RoutineWeek = {
  /** The one shown: the chosen one or, without a choice, the suggested one. */
  week: number
  of: number
  chosen: boolean
  /** It has to be asked which one is due. */
  ask: boolean
}

/** Days since activation ÷ 7, capped at the duration. */
function weekByDate(durationWeeks: number, activatedAt: string, today: Date): number {
  const week = Math.floor((today.getTime() - Date.parse(activatedAt)) / DAY_MS / 7) + 1
  return Math.min(Math.max(week, 1), durationWeeks)
}

/**
 * The week the routine is on, or undefined if it does not use weeks. Without a choice a suggestion applies: the week by
 * date if the routine has a duration and has been trained (`trained`: some finished session of it with sets); else 1.
 */
export function routineWeek({ routine, days }: RoutineTree, trained: boolean, today: Date): RoutineWeek | undefined {
  const of = lastWeek(routine.durationWeeks, days.flatMap((d) => d.items.map((item) => item.targetLoad)))
  if (of < 1) return undefined
  const { currentWeek, durationWeeks, activatedAt } = routine
  if (currentWeek !== undefined) return { week: Math.min(Math.max(currentWeek, 1), of), of, chosen: true, ask: false }
  const ask = trained && of > 1
  const week = ask && durationWeeks !== undefined && activatedAt !== undefined ? weekByDate(durationWeeks, activatedAt, today) : 1
  return { week, of, chosen: false, ask }
}

/** The finished sessions that count for week `week` of the routine, in the order they finished. */
function doneInWeek(routine: Routine, finished: Session[], week: number) {
  const cut = routine.weekCutAt === undefined ? -Infinity : Date.parse(routine.weekCutAt)
  return finishedOnly(finished)
    .filter((s) => s.routineId === routine.id && s.week === week && Date.parse(s.finishedAt) > cut)
    .sort((a, b) => Date.parse(a.finishedAt) - Date.parse(b.finishedAt))
}

/**
 * If all the days with exercises are done (and there is at least one), when the session that completed the week
 * finished; otherwise, undefined.
 */
export function weekCompletedAt({ routine, days }: RoutineTree, finished: Session[], week: number): string | undefined {
  const missing = new Set(days.filter((d) => d.items.length > 0).map((d) => d.id))
  for (const session of doneInWeek(routine, finished, week)) {
    if (missing.delete(session.dayId) && missing.size === 0) return session.finishedAt
  }
  return undefined
}

/**
 * The suggested day. In a routine that uses weeks and already has one chosen: the one following the last done this
 * week, among those left; with none done, the first; with none left to do, the one following the last done. In the
 * other cases, and if the routine's last session has no week saved, the one following the last finished.
 */
export function nextDayId({ routine, days }: RoutineTree, finished: Session[], shown: RoutineWeek | undefined): string | undefined {
  const ordered = [...days].sort((a, b) => a.position - b.position)
  const toDo = ordered.filter((d) => d.items.length > 0)
  const [latest] = finishedOnly(finished)
    .filter((s) => s.routineId === routine.id)
    .sort((a, b) => Date.parse(b.finishedAt) - Date.parse(a.finishedAt))
  if (!shown?.chosen || toDo.length === 0 || (latest && latest.week === undefined)) return suggestedDayId(days, finished)

  const done = doneInWeek(routine, finished, shown.week).filter((s) => ordered.some((d) => d.id === s.dayId))
  const last = done[done.length - 1]
  if (!last) return toDo[0].id
  const at = ordered.findIndex((d) => d.id === last.dayId)
  const after = [...ordered.slice(at + 1), ...ordered.slice(0, at + 1)].filter((d) => d.items.length > 0)
  return (after.find((d) => !done.some((s) => s.dayId === d.id)) ?? after[0]).id
}
