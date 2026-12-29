import type { GymDb } from '../db'
import { newId } from '../../lib/id'
import type { MaxRepo } from '../repositories'
import { nextStamp, trackDelete, trackPut } from '../sync/track'
import { currentMax, newestFirst, nextSetAt } from '../../domain/rm'
import { exerciseKey } from '../../domain/text'
import type { ExerciseMax } from '../../domain/types'

export function createMaxRepo(db: GymDb): MaxRepo {
  const forExercise = async (key: string) => (await db.exerciseMaxes.where('exerciseKey').equals(key).toArray()).sort(newestFirst)

  return {
    list: () => db.exerciseMaxes.toArray(),

    forExercise,

    async add({ exerciseName, weightKg, source }) {
      return db.transaction('rw', db.exerciseMaxes, db.outbox, db.meta, async () => {
        const key = exerciseKey(exerciseName)
        const now = new Date()
        const row: ExerciseMax = {
          id: newId(), exerciseName, exerciseKey: key, weightKg, source,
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
