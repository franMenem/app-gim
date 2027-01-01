import { useLiveQuery } from 'dexie-react-hooks'
import type { WaterGoal, WaterLog } from '../domain/types'
import { useRepos } from './ReposProvider'

/*
 * As in `foodHooks.ts`: `undefined` while reading, and `useLiveQuery` keeps the previous result when the day
 * changes, so only that of the requested range counts.
 */
export function useWaterBetween(from: string, to: string): WaterLog[] | undefined {
  const { water } = useRepos()
  const key = `${from}/${to}`
  const result = useLiveQuery(async () => ({ key, value: await water.logsBetween(from, to) }), [water, key])
  return result && result.key === key ? result.value : undefined
}

export const useWaterDay = (day: string): WaterLog[] | undefined => useWaterBetween(day, day)

/** All the goal rows, including the sizes one. */
export function useWaterGoals(): WaterGoal[] | undefined {
  const { water } = useRepos()
  return useLiveQuery(() => water.goals(), [water])
}
