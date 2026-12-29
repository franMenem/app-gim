import { exerciseKey } from '../text'
import type { CustomFood, FoodEntry } from '../types'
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

/** Lo comido en los últimos 90 días, de lo más nuevo a lo más viejo y sin repetir. */
export function recentOptions(entries: readonly FoodEntry[], options: readonly FoodOption[], today: string): SearchResult[] {
  const since = addDays(today, 1 - RECENT_DAYS)
  const byId = new Map(options.map((o) => [o.id, o]))
  const found = new Map<string, SearchResult>()
  const newestFirst = entries
    .filter((e) => e.day >= since)
    .sort((a, b) => b.day.localeCompare(a.day) || b.createdAt.localeCompare(a.createdAt))
  for (const { foodId, grams, units } of newestFirst) {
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
