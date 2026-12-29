import { parseLoad } from './load'
import type { Routine, RoutineDay, RoutineTree, Session } from './types'

const DAY_MS = 24 * 60 * 60 * 1000

function finishedOnly(sessions: Session[]): Array<Session & { finishedAt: string }> {
  return sessions.flatMap((s) => (s.finishedAt ? [{ ...s, finishedAt: s.finishedAt }] : []))
}

/** El siguiente día al de la última sesión terminada, en el orden de la rutina; sin sesiones, el primero. */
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

/** dayId → fecha (ISO) de la última vez que se terminó ese día. */
export function lastDoneByDay(finished: Session[]): Record<string, string> {
  const result: Record<string, string> = {}
  for (const s of finishedOnly(finished)) {
    const current = result[s.dayId]
    if (!current || Date.parse(s.finishedAt) > Date.parse(current)) result[s.dayId] = s.finishedAt
  }
  return result
}

/**
 * La semana en la que está la rutina: la que se eligió, nunca la del almanaque. La última es la mayor entre la duración
 * y la que nombren las cargas por semana. Sin ninguna de las dos la rutina no usa semanas: undefined.
 */
export function routineWeek({ routine, days }: RoutineTree): { week: number; of: number } | undefined {
  const inLoads = days.flatMap((d) => d.items).flatMap((item) => {
    const load = parseLoad(item.targetLoad)
    return load.kind === 'weeks' ? load.weeks.map((w) => w.to) : []
  })
  const of = Math.max(routine.durationWeeks ?? 0, ...inLoads)
  if (of < 1) return undefined
  return { week: Math.min(Math.max(routine.currentWeek ?? 1, 1), of), of }
}

/**
 * Se terminaron todos los días de la semana: cada día con ejercicios tiene una sesión de esta rutina terminada después de
 * que empezó la semana. Una rutina que nunca cambió de semana cuenta desde que se activó.
 */
export function weekDone({ routine, days }: RoutineTree, finished: Session[]): boolean {
  const since = routine.weekStartedAt ?? routine.activatedAt
  const from = since === undefined ? -Infinity : Date.parse(since)
  const done = new Set(finishedOnly(finished)
    .filter((s) => s.routineId === routine.id && Date.parse(s.finishedAt) > from)
    .map((s) => s.dayId))
  const toDo = days.filter((d) => d.items.length > 0)
  return toDo.length > 0 && toDo.every((d) => done.has(d.id))
}

/** Semana del plan: días desde la activación ÷ 7 (hacia abajo) + 1, con tope en la duración. Sin duración o sin activación: undefined. */
export function planWeek(r: Routine, today: Date): { week: number; of: number } | undefined {
  if (r.durationWeeks === undefined || r.activatedAt === undefined) return undefined
  const days = Math.floor((today.getTime() - Date.parse(r.activatedAt)) / DAY_MS)
  const week = Math.floor(days / 7) + 1
  return { week: Math.min(Math.max(week, 1), r.durationWeeks), of: r.durationWeeks }
}
