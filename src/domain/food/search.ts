import { exerciseKey } from '../text'
import type { CustomFood, FoodEntry } from '../types'
import { eanId, offCode } from './barcode'
import { per100 } from './customFood'
import { addDays } from './days'
import type { Food } from './types'

/** Un alimento de la tabla o propio, listo para buscar y anotar. Valores cada 100 g. */
export type FoodOption = {
  id: string
  name: string
  synonyms?: string[]
  kcal: number
  protein?: number
  measure: 'g' | 'ml'
  unitName?: string
  unitGrams?: number
  /** Solo en los de la tabla. */
  origin?: Food['origin']
}

/** La cantidad de la última anotación. */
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

/** Los de la tabla y los propios que se pueden usar. */
export function foodOptions(table: readonly Food[], customs: readonly CustomFood[]): FoodOption[] {
  return [...table, ...customs.map(customOption).filter((o) => o !== undefined)]
}

const newestFirst = (a: FoodEntry, b: FoodEntry) => b.day.localeCompare(a.day) || b.createdAt.localeCompare(a.createdAt)

/**
 * Un `off:` ya comido vuelve a ser un alimento: nombre y valores de la anotación más nueva, y la porción de la más
 * nueva hecha por unidades. `entries` son las de un solo código.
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

/** Uno por cada `off:` anotado. Si hay un alimento propio para ese código, gana el propio. */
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

/** Lo comido en los últimos 90 días, de lo más nuevo a lo más viejo y sin repetir. */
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

// sin estas, a medio escribir "descremada" ("des") o "ensalada" ("ens") traerían todo lo que dice "de" o "en"
const LINKS = new Set(['a', 'al', 'con', 'de', 'en', 'la', 'o', 'sin', 'y'])

/** El singular que puede haber atrás de una palabra escrita en plural. */
const singulars = (word: string): string[] =>
  ['s', 'es'].filter((end) => word.endsWith(end)).map((end) => word.slice(0, -end.length)).filter((w) => !LINKS.has(w))

/** Sin nada escrito, los recientes; con algo, hasta 50 entre todos. */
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
