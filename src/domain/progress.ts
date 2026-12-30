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
  /** Ver `offersMax`: sin esto no se muestra nada de RM. */
  offersMax: boolean
}
export type ProgressGroups = { inRoutine: ProgressRow[]; others: ProgressRow[]; withoutWeights: ProgressRow[] }

/** Kilos escritos en la carga: "40 kg", "5-7kg", "10 kilos c/mano". "RPE 7", "12RM" o "Banda media" no. */
const KILOS = /\d\s*(?:kg|kilo)s?(?!\p{L})/iu

/**
 * Si un ejercicio muestra algo de RM: hay uno cargado, cuenta el peso corporal, alguna de sus apariciones en la rutina
 * pide un porcentaje o unos kilos, o tiene series con peso. La bici, la movilidad y los estiramientos no cumplen nada.
 */
export function offersMax({ hasMax, marked, targetLoads = [], logs = [] }: {
  hasMax?: boolean; marked?: boolean; targetLoads?: Array<string | undefined>; logs?: SetLog[]
}): boolean {
  return Boolean(hasMax || marked)
    || targetLoads.some((load) => hasPercent(load) || KILOS.test(load ?? ''))
    || logs.some((l) => l.weightKg !== undefined)
}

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

  const routine = new Map<string, { name: string; targetLoads: Array<string | undefined> }>()
  for (const day of [...(tree?.days ?? [])].sort((a, b) => a.position - b.position)) {
    for (const item of [...day.items].sort((a, b) => a.position - b.position)) {
      const key = names.keyOf(item.name)
      const entry = routine.get(key)
      if (entry) entry.targetLoads.push(item.targetLoad)
      else routine.set(key, { name: item.name, targetLoads: [item.targetLoad] })
    }
  }

  const rowOf = (key: string, name: string): ProgressRow => {
    const { last, monthAgo } = summarizeHistory(byKey.get(key) ?? [], now)
    // el lastre de hoy
    const info = bodyOf?.(name)
    const maxKg = rmOf(maxes.get(key), info?.body).lastreKg
    const comparable = last && monthAgo && monthAgo.sessionId !== last.sessionId
      && last.topWeightKg !== undefined && monthAgo.topWeightKg !== undefined
    return {
      key,
      name,
      ...(last ? { last } : {}),
      ...(comparable ? { change: { diffKg: Math.round((last.topWeightKg! - monthAgo.topWeightKg!) * 100) / 100, since: monthAgo.date } } : {}),
      ...(maxKg !== undefined ? { maxKg } : {}),
      offersMax: offersMax({ hasMax: maxes.has(key), marked: info?.marked, targetLoads: routine.get(key)?.targetLoads, logs: byKey.get(key) }),
    }
  }
  const hasData = (key: string) => maxes.has(key) || (byKey.get(key) ?? []).some((l) => l.weightKg !== undefined)

  const inRoutine: ProgressRow[] = []
  const withoutWeights: ProgressRow[] = []
  for (const [key, { name, targetLoads }] of routine) (targetLoads.some(hasPercent) || hasData(key) ? inRoutine : withoutWeights).push(rowOf(key, name))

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
