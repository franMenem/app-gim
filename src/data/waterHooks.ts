import { useLiveQuery } from 'dexie-react-hooks'
import type { WaterGoal, WaterLog } from '../domain/types'
import { useRepos } from './ReposProvider'

/*
 * Como en `foodHooks.ts`: `undefined` mientras se lee, y `useLiveQuery` conserva el resultado anterior al cambiar de
 * día, así que solo vale el del rango pedido.
 */
export function useWaterBetween(from: string, to: string): WaterLog[] | undefined {
  const { water } = useRepos()
  const key = `${from}/${to}`
  const result = useLiveQuery(async () => ({ key, value: await water.logsBetween(from, to) }), [water, key])
  return result && result.key === key ? result.value : undefined
}

export const useWaterDay = (day: string): WaterLog[] | undefined => useWaterBetween(day, day)

/** Todas las filas de objetivo, con la de los tamaños. */
export function useWaterGoals(): WaterGoal[] | undefined {
  const { water } = useRepos()
  return useLiveQuery(() => water.goals(), [water])
}
