/** El agua del día: sumar, deshacer, objetivo, tamaños y los últimos días. Sin base ni pantallas. */
import { addDays } from './food/days'
import { currentGoal } from './food/goal'
import { formatInt, parseAmount } from './food/numbers'
import type { WaterGoal, WaterLog } from './types'

export const GOAL_MIN = 250
export const GOAL_MAX = 6000
export const GOAL_STEP = 250
export const SIZE_MIN = 50
export const SIZE_MAX = 2000
export const GOAL_ERROR = `Escribí un número entre ${formatInt(GOAL_MIN)} y ${formatInt(GOAL_MAX)}.`
export const SIZE_ERROR = `Escribí un número entre ${formatInt(SIZE_MIN)} y ${formatInt(SIZE_MAX)}.`

/**
 * La fila de los objetivos que guarda el vaso y la botella. Es el día más viejo posible y no lleva `ml`, así que
 * nunca le gana a un objetivo; aparte de las filas de cada día, cambiar un tamaño no reescribe el objetivo.
 */
export const SIZES_ID = '0001-01-01'
export type Sizes = { glassMl: number; bottleMl: number }
export const DEFAULT_SIZES: Sizes = { glassMl: 250, bottleMl: 500 }

export function sizesOf(goals: readonly WaterGoal[]): Sizes {
  const row = goals.find(g => g.id === SIZES_ID)
  return { glassMl: row?.glassMl ?? DEFAULT_SIZES.glassMl, bottleMl: row?.bottleMl ?? DEFAULT_SIZES.bottleMl }
}

export const waterGoalFor = (goals: readonly WaterGoal[], day: string): number | undefined => currentGoal(goals, day)?.ml

export const totalMl = (logs: readonly WaterLog[]): number => logs.reduce((sum, log) => sum + log.ml, 0)

/** Del más viejo al más nuevo; con la misma hora, por `id`. */
export const byTime = (a: WaterLog, b: WaterLog): number =>
  a.createdAt.localeCompare(b.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

export const lastLog = (logs: readonly WaterLog[]): WaterLog | undefined => [...logs].sort(byTime)[logs.length - 1]

function parseWithin(text: string, min: number, max: number): number | undefined {
  const value = parseAmount(text)
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : undefined
}

export const parseWaterGoal = (text: string): number | undefined => parseWithin(text, GOAL_MIN, GOAL_MAX)
export const parseSize = (text: string): number | undefined => parseWithin(text, SIZE_MIN, SIZE_MAX)

/** El texto que dejan − y + desde lo escrito; `undefined` si el botón va apagado. */
export function stepWaterGoal(text: string, direction: 1 | -1): string | undefined {
  const value = parseAmount(text)
  if (typeof value !== 'number' || !Number.isInteger(value)) return undefined
  if (direction > 0 ? value >= GOAL_MAX : value <= GOAL_MIN) return undefined
  return formatInt(Math.min(GOAL_MAX, Math.max(GOAL_MIN, value + direction * GOAL_STEP)))
}

export const HISTORY_DAYS = 14
const AVERAGE_DAYS = 7

export type WaterDay = { day: string; ml: number | undefined; goal: number | undefined }
export type WaterHistory = { days: WaterDay[]; average?: { ml: number; logged: number } }

/** Los días anteriores a `today`, de ayer para atrás. El promedio es de los anotados de la última semana. */
export function waterHistory(logs: readonly WaterLog[], goals: readonly WaterGoal[], today: string): WaterHistory {
  const totals = new Map<string, number>()
  for (const { day, ml } of logs) totals.set(day, (totals.get(day) ?? 0) + ml)
  const days = Array.from({ length: HISTORY_DAYS }, (_, i) => {
    const day = addDays(today, -1 - i)
    return { day, ml: totals.get(day), goal: waterGoalFor(goals, day) }
  })
  const noted = days.slice(0, AVERAGE_DAYS).flatMap(d => (d.ml === undefined ? [] : [d.ml]))
  if (noted.length === 0) return { days }
  return { days, average: { ml: Math.round(noted.reduce((a, b) => a + b, 0) / noted.length), logged: noted.length } }
}
