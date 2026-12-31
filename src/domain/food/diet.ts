import { newId } from '../../lib/id'
import type { DietDay, DietItem, DietOption, FoodEntry, FoodMark } from '../types'
import { entryData, type EntryData } from './amount'
import { toDate } from './days'
import type { FoodOption } from './search'
import { MEALS, type Meal } from './totals'

/* The diet: which day type applies, what each line says today and how it is logged. */

/* Screen limits: the backup and the server do not validate them, so a future change does not block old rows. */
export const LINE_MAX = 120
export const ITEMS_MAX = 200
export const NAME_MAX = 80
export const NOTES_MAX = 5000
/** The single row of guidelines. */
export const NOTE_ID = 'pautas'
export const FIRST_NAME = 'Mi dieta'

/** A notice for the person: it is shown as is. */
export class DietError extends Error {}
export const DIET_GONE = 'Esa dieta ya no está.'
export const OPTION_GONE = 'Esa opción ya no está.'
export const ITEM_GONE = 'Ese alimento ya no está.'
export const DIET_FULL = `Llegaste a ${ITEMS_MAX} alimentos.`

/** What was picked by hand for a date: the id of a day type, or none. */
export type DietChoice = string | 'none'

/** In the order they are shown; it also breaks the tie for a weekday that ended up in two. */
export const byPosition = (a: DietDay, b: DietDay): number => a.position - b.position || a.id.localeCompare(b.id)

/** 1 Monday .. 7 Sunday. */
const weekday = (date: string): number => ((toDate(date).getDay() + 6) % 7) + 1

/** With a single day type it is that one, every day: the marked days only count once there are more. */
export function dietDayFor(days: readonly DietDay[], date: string, choice?: DietChoice): DietDay | undefined {
  if (choice === 'none') return undefined
  if (days.length <= 1) return days[0]
  const sorted = [...days].sort(byPosition)
  return sorted.find((day) => day.id === choice)
    ?? sorted.find((day) => day.weekdays.includes(weekday(date)))
    ?? sorted.find((day) => day.weekdays.length === 0)
}

export const optionsOf = (day: Pick<DietDay, 'meals'>, meal: Meal): DietOption[] => day.meals[meal] ?? []

/** All the lines, including those of a meal this version does not know. */
export const countItems = (day: Pick<DietDay, 'meals'>): number =>
  Object.values(day.meals).flatMap((options) => options ?? []).reduce((sum, option) => sum + option.items.length, 0)

/** How many diet and guidelines rows have something written: a diet with no foods or empty guidelines are not data. */
export const dietWritten = (days: ReadonlyArray<Pick<DietDay, 'meals'>>, notes: ReadonlyArray<{ text: string }>): number =>
  days.filter((day) => countItems(day) > 0).length + notes.filter((note) => note.text.trim()).length

export const hasFood = (days: readonly DietDay[]): boolean => days.some((day) => countItems(day) > 0)

export function findItem(day: Pick<DietDay, 'meals'>, itemId: string): { meal: Meal; item: DietItem } | undefined {
  for (const { id: meal } of MEALS) {
    for (const option of optionsOf(day, meal)) {
      const item = option.items.find((i) => i.id === itemId)
      if (item) return { meal, item }
    }
  }
}

/** With an amount, that food wherever it comes from; without an amount, that same line. */
export function isNoted(item: DietItem, meal: Meal, entries: readonly FoodEntry[], marks: readonly FoodMark[]): boolean {
  return item.foodId === undefined
    ? marks.some((m) => m.meal === meal && m.itemId === item.id)
    : entries.some((e) => e.meal === meal && e.foodId === item.foodId)
}

/** The copy saved in a line with an amount, as a food; the unit's weight comes from `grams / units`. */
export function itemOption(item: DietItem): FoodOption {
  return {
    id: item.foodId!,
    name: item.name,
    kcal: item.kcalPer100!,
    ...(item.proteinPer100 !== undefined && { protein: item.proteinPer100 }),
    measure: item.measure!,
    ...(item.units !== undefined && { unitName: item.unitName, unitGrams: item.grams! / item.units }),
  }
}

/**
 * What a line says today. With an amount: the current values of the food (or the copy, if it no longer exists) and the
 * same amount: the units if the line has them and the food still has a unit; otherwise, the grams.
 */
