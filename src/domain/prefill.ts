import type { PlannedLoad } from './load'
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

/**
 * Peso y repeticiones (o duración) con los que se precarga la serie `setNumber`. `lastSessionLogs` son las series de la
 * última sesión con ese ejercicio; `planned`, si viene, es la carga de hoy. Con porcentaje, las repeticiones o la duración
 * salen de la rutina (las de la última sesión solo si `reps` no trae un número) y, si hay RM, el peso sale del RM.
 */
export function prefillFor(reps: string, setNumber: number, lastSessionLogs: SetLog[], planned?: PlannedLoad): Prefill {
  const ref = referenceLog(setNumber, lastSessionLogs)
  const parsed = parseReps(reps)
  const fromRoutine = planned !== undefined && planned.state !== 'none' && parsed.kind !== 'none'
  const result: Prefill = {}
  if (ref?.weightKg !== undefined) result.weightKg = ref.weightKg
  if (!fromRoutine) {
    if (ref?.reps !== undefined) result.reps = ref.reps
    if (ref?.durationSeconds !== undefined) result.durationSeconds = ref.durationSeconds
  }
  if (result.reps === undefined && result.durationSeconds === undefined) {
    if (parsed.kind === 'reps') result.reps = parsed.value
    else if (parsed.kind === 'time') result.durationSeconds = parsed.seconds
  }
  // sin saber cuánto pesa el cuerpo, los kilos de la última vez pueden ser muchos de más
  if (planned?.state === 'unknown') delete result.weightKg
  if (planned?.state === 'ready') {
    const { stepsKg, lowKg } = planned
    // con un porcentaje por serie, las que sobran usan el último
    const kg = stepsKg ? stepsKg[Math.min(setNumber, stepsKg.length) - 1] : lowKg
    // bajo 0 haría falta ayuda, que no se anota como kilos: la casilla queda vacía
    if (kg < 0) delete result.weightKg
    else result.weightKg = kg
  }
  return result
}
