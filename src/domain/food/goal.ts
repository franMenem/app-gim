import type { CalorieGoal, FoodEntry } from '../types'
import { formatInt, parseAmount } from './numbers'
import { dayTotals } from './totals'

export const GOAL_MIN = 1200
export const GOAL_MAX = 6000
export const GOAL_STEP = 50
export const GOAL_ERROR = `Escribí un número entre ${formatInt(GOAL_MIN)} y ${formatInt(GOAL_MAX)}. Menos de ${formatInt(GOAL_MIN)} necesita seguimiento de un profesional.`

/** El objetivo escrito, si se puede guardar. */
export function parseGoal(text: string): number | undefined {
  const value = parseAmount(text)
  if (typeof value !== 'number' || !Number.isInteger(value)) return undefined
  return value >= GOAL_MIN && value <= GOAL_MAX ? value : undefined
}

/** El texto que dejan − y + desde lo escrito; `undefined` si el botón va apagado. */
export function stepGoal(text: string, direction: 1 | -1): string | undefined {
  const value = parseAmount(text)
  if (typeof value !== 'number' || !Number.isInteger(value)) return undefined
  if (direction > 0 ? value >= GOAL_MAX : value <= GOAL_MIN) return undefined
  return formatInt(Math.min(GOAL_MAX, Math.max(GOAL_MIN, value + direction * GOAL_STEP)))
}

/** El registro que vale ese día. `undefined`: nunca hubo; sin `kcal`: está puesto sin objetivo. */
export function currentGoal(goals: readonly CalorieGoal[], day: string): CalorieGoal | undefined {
  let current: CalorieGoal | undefined
  for (const goal of goals) if (goal.day <= day && (!current || goal.day > current.day)) current = goal
  return current
}

export const goalFor = (goals: readonly CalorieGoal[], day: string): number | undefined => currentGoal(goals, day)?.kcal

export type DaySummary = {
  headline: string
  /** Parte llena de la barra, de 0 a 1; sin ella no hay barra. */
  bar?: number
  detail?: string
  /** Enlace a Objetivo, con el texto que va antes si lo lleva. */
  link?: { lead?: string; label: string }
}

/** `entries` son las anotaciones de `day`. */
export function daySummary(entries: readonly FoodEntry[], goals: readonly CalorieGoal[], day: string, today: string): DaySummary {
  const isToday = day === today
  if (!isToday && entries.length === 0) return { headline: 'No anotaste nada' }
  const { kcal } = dayTotals(entries)
  const current = currentGoal(goals, day)
  const goal = current?.kcal
  if (goal === undefined) {
    if (!isToday) return { headline: `${formatInt(kcal)} kcal` }
    const link = current ? { label: 'Poner un objetivo' } : { lead: 'Todavía sin objetivo', label: 'Poner uno' }
    return { headline: `${formatInt(kcal)} kcal hoy`, link }
  }
  const bar = Math.min(1, kcal / goal)
  if (!isToday) return { headline: `${formatInt(kcal)} kcal`, bar, detail: `Tu objetivo era ${formatInt(goal)}` }
  const headline = kcal > goal ? `${formatInt(kcal - goal)} kcal sobre tu objetivo` : `${formatInt(goal - kcal)} kcal te faltan`
  return { headline, bar, detail: `Comiste ${formatInt(kcal)} de ${formatInt(goal)}` }
}
