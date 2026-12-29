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

/** El enlace que va cuando hoy no hay un objetivo. */
const noGoalLink = (current: CalorieGoal | undefined): NonNullable<DaySummary['link']> =>
  (current ? { label: 'Poner un objetivo' } : { lead: 'Todavía sin objetivo', label: 'Poner uno' })

/** Con cosas anotadas sin calorías no se sabe el total: ni barra, ni lo que falta o sobra. */
function incompleteSummary(entries: readonly FoodEntry[], current: CalorieGoal | undefined, isToday: boolean, marks: number): DaySummary {
  const goal = current?.kcal === undefined ? undefined : `Tu objetivo: ${formatInt(current.kcal)}`
  const none = entries.length === 0
  const headline = none
    ? `${marks} ${marks === 1 ? 'anotado' : 'anotados'} sin calorías`
    : `Al menos ${formatInt(dayTotals(entries).kcal)} kcal`
  const detail = [...(none ? [] : [`${marks} sin calorías`]), ...(goal ? [goal] : [])].join(' · ')
  return { headline, ...(detail && { detail }), ...(!goal && isToday && { link: noGoalLink(current) }) }
}

/** `entries` son las anotaciones de `day`, y `marks`, cuántas cosas se anotaron ese día sin cantidad. */
export function daySummary(entries: readonly FoodEntry[], goals: readonly CalorieGoal[], day: string, today: string, marks = 0): DaySummary {
  const isToday = day === today
  if (marks > 0) return incompleteSummary(entries, currentGoal(goals, day), isToday, marks)
  if (!isToday && entries.length === 0) return { headline: 'No anotaste nada' }
  const { kcal } = dayTotals(entries)
  const current = currentGoal(goals, day)
  const goal = current?.kcal
  if (goal === undefined) {
    if (!isToday) return { headline: `${formatInt(kcal)} kcal` }
    return { headline: `${formatInt(kcal)} kcal hoy`, link: noGoalLink(current) }
  }
  const bar = Math.min(1, kcal / goal)
  if (!isToday) return { headline: `${formatInt(kcal)} kcal`, bar, detail: `Tu objetivo era ${formatInt(goal)}` }
  const headline = kcal > goal ? `${formatInt(kcal - goal)} kcal sobre tu objetivo` : `${formatInt(goal - kcal)} kcal te faltan`
  return { headline, bar, detail: `Comiste ${formatInt(kcal)} de ${formatInt(goal)}` }
}
