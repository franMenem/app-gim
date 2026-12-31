import type { PlannedLoad } from './load'
import { parseReps } from './text'
import type { SetLog } from './types'

export type Prefill = { weightKg?: number; reps?: number; durationSeconds?: number }

/** The set from history that corresponds to set `setNumber`: that one, or the closest earlier, or the first later. */
function referenceLog(setNumber: number, logs: SetLog[]): SetLog | undefined {
  const sorted = [...logs].sort((a, b) => a.setNumber - b.setNumber || a.doneAt.localeCompare(b.doneAt))
  const exact = sorted.filter((l) => l.setNumber === setNumber)
  if (exact.length) return exact[exact.length - 1]
  const before = sorted.filter((l) => l.setNumber < setNumber)
  if (before.length) return before[before.length - 1]
  return sorted[0]
}

/**
 * Weight and reps (or duration) that set `setNumber` is prefilled with. `lastSessionLogs` are the sets of the last
 * session with that exercise; `planned`, if given, is today's load. With a percentage, the reps or the duration come
 * from the routine (the last session's only if `reps` has no number) and, if there is a 1RM, the weight comes from
 * it.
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
  // without knowing how much the body weighs, last time's kilos may be far too many
  if (planned?.state === 'unknown') delete result.weightKg
  if (planned?.state === 'ready') {
    const { stepsKg, lowKg } = planned
    // with one percentage per set, the extra ones use the last
    const kg = stepsKg ? stepsKg[Math.min(setNumber, stepsKg.length) - 1] : lowKg
    // below 0 assistance would be needed, which is not logged as kilos: the box stays empty
    if (kg < 0) delete result.weightKg
    else result.weightKg = kg
  }
  return result
}
