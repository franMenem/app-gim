/** Lo propio de cada persona: lesiones, peso corporal y qué ejercicios cuentan el peso corporal. */
import type { GymDb } from '../db'
import { newId } from '../../lib/id'
import type { ProfileRepo } from '../repositories'
import { nextStamp, trackDelete, trackPut, type SyncedTable } from '../sync/track'
import { injuryList, nameTaken, painsOf, sessionWithoutPain, validInjuryName, type InjuryEntry } from '../../domain/pains'
import { exerciseKey } from '../../domain/text'
import type { Injury } from '../../domain/types'
import { readNames } from './aliases'

export function createProfileRepo(db: GymDb): ProfileRepo {
  const injuries = async (): Promise<InjuryEntry[]> => injuryList(await db.injuries.toArray(), await db.sessions.toArray())

  /** La fecha de cambio y la de alta de una fila que puede existir. */
  const stamps = async (stored: { createdAt: string } | undefined) =>
    ({ createdAt: stored?.createdAt ?? new Date().toISOString(), updatedAt: await nextStamp(db) })

  async function putInjury(id: string, name: string, isActive: boolean) {
    const row: Injury = { id, name, isActive, ...(await stamps(await db.injuries.get(id))) }
    await db.injuries.put(row)
    await trackPut(db, 'injuries', [row])
  }

  const writingInjuries = <T>(run: () => Promise<T>) => db.transaction('rw', db.injuries, db.sessions, db.outbox, db.meta, run)

  async function remove(table: 'bodyWeights' | 'bodyweightExercises' | 'injuries', ids: string[]) {
    const found = (await db.table<{ id: string }, string>(table).bulkGet(ids)).flatMap((row) => (row ? [row.id] : []))
    if (found.length === 0) return
    await db.table(table).bulkDelete(found)
    const updatedAt = await nextStamp(db)
    await trackDelete(db, table satisfies SyncedTable, found.map((id) => ({ id, updatedAt })))
  }

  return {
    injuries,

    addInjury(text) {
      return writingInjuries(async () => {
        const name = validInjuryName(text)
        if (!name) return 'invalid'
        if (nameTaken(await injuries(), name)) return 'taken'
        await putInjury(newId(), name, true)
        return 'saved'
      })
    },

    renameInjury(id, text) {
      return writingInjuries(async () => {
        const name = validInjuryName(text)
        const current = (await injuries()).find((i) => i.id === id)
        if (!name || !current) return 'invalid'
        if (current.isActive && nameTaken(await injuries(), name, id)) return 'taken'
        await putInjury(id, name, current.isActive)
        return 'saved'
      })
    },

    setInjuryActive(id, isActive) {
      return writingInjuries(async () => {
        const list = await injuries()
        const current = list.find((i) => i.id === id)
        if (!current) return 'invalid'
        if (isActive && nameTaken(list, current.name, id)) return 'taken'
        await putInjury(id, current.name, isActive)
        return 'saved'
      })
    },

    async answersOf(id) {
      return (await db.sessions.toArray()).filter((s) => painsOf(s)[id] !== undefined).length
    },

    removeInjury(id) {
      return writingInjuries(async () => {
        const updatedAt = await nextStamp(db)
        const changed = (await db.sessions.toArray()).flatMap((session) => {
          const without = sessionWithoutPain(session, id)
          return without ? [{ ...without, updatedAt }] : []
        })
        await db.sessions.bulkPut(changed)
        await trackPut(db, 'sessions', changed)
        await remove('injuries', [id])
      })
    },

    async weights() {
      return (await db.bodyWeights.toArray()).sort((a, b) => b.day.localeCompare(a.day))
    },

    async setWeight(day, kg) {
      await db.transaction('rw', db.bodyWeights, db.outbox, db.meta, async () => {
        const row = { id: day, day, kg, ...(await stamps(await db.bodyWeights.get(day))) }
        await db.bodyWeights.put(row)
        await trackPut(db, 'bodyWeights', [row])
      })
    },

    async removeWeight(day) {
      await db.transaction('rw', db.bodyWeights, db.outbox, db.meta, () => remove('bodyWeights', [day]))
    },

    async removeAllWeights() {
      await db.transaction('rw', db.bodyWeights, db.outbox, db.meta, async () =>
        remove('bodyWeights', (await db.bodyWeights.toCollection().primaryKeys()) as string[]))
    },

    marks: () => db.bodyweightExercises.toArray(),

    async setMarked(exerciseName, marked) {
      await db.transaction('rw', db.bodyweightExercises, db.exerciseAliases, db.outbox, db.meta, async () => {
        const id = exerciseKey(exerciseName)
        if (!marked) return remove('bodyweightExercises', (await readNames(db)).keysOf(exerciseName))
        const row = { id, exerciseName, ...(await stamps(await db.bodyweightExercises.get(id))) }
        await db.bodyweightExercises.put(row)
        await trackPut(db, 'bodyweightExercises', [row])
      })
    },
  }
}
