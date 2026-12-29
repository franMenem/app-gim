import { parseReps } from './text'
import type { SetLog } from './types'

export type Prefill = { weightKg?: number; reps?: number; durationSeconds?: number }

/** Serie del historial que corresponde a la serie `setNumber`: la misma, o la anterior más cercana, o la primera posterior. */
function referenceLog(setNumber: number, logs: SetLog[]): SetLog | undefined {
  const sorted = [...logs].sort((a, b) => a.setNumber - b.setNumber || a.doneAt.localeCompare(b.doneAt))
  const exact = sorted.filter((l) => l.setNumber === setNumber)
  if (exact.length) return exact[exact.length - 1]
  const before = sorted.filter((l) => l.setNumber < setNumber)
  if (before.length) return before[before.length - 1]
  return sorted[0]
}

/** Peso y repeticiones (o duración) con los que se precarga la serie `setNumber`. `lastSessionLogs` son las series de la última sesión con ese ejercicio; `plannedKg`, si viene, son los kilos calculados desde el RM. */
export function prefillFor(reps: string, setNumber: number, lastSessionLogs: SetLog[], plannedKg?: number): Prefill {
  const ref = referenceLog(setNumber, lastSessionLogs)
  const result: Prefill = {}
  if (ref?.weightKg !== undefined) result.weightKg = ref.weightKg
  if (ref?.reps !== undefined) result.reps = ref.reps
  if (ref?.durationSeconds !== undefined) result.durationSeconds = ref.durationSeconds
  if (result.reps === undefined && result.durationSeconds === undefined) {
    const parsed = parseReps(reps)
    if (parsed.kind === 'reps') result.reps = parsed.value
    else if (parsed.kind === 'time') result.durationSeconds = parsed.seconds
  }
  if (plannedKg !== undefined) result.weightKg = plannedKg
  return result
}