export function itemData(item: DietItem, options: readonly FoodOption[]): { name: string; data?: EntryData } {
  if (item.foodId === undefined) return { name: item.name }
  const option = options.find((o) => o.id === item.foodId) ?? itemOption(item)
  const byUnits = item.units !== undefined && option.unitGrams !== undefined
  const grams = byUnits ? item.units! * option.unitGrams! : item.grams!
  // without `amountError`: a saved line is shown even if today it exceeds the screen's limit
  const data: EntryData = {
    foodId: option.id,
    name: option.name,
    grams,
    kcalPer100: option.kcal,
    ...(option.protein !== undefined && { proteinPer100: option.protein }),
    measure: option.measure,
    ...(byUnits && { units: item.units, unitName: option.unitName }),
  }
  return { name: data.name, data }
}

/** A line with an amount, from what the amount screen builds (see `entryData`). */
export const itemFrom = (data: NonNullable<ReturnType<typeof entryData>>): DietItem => ({ id: newId(), ...data })

export type NewEntry = EntryData & { day: string; meal: Meal }
export type NewMark = { day: string; meal: Meal; name: string; itemId: string }
export type NewNoted = NewEntry | NewMark
export const isMark = (noted: NewNoted): noted is NewMark => 'itemId' in noted

/** What is logged from those lines, in their order. */
export function toNoted(items: readonly DietItem[], day: string, meal: Meal, options: readonly FoodOption[]): NewNoted[] {
  return items.map((item) => {
    const { name, data } = itemData(item, options)
    return data ? { day, meal, ...data } : { day, meal, name, itemId: item.id }
  })
}

/** The diet that comes out of a logged day: one option per meal, up to `ITEMS_MAX`. "Otras" is not copied. */
export function fromNoted(entries: readonly FoodEntry[], marks: readonly FoodMark[]): DietDay['meals'] {
  const noted = [...entries, ...marks].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const meals: DietDay['meals'] = {}
  let left = ITEMS_MAX
  for (const { id: meal } of MEALS) {
    const items = noted.filter((n) => n.meal === meal).slice(0, left).map((n): DietItem => {
      if ('itemId' in n) return { id: newId(), name: n.name }
      const { foodId, name, grams, kcalPer100, proteinPer100, units, unitName, measure } = n
      return { id: newId(), foodId, name, grams, kcalPer100, measure,
        ...(proteinPer100 !== undefined && { proteinPer100 }), ...(units !== undefined && { units, unitName }) }
    })
    left -= items.length
    if (items.length > 0) meals[meal] = [{ id: newId(), items }]
  }
  return meals
}

/** Cuts without leaving half an emoji: the server rejects the row. */
const cut = (text: string, max: number): string =>
  text.slice(0, /[\uD800-\uDBFF]/.test(text.charAt(max - 1)) && text.length > max ? max - 1 : max)

/** One food without an amount for each written line. */
export function linesToItems(text: string): DietItem[] {
  return text.split(/\r?\n/).map((line) => cut(line.trim(), LINE_MAX).trim()).filter(Boolean)
    .map((name) => ({ id: newId(), name }))
}

export const tooLong = (text: string): boolean => text.split(/\r?\n/).some((line) => line.trim().length > LINE_MAX)

/** The day types that change when a weekday is marked or unmarked: it belongs to only one. */
export function toggleWeekday(days: readonly DietDay[], id: string, day: number): DietDay[] {
  const marked = !days.find((d) => d.id === id)?.weekdays.includes(day)
  return days.flatMap((d) => {
    const has = d.weekdays.includes(day)
    if (d.id === id) return [{ ...d, weekdays: has ? d.weekdays.filter((w) => w !== day) : [...d.weekdays, day].sort() }]
    return marked && has ? [{ ...d, weekdays: d.weekdays.filter((w) => w !== day) }] : []
  })
}

export function newDayName(days: ReadonlyArray<Pick<DietDay, 'name'>>): string {
  let n = days.length + 1
  while (days.some((d) => d.name === `Día ${n}`)) n += 1
  return `Día ${n}`
}

const COPY = ' (copia)'
export const copyName = (name: string): string => `${cut(name, NAME_MAX - COPY.length)}${COPY}`
