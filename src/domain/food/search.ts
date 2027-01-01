import { exerciseKey } from '../text'
import type { CustomFood, FoodEntry } from '../types'
import { eanId, offCode } from './barcode'
import { per100 } from './customFood'
import { addDays } from './days'
import type { Food } from './types'

/** A food from the table or a custom one, ready to search and log. Values per 100 g. */
export type FoodOption = {
  id: string
  name: string
  synonyms?: string[]
  kcal: number
  protein?: number
  measure: 'g' | 'ml'
  unitName?: string
  unitGrams?: number
  /** Only on those from the table. */
  origin?: Food['origin']
}

/** The amount of the latest entry. */
export type LastAmount = { grams: number; units?: number }
export type SearchResult = FoodOption & { last?: LastAmount }

export const RECENT_DAYS = 90
export const RESULTS_MAX = 50

function customOption(food: CustomFood): FoodOption | undefined {
  const values = per100(food)
  if (!values) return undefined
  return { id: food.id, name: food.name, ...values, measure: food.measure,
    ...(food.portionGrams !== undefined && { unitName: 'porción/porciones', unitGrams: food.portionGrams }) }
}

/** Those from the table and the custom ones that can be used. */
export function foodOptions(table: readonly Food[], customs: readonly CustomFood[]): FoodOption[] {
  return [...table, ...customs.map(customOption).filter((o) => o !== undefined)]
}

const newestFirst = (a: FoodEntry, b: FoodEntry) => b.day.localeCompare(a.day) || b.createdAt.localeCompare(a.createdAt)

/**
 * An `off:` already eaten becomes a food again: name and values of the newest entry, and the serving of the newest
 * one made in units. `entries` are those of a single code.
 */
export function offEntryOption(entries: readonly FoodEntry[]): FoodOption | undefined {
  const sorted = [...entries].sort(newestFirst)
  const newest = sorted[0]
  if (!newest || offCode(newest.foodId) === undefined) return undefined
  const byUnits = sorted.find((e) => e.units)
  return { id: newest.foodId, name: newest.name, kcal: newest.kcalPer100,
    ...(newest.proteinPer100 !== undefined && { protein: newest.proteinPer100 }), measure: newest.measure,
    ...(byUnits?.units && { unitName: 'porción/porciones', unitGrams: byUnits.grams / byUnits.units }) }
}

/** One for each logged `off:`. If there is a custom food for that code, the custom one wins. */
export function offOptions(entries: readonly FoodEntry[], customs: readonly CustomFood[]): FoodOption[] {
  const own = new Set(customs.map((food) => food.id))
  const byId = new Map<string, FoodEntry[]>()
  for (const entry of entries) {
    const code = offCode(entry.foodId)
    if (code === undefined || own.has(eanId(code))) continue
    const group = byId.get(entry.foodId)
    if (group) group.push(entry)
    else byId.set(entry.foodId, [entry])
  }
  return [...byId.values()].map((group) => offEntryOption(group)!)
}

/** What was eaten in the last 90 days, newest to oldest and without repeats. */
export function recentOptions(entries: readonly FoodEntry[], options: readonly FoodOption[], today: string): SearchResult[] {
  const since = addDays(today, 1 - RECENT_DAYS)
  const byId = new Map(options.map((o) => [o.id, o]))
  const found = new Map<string, SearchResult>()
  for (const { foodId, grams, units } of entries.filter((e) => e.day >= since).sort(newestFirst)) {
    const option = byId.get(foodId)
    if (option && !found.has(foodId)) found.set(foodId, { ...option, last: { grams, ...(units !== undefined && { units }) } })
  }
  return [...found.values()]
}

const words = (text: string): string[] => exerciseKey(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean)

// without these, half-typed "descremada" ("des") or "ensalada" ("ens") would bring up everything that says "de" or "en"
const LINKS = new Set(['a', 'al', 'con', 'de', 'en', 'la', 'o', 'sin', 'y'])

/** The singular that may be behind a word typed in the plural. */
const singulars = (word: string): string[] =>
  ['s', 'es'].filter((end) => word.endsWith(end)).map((end) => word.slice(0, -end.length)).filter((w) => !LINKS.has(w))

/** With nothing typed, the recent ones; with something, up to 50 among all. */
export function searchFoods(query: string, options: readonly FoodOption[], entries: readonly FoodEntry[], today: string): SearchResult[] {
  const recent = recentOptions(entries, options, today)
  const asked = words(query)
  if (asked.length === 0) return recent

  const matches = (option: FoodOption) => {
    const own = [option.name, ...(option.synonyms ?? [])].flatMap(words)
    return asked.every((word) => own.some((w) => w.startsWith(word) || singulars(word).includes(w)))
  }
  const eaten = recent.filter(matches)
  const prefix = asked.join(' ')
  const startsWithQuery = (o: FoodOption) => words(o.name).join(' ').startsWith(prefix)
  const rest = options
    .filter((o) => !eaten.some((r) => r.id === o.id) && matches(o))
    .sort((a, b) => Number(startsWithQuery(b)) - Number(startsWithQuery(a)) || a.name.localeCompare(b.name, 'es'))
  return [...eaten, ...rest].slice(0, RESULTS_MAX)
}
