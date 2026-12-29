import { parseLoad } from './load'
import type { Routine, RoutineDay, RoutineTree, Session } from './types'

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

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Cuántas semanas tiene la rutina: la mayor entre la duración y la que nombren las cargas por semana que traen un
 * porcentaje. 0 si no usa semanas.
 */
export function lastWeek(durationWeeks: number | undefined, targetLoads: Array<string | undefined>): number {
  const inLoads = targetLoads.flatMap((targetLoad) => {
    const load = parseLoad(targetLoad)
    return load.kind === 'weeks' ? load.weeks.map((w) => w.to) : []
  })
  return Math.max(durationWeeks ?? 0, ...inLoads)
}

export type RoutineWeek = {
  /** La que se muestra: la elegida o, sin elegir, la propuesta. */
  week: number
  of: number
  chosen: boolean
  /** Hay que preguntar cuál le toca. */
  ask: boolean
}

/** Los días desde la activación ÷ 7, con tope en la duración. */
function weekByDate(durationWeeks: number, activatedAt: string, today: Date): number {
  const week = Math.floor((today.getTime() - Date.parse(activatedAt)) / DAY_MS / 7) + 1
  return Math.min(Math.max(week, 1), durationWeeks)
}

/**
 * La semana en la que está la rutina, o undefined si no usa semanas. Sin elegir vale una propuesta: la semana por fecha
 * si la rutina tiene duración y ya se entrenó (`trained`: alguna sesión suya terminada con series); si no, la 1.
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

/** Las sesiones terminadas que cuentan para la semana `week` de la rutina, en el orden en que terminaron. */
function doneInWeek(routine: Routine, finished: Session[], week: number) {
  const cut = routine.weekCutAt === undefined ? -Infinity : Date.parse(routine.weekCutAt)
  return finishedOnly(finished)
    .filter((s) => s.routineId === routine.id && s.week === week && Date.parse(s.finishedAt) > cut)
    .sort((a, b) => Date.parse(a.finishedAt) - Date.parse(b.finishedAt))
}

/**
 * Si están hechos todos los días con ejercicios (y hay al menos uno), cuándo terminó la sesión que completó la semana;
 * si no, undefined.
 */
export function weekCompletedAt({ routine, days }: RoutineTree, finished: Session[], week: number): string | undefined {
  const missing = new Set(days.filter((d) => d.items.length > 0).map((d) => d.id))
  for (const session of doneInWeek(routine, finished, week)) {
    if (missing.delete(session.dayId) && missing.size === 0) return session.finishedAt
  }
  return undefined
}

/**
 * El día sugerido. En una rutina que usa semanas y ya la tiene elegida: el siguiente al último hecho esta semana, entre
 * los que faltan; sin ninguno hecho, el primero; sin ninguno por hacer, el siguiente al último hecho. En los demás casos,
 * y si la última sesión de la rutina no tiene semana guardada, el siguiente al último terminado.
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
