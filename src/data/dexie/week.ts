import type { GymDb } from '../db'
import { routineWeek, type RoutineWeek } from '../../domain/schedule'
import { readFinished, readTree } from './read'

/**
 * La semana que se muestra para una rutina, leída de la base: la que queda escrita al terminar una sesión. `undefined`
 * si no usa semanas o no existe. Adentro de una transacción tiene que incluir `routines`, `routineDays`, `routineItems`,
 * `sessions` y `setLogs`.
 */
export async function readRoutineWeek(db: GymDb, routineId: string): Promise<RoutineWeek | undefined> {
  const tree = await readTree(db, routineId)
  if (!tree) return undefined
  return routineWeek(tree, (await readFinished(db, routineId)).length > 0, new Date())
}
