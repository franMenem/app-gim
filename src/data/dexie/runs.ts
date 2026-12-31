import type { GymDb } from '../db'
import { newId } from '../../lib/id'
import type { RunRepo } from '../repositories'
import { nextStamp, setLogId, trackDelete, trackPut } from '../sync/track'
import { byRecent, runTotals, setValuesForRun } from '../../domain/run'
import { exerciseKey } from '../../domain/text'

/** The run being edited is gone: it was deleted, maybe on another device. It is not brought back. */
export class RunGoneError extends Error {
  constructor() {
    super('La carrera ya no está')
    this.name = 'RunGoneError'
  }
}

export function createRunRepo(db: GymDb): RunRepo {
  return {
    list: async () => (await db.runs.toArray()).sort(byRecent),

    get: id => db.runs.get(id),

    async save(data, tick) {
      const tables = [db.runs, db.sessions, db.routineItems, db.setLogs, db.outbox, db.meta]
      return db.transaction('rw', tables, async () => {
        const at = new Date().toISOString()
        const run = { ...data, id: newId(), createdAt: at, updatedAt: await nextStamp(db) }
        await db.runs.add(run)
        await trackPut(db, 'runs', [run])

        const session = tick && await db.sessions.get(tick.sessionId)
        const item = tick && await db.routineItems.get(tick.itemId)
        // another device may have finished or deleted it: the run is saved anyway
        if (!session || session.finishedAt || !item) return run
        const values = setValuesForRun(item, runTotals(run).durationSeconds)
        for (let setNumber = 1; setNumber <= item.sets; setNumber++) {
          const id = setLogId(session.id, item.id, setNumber)
          if (await db.setLogs.get(id)) continue
          const log = {
            id, sessionId: session.id, itemId: item.id, exerciseName: run.name, exerciseKey: exerciseKey(run.name), setNumber,
            ...values, doneAt: at, createdAt: at, updatedAt: await nextStamp(db),
          }
          await db.setLogs.put(log)
          await trackPut(db, 'setLogs', [log])
        }
        return run
      })
    },

    async update(id, data) {
      await db.transaction('rw', db.runs, db.outbox, db.meta, async () => {
        const stored = await db.runs.get(id)
        if (!stored) throw new RunGoneError()
        const run = { ...data, id, createdAt: stored.createdAt, updatedAt: await nextStamp(db) }
        await db.runs.put(run)
        await trackPut(db, 'runs', [run])
      })
    },

    async remove(id) {
      await db.transaction('rw', db.runs, db.outbox, db.meta, async () => {
        if (!(await db.runs.get(id))) return
        await db.runs.delete(id)
        await trackDelete(db, 'runs', [{ id, updatedAt: await nextStamp(db) }])
      })
    },
  }
}
