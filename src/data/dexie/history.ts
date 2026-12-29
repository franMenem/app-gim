import Dexie from 'dexie'
import type { GymDb } from '../db'
import type { HistoryRepo } from '../repositories'
import type { SetLog } from '../../domain/types'
import { exerciseKey } from '../../domain/text'

export function createHistoryRepo(db: GymDb): HistoryRepo {
  const logsForExercise = (key: string): Promise<SetLog[]> =>
    db.setLogs.where('[exerciseKey+doneAt]').between([key, Dexie.minKey], [key, Dexie.maxKey]).toArray()

  return {
    logsForExercise,

    // por el mismo índice que `logsForExercise`: la última vez de cada ejercicio sale igual en las dos pantallas
    allLogs: () => db.setLogs.orderBy('[exerciseKey+doneAt]').toArray(),

    async lastSessionLogs(key, excludeSessionId) {
      const logs = (await logsForExercise(key)).filter(l => l.sessionId !== excludeSessionId)
      if (logs.length === 0) return []
      // vienen ordenadas por hora: la última serie hecha pertenece a la sesión más reciente
      const lastSessionId = logs[logs.length - 1].sessionId
      return logs.filter(l => l.sessionId === lastSessionId).sort((a, b) => a.setNumber - b.setNumber || a.doneAt.localeCompare(b.doneAt))
    },

    async doneInstead(itemName) {
      const wanted = exerciseKey(itemName)
      // una sesión sin series no llegó a hacer nada (puede ser un duplicado que cerró la sincronización)
      const withSets = new Set((await db.setLogs.orderBy('sessionId').uniqueKeys()) as string[])
      const sessions = (await db.sessions.toArray()).filter(s => withSets.has(s.id))
      const itemIds = [...new Set(sessions.flatMap(s => Object.keys(s.overrides.swaps)))]
      const items = await db.routineItems.bulkGet(itemIds)
      const matching = new Set(items.filter(i => i && exerciseKey(i.name) === wanted).map(i => i!.id))

      const counts = new Map<string, { name: string; count: number }>()
      for (const session of sessions) {
        for (const [itemId, alternative] of Object.entries(session.overrides.swaps)) {
          if (!matching.has(itemId)) continue
          const key = exerciseKey(alternative)
          const entry = counts.get(key)
          if (entry) entry.count += 1
          else counts.set(key, { name: alternative, count: 1 })
        }
      }
      return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    },
  }
}
