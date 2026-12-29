/**
 * Los ejercicios con peso corporal (dominadas, fondos). Un RM guarda siempre el lastre; el peso corporal no se copia en
 * ningún lado: se busca acá, al leer, así corregir un peso corrige todo lo que dependía de él.
 */
import type { ExerciseNames } from './aliases'
import type { RmBase } from './load'
import { localDay } from './reminders'
import { formatWeight } from './text'
import type { BodyWeight, BodyweightExercise, ExerciseMax } from './types'

/** El cuerpo de un ejercicio marcado y con algún peso cargado. */
export type Body = {
  /** El peso actual: el último cargado hasta hoy. */
  nowKg: number
  /** El del día, en este teléfono, de una fecha y hora. */
  kgAt(stamp: string): number
}

export type BodyInfo = { marked: boolean; body?: Body }
export type BodyResolver = (exerciseName: string) => BodyInfo

/** El RM vigente tal como se lee. */
export type Rm = {
  /** Sin contar el cuerpo, un RM de 0 no vale: acá no está. */
  max?: ExerciseMax
  /** Contando el cuerpo, un RM sin marca: se lee como antes, solo lastre. */
  old: boolean
  /** Los kilos que se muestran como RM de hoy: el lastre. */
  lastreKg?: number
  totalKg?: number
  /** Cuánta ayuda faltaría si el total no llega al peso actual. */
  missingKg?: number
  /** Sobre qué se calculan los porcentajes. */
  base?: RmBase
}

/** Sin el resto de sumar decimales, así 30 + 80,3 es 110,3 y un 0 exacto es 0. */
export const cleanKg = (kg: number): number => Math.round(kg * 1e6) / 1e6
/** Al medio kilo más cercano. */
export const halfKg = (kg: number): number => Math.round(cleanKg(kg) * 2) / 2

/** El último cargado hasta `day`; si no hay anterior, el primero posterior. */
export function bodyKgOn(weights: BodyWeight[], day: string): number | undefined {
  const sorted = [...weights].sort((a, b) => a.day.localeCompare(b.day))
  return (sorted.filter((w) => w.day <= day).pop() ?? sorted[0])?.kg
}

/** Sin ningún peso cargado no hay cuerpo que contar. */
export function bodyFrom(weights: BodyWeight[], now: Date): Body | undefined {
  const nowKg = bodyKgOn(weights, localDay(now))
  return nowKg === undefined ? undefined : { nowKg, kgAt: (stamp) => bodyKgOn(weights, localDay(new Date(stamp)))! }
}

export function bodyResolver(
  weights: BodyWeight[], marks: BodyweightExercise[], names: ExerciseNames, now: Date,
): BodyResolver {
  const marked = new Set(marks.map((mark) => mark.id))
  const body = bodyFrom(weights, now)
  return (exerciseName) => {
    // con un nombre anterior marcado, el ejercicio está marcado
    const isMarked = names.keysOf(exerciseName).some((key) => marked.has(key))
    return isMarked && body ? { marked: true, body } : { marked: isMarked }
  }
}

export function rmOf(max: ExerciseMax | undefined, body: Body | undefined): Rm {
  if (max && body && max.countsBody) {
    const totalKg = cleanKg(max.weightKg + body.kgAt(max.setAt))
    const missingKg = halfKg(body.nowKg - totalKg)
    return {
      max, old: false, totalKg,
      lastreKg: Math.max(0, halfKg(totalKg - body.nowKg)),
      ...(missingKg > 0 ? { missingKg } : {}),
      base: { totalKg, bodyKg: body.nowKg },
    }
  }
  if (!max || !(max.weightKg > 0)) return { old: false }
  return { max, old: body !== undefined, lastreKg: max.weightKg, base: max.weightKg }
}

/** "85% de tu RM: 110 kg en total. Hoy pesás 80 kg."; sin porcentaje, "RM: 110 kg en total. …". */
export function rmLine({ totalKg, base }: Pick<Rm, 'totalKg' | 'base'>, percent?: string): string | undefined {
  if (totalKg === undefined || typeof base !== 'object') return undefined
  const subject = percent === undefined ? 'RM' : `${percent} de tu RM`
  return `${subject}: ${formatWeight(totalKg)} kg en total. Hoy pesás ${formatWeight(base.bodyKg)} kg.`
}
