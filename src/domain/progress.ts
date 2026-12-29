import { NO_NAMES, type ExerciseNames } from './aliases'
import { rmOf, type BodyResolver } from './bodyweight'
import { summarizeHistory, type SessionSummary } from './history'
import { hasPercent } from './load'
import type { ExerciseMax, RoutineTree, SetLog } from './types'

export type ProgressRow = {
  key: string
  name: string
  last?: SessionSummary
  /** Peso de la última sesión contra la de hace un mes, y la fecha de esa. */
  change?: { diffKg: number; since: string }
  maxKg?: number
}
export type ProgressGroups = { inRoutine: ProgressRow[]; others: ProgressRow[]; withoutWeights: ProgressRow[] }

/** Los tres grupos de Progreso. Sin rutina en uso (`tree` nulo) va todo a `others`. */
export function progressGroups(
  tree: RoutineTree | null, logs: SetLog[], maxes: Map<string, ExerciseMax>, now: Date, names: ExerciseNames = NO_NAMES,
  bodyOf?: BodyResolver,
): ProgressGroups {
  // una sola pasada: hay miles de series
  const byKey = new Map<string, SetLog[]>()
  for (const log of logs) {
    const group = byKey.get(log.exerciseKey)
    if (group) group.push(log)
    else byKey.set(log.exerciseKey, [log])
  }

  const rowOf = (key: string, name: string): ProgressRow => {
    const { last, monthAgo } = summarizeHistory(byKey.get(key) ?? [], now)
    // el lastre de hoy
    const maxKg = rmOf(maxes.get(key), bodyOf?.(name).body).lastreKg
    const comparable = last && monthAgo && monthAgo.sessionId !== last.sessionId
      && last.topWeightKg !== undefined && monthAgo.topWeightKg !== undefined
    return {
      key,
      name,
      ...(last ? { last } : {}),
      ...(comparable ? { change: { diffKg: Math.round((last.topWeightKg! - monthAgo.topWeightKg!) * 100) / 100, since: monthAgo.date } } : {}),
      ...(maxKg !== undefined ? { maxKg } : {}),
    }
  }
  const hasData = (key: string) => maxes.has(key) || (byKey.get(key) ?? []).some((l) => l.weightKg !== undefined)

  const routine = new Map<string, { name: string; percent: boolean }>()
  for (const day of [...(tree?.days ?? [])].sort((a, b) => a.position - b.position)) {
    for (const item of [...day.items].sort((a, b) => a.position - b.position)) {
      const key = names.keyOf(item.name)
      const entry = routine.get(key)
      if (entry) entry.percent ||= hasPercent(item.targetLoad)
      else routine.set(key, { name: item.name, percent: hasPercent(item.targetLoad) })
    }
  }

  const inRoutine: ProgressRow[] = []
  const withoutWeights: ProgressRow[] = []
  for (const [key, { name, percent }] of routine) (percent || hasData(key) ? inRoutine : withoutWeights).push(rowOf(key, name))

  const latestName = (key: string) =>
    byKey.get(key)?.reduce((a, b) => (b.doneAt >= a.doneAt ? b : a)).exerciseName ?? maxes.get(key)!.exerciseName
  // sin sesiones, el más reciente es el RM
  const recency = (row: ProgressRow) => Date.parse(row.last?.date ?? maxes.get(row.key)!.setAt)
  const others = [...new Set([...byKey.keys(), ...maxes.keys()])]
    .filter((key) => !routine.has(key) && hasData(key))
    .map((key) => rowOf(key, names.show(latestName(key))))
    .sort((a, b) => recency(b) - recency(a))

  return { inRoutine, others, withoutWeights }
}
