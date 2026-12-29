import type { CalorieGoal, FoodEntry } from '../types'
import { formatDayMonth, formatShortDate } from '../../lib/format'
import { addDays, toDate, weekStart } from './days'
import { goalFor } from './goal'
import { formatInt } from './numbers'
import { dayTotals } from './totals'

/** 'days': 2 semanas. 'weeks': 3 meses. */
export type TrendRange = 'days' | 'weeks'
/** Sin `kcal` no hay barra; sin `goal`, la línea del objetivo se corta. */
export type TrendBar = { from: string; to: string; kcal?: number; goal?: number; isToday: boolean }
export type Trend = { bars: TrendBar[]; reference?: string; emptyText?: string }

const DAYS = 14
const WEEKS = 13
const AVERAGE_DAYS = 7

/** Las kcal de cada día anotado. */
function kcalByDay(entries: readonly FoodEntry[]): Map<string, number> {
  const byDay = new Map<string, FoodEntry[]>()
  for (const e of entries) byDay.set(e.day, [...(byDay.get(e.day) ?? []), e])
  return new Map([...byDay].map(([day, list]) => [day, dayTotals(list).kcal]))
}

/** Promedio de los días anotados entre `from` y `to`, ambos incluidos. */
function average(totals: Map<string, number>, from: string, to: string): { kcal?: number; days: number } {
  const values = [...totals].filter(([day]) => day >= from && day <= to).map(([, kcal]) => kcal)
  if (values.length === 0) return { days: 0 }
  return { kcal: Math.round(values.reduce((a, b) => a + b, 0) / values.length), days: values.length }
}

/** El primer día que miran las barras de 3 meses; alcanza también para las de 2 semanas y el promedio. */
export const trendStart = (today: string): string => addDays(weekStart(today), 7 * (1 - WEEKS))

/** Lo que dice una barra al tocarla y a un lector de pantalla. */
export function barText({ from, kcal }: TrendBar, range: TrendRange): string {
  const date = range === 'days' ? formatShortDate(toDate(from)) : `Semana del ${formatDayMonth(toDate(from))}`
  if (kcal === undefined) return `${date}: sin anotar`
  return `${date}: ${formatInt(kcal)} kcal${range === 'weeks' ? ' por día' : ''}`
}

export function trend(range: TrendRange, entries: readonly FoodEntry[], goals: readonly CalorieGoal[], today: string): Trend {
  const totals = kcalByDay(entries)
  const bar = (from: string, to: string, kcal: number | undefined): TrendBar =>
    ({ from, to, kcal, goal: goalFor(goals, to), isToday: from === today })

  const bars = range === 'days'
    ? Array.from({ length: DAYS }, (_, i) => {
        const day = addDays(today, i + 1 - DAYS)
        return bar(day, day, totals.get(day))
      })
    : Array.from({ length: WEEKS }, (_, i) => {
        const monday = addDays(trendStart(today), 7 * i)
        const sunday = addDays(monday, 6)
        const yesterday = addDays(today, -1) // hoy no entra
        return { ...bar(monday, sunday, average(totals, monday, sunday < yesterday ? sunday : yesterday).kcal), isToday: false }
      })

  const goalsShown = new Set(bars.flatMap((b) => b.goal ?? []))
  const [only] = goalsShown
  return {
    bars,
    ...(goalsShown.size > 0 && { reference: goalsShown.size === 1 ? `Objetivo: ${formatInt(only)}` : 'Tu objetivo' }),
    ...(bars.every((b) => b.kcal === undefined) && { emptyText: 'Cuando anotes lo que comés, acá vas a ver cómo viene.' }),
  }
}

/** Los 7 días anteriores a hoy. */
export function weekAverage(entries: readonly FoodEntry[], today: string): { kcal?: number; text: string } {
  const { kcal, days } = average(kcalByDay(entries), addDays(today, -AVERAGE_DAYS), addDays(today, -1))
  if (kcal === undefined) return { text: 'Todavía no hay días para promediar.' }
  return { kcal, text: `${days} de ${AVERAGE_DAYS} días anotados` }
}
