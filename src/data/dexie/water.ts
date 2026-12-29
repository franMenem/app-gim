import type { GymDb } from '../db'
import { newId } from '../../lib/id'
import type { WaterRepo } from '../repositories'
import { nextStamp, trackDelete, trackPut } from '../sync/track'
import { SIZES_ID } from '../../domain/water'
import type { WaterGoal, WaterLog } from '../../domain/types'

const now = () => new Date().toISOString()

export function createWaterRepo(db: GymDb): WaterRepo {
  /** Reemplaza la fila de `waterGoals` de ese `id`; va dentro de la transacción. */
  async function putGoal(id: string, fields: Pick<WaterGoal, 'ml' | 'glassMl' | 'bottleMl'>): Promise<void> {
    const stored = await db.waterGoals.get(id)
    const row: WaterGoal = { id, day: id, ...fields, createdAt: stored?.createdAt ?? now(), updatedAt: await nextStamp(db) }
    await db.waterGoals.put(row)
    await trackPut(db, 'waterGoals', [row])
  }

  return {
    logsForDay: day => db.waterLogs.where('day').equals(day).toArray(),

    logsBetween: (from, to) => db.waterLogs.where('day').between(from, to, true, true).toArray(),

    add(day, ml) {
      return db.transaction('rw', db.waterLogs, db.outbox, db.meta, async () => {
        const row: WaterLog = { id: newId(), day, ml, createdAt: now(), updatedAt: await nextStamp(db) }
        await db.waterLogs.add(row)
        await trackPut(db, 'waterLogs', [row])
        return row
      })
    },

    async remove(id) {
      await db.transaction('rw', db.waterLogs, db.outbox, db.meta, async () => {
        if (!(await db.waterLogs.get(id))) return
        await db.waterLogs.delete(id)
        await trackDelete(db, 'waterLogs', [{ id, updatedAt: await nextStamp(db) }])
      })
    },

    goals: () => db.waterGoals.toArray(),

    async saveSettings(day, { goal, sizes }) {
      await db.transaction('rw', db.waterGoals, db.outbox, db.meta, async () => {
        if (goal !== undefined) await putGoal(day, goal === null ? {} : { ml: goal })
        if (sizes) await putGoal(SIZES_ID, { glassMl: sizes.glassMl, bottleMl: sizes.bottleMl })
      })
    },
  }
}
