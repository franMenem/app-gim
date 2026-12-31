/**
 * Bodyweight exercises (pull-ups, dips). A 1RM always stores the added weight; bodyweight is not copied anywhere:
 * it is looked up here, on read, so that correcting one weight corrects everything that depended on it.
 */
import type { ExerciseNames } from './aliases'
import type { RmBase } from './load'
import { formatDayMonth } from '../lib/format'
import { localDay } from './reminders'
import { formatWeight } from './text'
import type { BodyWeight, BodyweightExercise, ExerciseMax } from './types'

/** The body data of an exercise that is flagged and has some weight logged. */
export type Body = {
  /** The current weight: the latest one logged up to today. */
  nowKg: number
  /** The day of that weight, only if it is not today. */
  since?: string
  /** The weight for the day, on this phone, of a date and time. */
  kgAt(stamp: string): number
}

/** `unknown`: the profile could not be read, so it is not known which exercises count the body, or with how much. */
export type BodyState = Body | 'unknown'
export type BodyInfo = { marked: boolean; body?: BodyState }
export type BodyResolver = (exerciseName: string) => BodyInfo

/** The current 1RM as it is read. */
export type Rm = {
  /** Without counting the body, a 1RM of 0 is not valid: it is absent here. */
  max?: ExerciseMax
  /** Counting the body, a 1RM without the flag: it is read as before, added weight only. */
  old: boolean
  /** The kilos shown as today's 1RM: the added weight. */
  addedKg?: number
  totalKg?: number
  /** How much assistance would be needed if the total does not reach the current weight. */
  missingKg?: number
  /** It counts the body and it is not known how much: there are no kilos to show. */
  unknown?: boolean
  /** What the percentages are calculated on. */
  base?: RmBase
}

/** Without the leftover from adding decimals, so 30 + 80.3 is 110.3 and an exact 0 is 0. */
export const cleanKg = (kg: number): number => Math.round(kg * 1e6) / 1e6
/** To the nearest half kilo. */
export const halfKg = (kg: number): number => Math.round(cleanKg(kg) * 2) / 2

/** The latest one logged up to `day`; if there is no earlier one, the first one after it. */
export function weightOn(weights: BodyWeight[], day: string): BodyWeight | undefined {
  const sorted = [...weights].sort((a, b) => a.day.localeCompare(b.day))
  return sorted.filter((w) => w.day <= day).pop() ?? sorted[0]
}

export const bodyKgOn = (weights: BodyWeight[], day: string): number | undefined => weightOn(weights, day)?.kg

const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000

/** Once these days have passed, the current weight is asked for before saving a 1RM. */
const STALE_DAYS = 30
export const isStale = (weight: BodyWeight, today: string): boolean => dayNumber(today) - dayNumber(weight.day) > STALE_DAYS

/** The logged one closest in date, if `kg` differs from it by more than 10%: there is probably a typo. */
export function farWeight(weights: BodyWeight[], day: string, kg: number): BodyWeight | undefined {
  const distance = (w: BodyWeight) => Math.abs(dayNumber(w.day) - dayNumber(day))
  const nearest = [...weights].sort((a, b) => distance(a) - distance(b) || b.day.localeCompare(a.day))[0]
  return nearest && cleanKg(Math.abs(kg - nearest.kg)) > cleanKg(nearest.kg * 0.1) ? nearest : undefined
}

/** With no weight logged at all there is no body to count. */
export function bodyFrom(weights: BodyWeight[], now: Date): Body | undefined {
  const today = localDay(now)
  const current = weightOn(weights, today)
  if (!current) return undefined
  return {
    nowKg: current.kg,
    ...(current.day === today ? {} : { since: current.day }),
    kgAt: (stamp) => bodyKgOn(weights, localDay(new Date(stamp)))!,
  }
}

export function bodyResolver(
  weights: BodyWeight[], marks: BodyweightExercise[], names: ExerciseNames, now: Date,
): BodyResolver {
  const marked = new Set(marks.map((mark) => mark.id))
  const body = bodyFrom(weights, now)
  return (exerciseName) => {
    // with a previous name flagged, the exercise is flagged
    const isMarked = names.keysOf(exerciseName).some((key) => marked.has(key))
    return isMarked && body ? { marked: true, body } : { marked: isMarked }
  }
}

/** What is known about any exercise when the profile cannot be read. */
export const unreadBody: BodyResolver = () => ({ marked: false, body: 'unknown' })

export function rmOf(max: ExerciseMax | undefined, state: BodyState | undefined): Rm {
  if (state === 'unknown' && max?.countsBody) return { max, old: false, unknown: true, base: 'unknown' }
  const body = state === 'unknown' ? undefined : state
  if (max && body && max.countsBody) {
    const totalKg = cleanKg(max.weightKg + body.kgAt(max.setAt))
    const missingKg = halfKg(body.nowKg - totalKg)
    return {
      max, old: false, totalKg,
      addedKg: Math.max(0, halfKg(totalKg - body.nowKg)),
      ...(missingKg > 0 ? { missingKg } : {}),
      base: { totalKg, bodyKg: body.nowKg, ...(body.since ? { since: body.since } : {}) },
    }
  }
  if (!max || !(max.weightKg > 0)) return { old: false }
  return { max, old: body !== undefined, addedKg: max.weightKg, base: max.weightKg }
}

/** "85% de tu RM: 110 kg en total. Hoy pesás 80 kg."; without a percentage, "RM: 110 kg en total. …". */
export function rmLine({ totalKg, base }: Pick<Rm, 'totalKg' | 'base'>, percent?: string): string | undefined {
  if (totalKg === undefined || typeof base !== 'object') return undefined
  const subject = percent === undefined ? 'RM' : `${percent} de tu RM`
  const weight = `${formatWeight(base.bodyKg)} kg`
  // noon of that day, so the time zone does not shift it to the previous one
  const own = base.since === undefined ? `Hoy pesás ${weight}.` : `Tu último peso: ${weight}, del ${formatDayMonth(`${base.since}T12:00:00`)}.`
  return `${subject}: ${formatWeight(totalKg)} kg en total. ${own}`
}
