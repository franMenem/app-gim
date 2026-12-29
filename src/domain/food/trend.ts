import type { CalorieGoal, FoodEntry } from '../types'
import { formatDayMonth, formatShortDate } from '../../lib/format'
import { addDays, toDate, weekStart } from './days'
import { goalFor } from './goal'
import { formatInt } from './numbers'
import { dayTotals } from './totals'

/** 'days': 2 semanas. 'weeks': 3 meses. */
export type TrendRange = 'days' | 'weeks'
/**
 * Sin `kcal` no hay barra; sin `goal`, la línea del objetivo se corta. `noTotal`: hay algo anotado sin calorías y
 * por eso no hay barra ('today': lo único es de hoy, que todavía no promedia). `partial`: la semana dejó días afuera.
 */
export type TrendBar = { from: string; to: string; kcal?: number; goal?: number; isToday: boolean; noTotal?: 'day' | 'today'; partial?: true }
/** `incomplete`: algún día a la vista no tiene total. */
export type Trend = { bars: TrendBar[]; reference?: string; emptyText?: string; incomplete?: true }
/** De lo anotado sin cantidad acá solo importa el día. */
type Marked = ReadonlyArray<{ day: string }>

const DAYS = 14
const WEEKS = 13
const AVERAGE_DAYS = 7

/** Las kcal de cada día anotado. Un día con algo sin calorías no tiene total. */
function kcalByDay(entries: readonly FoodEntry[], marked: ReadonlySet<string>): Map<string, number> {
  const byDay = new Map<string, FoodEntry[]>()
  for (const e of entries) if (!marked.has(e.day)) byDay.set(e.day, [...(byDay.get(e.day) ?? []), e])
  return new Map([...byDay].map(([day, list]) => [day, dayTotals(list).kcal]))
}

const some = (days: ReadonlySet<string>, from: string, to: string): boolean => [...days].some((day) => day >= from && day <= to)

/** Promedio de los días anotados entre `from` y `to`, ambos incluidos. */
function average(totals: Map<string, number>, from: string, to: string): { kcal?: number; days: number } {
  const values = [...totals].filter(([day]) => day >= from && day <= to).map(([, kcal]) => kcal)
  if (values.length === 0) return { days: 0 }
  return { kcal: Math.round(values.reduce((a, b) => a + b, 0) / values.length), days: values.length }
}

/** El primer día que miran las barras de 3 meses; alcanza también para las de 2 semanas y el promedio. */
export const trendStart = (today: string): string => addDays(weekStart(today), 7 * (1 - WEEKS))

/** Lo que dice una barra al tocarla y a un lector de pantalla. */
export function barText({ from, kcal, noTotal, partial }: TrendBar, range: TrendRange): string {
  const date = range === 'days' ? formatShortDate(toDate(from)) : `Semana del ${formatDayMonth(toDate(from))}`
  if (noTotal) return `${date}: ${noTotal === 'today' ? 'anotado hoy, todavía sin promedio' : 'anotado, sin total de calorías'}`
  if (kcal === undefined) return `${date}: sin anotar`
  return `${date}: ${formatInt(kcal)} kcal${range === 'weeks' ? ` por día${partial ? ' con total' : ''}` : ''}`
}

export function trend(range: TrendRange, entries: readonly FoodEntry[], goals: readonly CalorieGoal[], today: string, marks: Marked = []): Trend {
  const marked = new Set(marks.map((m) => m.day))
  const totals = kcalByDay(entries, marked)
  const bar = (from: string, to: string, kcal: number | undefined, more?: Pick<TrendBar, 'noTotal' | 'partial'>): TrendBar =>
    ({ from, to, kcal, goal: goalFor(goals, to), isToday: from === today, ...more })

  const week = (monday: string): TrendBar => {
    const sunday = addDays(monday, 6)
    const yesterday = addDays(today, -1) // hoy no entra
    const until = sunday < yesterday ? sunday : yesterday
    const { kcal } = average(totals, monday, until)
    const left = some(marked, monday, until)
    const noTotal = kcal !== undefined ? undefined : left ? 'day' : marked.has(today) && today >= monday && today <= sunday ? 'today' : undefined
    const more = { ...(noTotal && { noTotal } as const), ...(kcal !== undefined && left && { partial: true } as const) }
    return { ...bar(monday, sunday, kcal, more), isToday: false }
  }

  const bars = range === 'days'
    ? Array.from({ length: DAYS }, (_, i) => {
        const day = addDays(today, i + 1 - DAYS)
        return bar(day, day, totals.get(day), marked.has(day) ? { noTotal: 'day' } : undefined)
      })
    : Array.from({ length: WEEKS }, (_, i) => week(addDays(trendStart(today), 7 * i)))

  const goalsShown = new Set(bars.flatMap((b) => b.goal ?? []))
  const [only] = goalsShown
  return {
    bars,
    ...(goalsShown.size > 0 && { reference: goalsShown.size === 1 ? `Objetivo: ${formatInt(only)}` : 'Tu objetivo' }),
    ...(bars.every((b) => b.kcal === undefined && !b.noTotal) && { emptyText: 'Cuando anotes lo que comés, acá vas a ver cómo viene.' }),
    ...(some(marked, bars[0].from, today) && { incomplete: true as const }),
  }
}

/** Los 7 días anteriores a hoy. */
export function weekAverage(entries: readonly FoodEntry[], today: string, marks: Marked = []): { kcal?: number; text: string } {
  const marked = new Set(marks.map((m) => m.day))
  const from = addDays(today, -AVERAGE_DAYS)
  const to = addDays(today, -1)
  const { kcal, days } = average(kcalByDay(entries, marked), from, to)
  if (some(marked, from, to)) return { ...(kcal !== undefined && { kcal }), text: `${days} de ${AVERAGE_DAYS} días con total` }
  if (kcal === undefined) return { text: 'Todavía no hay días para promediar.' }
  return { kcal, text: `${days} de ${AVERAGE_DAYS} días anotados` }
}
