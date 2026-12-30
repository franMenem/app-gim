import type { CalorieGoal, CustomFood, FoodEntry, FoodMark } from '../domain/types'
import { useRepos } from './ReposProvider'
import { useLiveQuery } from 'dexie-react-hooks'

/*
 * Como en `hooks.ts`: `undefined` mientras se lee; `null` si lo pedido no está.
 * `useLiveQuery` conserva el resultado anterior al cambiar de dependencia: solo vale el de la clave pedida.
 */
function useKeyed<T>(key: string, query: () => Promise<T>): T | undefined {
  const { food } = useRepos()
  const result = useLiveQuery(async () => ({ key, value: await query() }), [food, key])
  return result && result.key === key ? result.value : undefined
}

export function useDayEntries(day: string): FoodEntry[] | undefined {
  const { food } = useRepos()
  return useKeyed(day, () => food.entriesForDay(day))
}

/** Las anotaciones de `from` a `to`, los dos incluidos. */
export function useEntriesBetween(from: string, to: string): FoodEntry[] | undefined {
  const { food } = useRepos()
  return useKeyed(`${from}/${to}`, () => food.entriesBetween(from, to))
}

/** Las de los últimos 90 días, para buscar. */
export function useRecentEntries(today: string): FoodEntry[] | undefined {
  const { food } = useRepos()
  return useKeyed(today, () => food.recentEntries(today))
}

/** Todas las anotaciones de esos alimentos, de cualquier fecha. */
export function useEntriesOf(ids: readonly string[]): FoodEntry[] | undefined {
  const { food } = useRepos()
  return useKeyed(JSON.stringify(ids), () => food.entriesOf(ids))
}

export function useFoodEntry(id: string): FoodEntry | null | undefined {
  const { food } = useRepos()
  return useKeyed(id, async () => (await food.entry(id)) ?? null)
}

/** Si hay algo anotado, del día que sea. */
export function useHasEntries(): boolean | undefined {
  const { food } = useRepos()
  return useLiveQuery(() => food.hasEntries(), [food])
}

export function useCustomFoods(): CustomFood[] | undefined {
  const { food } = useRepos()
  return useLiveQuery(() => food.customFoods(), [food])
}

export function useGoals(): CalorieGoal[] | undefined {
  const { food } = useRepos()
  return useLiveQuery(() => food.goals(), [food])
}

/** Lo anotado sin cantidad ese día. */
export function useDayMarks(day: string): FoodMark[] | undefined {
  const { food } = useRepos()
  return useKeyed(day, () => food.marksForDay(day))
}

export function useMarksBetween(from: string, to: string): FoodMark[] | undefined {
  const { food } = useRepos()
  return useKeyed(`${from}/${to}`, () => food.marksBetween(from, to))
}

export function useFoodMark(id: string): FoodMark | null | undefined {
  const { food } = useRepos()
  return useKeyed(id, async () => (await food.mark(id)) ?? null)
}
