import type { GymDb } from '../db'
import { newId } from '../../lib/id'
import type { MaxRepo } from '../repositories'
import { nextStamp, trackDelete, trackPut } from '../sync/track'
import { currentMax, newestFirst, nextSetAt } from '../../domain/rm'
import { exerciseKey } from '../../domain/text'
import { readNames } from './aliases'
import type { ExerciseMax } from '../../domain/types'

export function createMaxRepo(db: GymDb): MaxRepo {
  /** Los de todos los nombres que tuvo el ejercicio, el vigente primero. */
  const forExercise = async (key: string) => {
    const keys = (await readNames(db)).keysOf(key)
    return (await db.exerciseMaxes.where('exerciseKey').anyOf(keys).toArray()).sort(newestFirst)
  }

  return {
    // con la clave final: así los de nombres juntados cuentan como del mismo ejercicio
    async list() {
      const names = await readNames(db)
      return (await db.exerciseMaxes.toArray()).map(row => ({ ...row, exerciseKey: names.keyOf(row.exerciseKey) }))
    },

    forExercise,

    async add({ exerciseName, weightKg, source, countsBody }) {
      return db.transaction('rw', db.exerciseMaxes, db.exerciseAliases, db.outbox, db.meta, async () => {
        const key = exerciseKey(exerciseName)
        const now = new Date()
        const row: ExerciseMax = {
          id: newId(), exerciseName, exerciseKey: key, weightKg, source, ...(countsBody ? { countsBody } : {}),
          setAt: nextSetAt(now, currentMax(await forExercise(key))),
          createdAt: now.toISOString(), updatedAt: await nextStamp(db),
        }
        await db.exerciseMaxes.add(row)
        await trackPut(db, 'exerciseMaxes', [row])
        return row
      })
    },

    async remove(id) {
      await db.transaction('rw', db.exerciseMaxes, db.outbox, db.meta, async () => {
        if (!(await db.exerciseMaxes.get(id))) return
        await db.exerciseMaxes.delete(id)
        await trackDelete(db, 'exerciseMaxes', [{ id, updatedAt: await nextStamp(db) }])
      })
    },
  }
}
