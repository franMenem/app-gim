import type { CalorieGoal, CustomFood, FoodEntry, FoodMark } from '../domain/types'
import { useRepos } from './ReposProvider'
import { useLiveQuery } from 'dexie-react-hooks'

/*
 * As in `hooks.ts`: `undefined` while reading; `null` if what was asked for is not there.
 * `useLiveQuery` keeps the previous result when a dependency changes: only the one for the requested key counts.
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

/** The entries from `from` to `to`, both included. */
export function useEntriesBetween(from: string, to: string): FoodEntry[] | undefined {
  const { food } = useRepos()
  return useKeyed(`${from}/${to}`, () => food.entriesBetween(from, to))
}

/** Those of the last 90 days, for searching. */
export function useRecentEntries(today: string): FoodEntry[] | undefined {
  const { food } = useRepos()
  return useKeyed(today, () => food.recentEntries(today))
}

/** All the entries of those foods, from any date. */
export function useEntriesOf(ids: readonly string[]): FoodEntry[] | undefined {
  const { food } = useRepos()
  return useKeyed(JSON.stringify(ids), () => food.entriesOf(ids))
}

export function useFoodEntry(id: string): FoodEntry | null | undefined {
  const { food } = useRepos()
  return useKeyed(id, async () => (await food.entry(id)) ?? null)
}

/** Whether anything is logged, on any day. */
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

/** What was logged without a quantity that day. */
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
