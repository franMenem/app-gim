import Dexie from 'dexie'
import type { GymDb } from '../db'
import type { HistoryRepo } from '../repositories'
import { hasValues } from '../../domain/history'
import type { SetLog } from '../../domain/types'
import { readNames } from './aliases'

export function createHistoryRepo(db: GymDb): HistoryRepo {
  const logsForKey = (key: string): Promise<SetLog[]> =>
    db.setLogs.where('[exerciseKey+doneAt]').between([key, Dexie.minKey], [key, Dexie.maxKey]).toArray()

  /** Las de todos los nombres que tuvo el ejercicio, en orden de hora. */
  async function logsForExercise(key: string): Promise<SetLog[]> {
    const keys = (await readNames(db)).keysOf(key)
    if (keys.length === 1) return logsForKey(keys[0])
    const logs = (await Promise.all(keys.map(logsForKey))).flat()
    return logs.sort((a, b) => (a.doneAt < b.doneAt ? -1 : a.doneAt > b.doneAt ? 1 : 0))
  }

  /** Las de la sesión más reciente entre las series de ese ejercicio que cumplen `counts`, en orden de serie. */
  async function lastSession(key: string, excludeSessionId: string | undefined, counts: (log: SetLog) => boolean): Promise<SetLog[]> {
    const logs = (await logsForExercise(key)).filter(l => l.sessionId !== excludeSessionId && counts(l))
    if (logs.length === 0) return []
    // vienen ordenadas por hora: la última serie hecha pertenece a la sesión más reciente
    const lastSessionId = logs[logs.length - 1].sessionId
    return logs.filter(l => l.sessionId === lastSessionId).sort((a, b) => a.setNumber - b.setNumber || a.doneAt.localeCompare(b.doneAt))
  }

  return {
    logsForExercise,

    // por el mismo índice que `logsForExercise`: la última vez de cada ejercicio sale igual en las dos pantallas
    async allLogs() {
      const names = await readNames(db)
      const logs = await db.setLogs.orderBy('[exerciseKey+doneAt]').toArray()
      let renamed = false
      const resolved = logs.map(log => {
        const key = names.keyOf(log.exerciseKey)
        if (key === log.exerciseKey) return log
        renamed = true
        return { ...log, exerciseKey: key }
      })
      // con nombres juntados el índice ya no agrupa: se vuelve a ordenar por clave y hora
      return renamed
        ? resolved.sort((a, b) => a.exerciseKey.localeCompare(b.exerciseKey) || a.doneAt.localeCompare(b.doneAt))
        : resolved
    },

    lastSessionLogs: (key, excludeSessionId) => lastSession(key, excludeSessionId, () => true),

    lastValuedLogs: (key, excludeSessionId) => lastSession(key, excludeSessionId, hasValues),

    async doneInstead(itemName) {
      const names = await readNames(db)
      const wanted = names.keyOf(itemName)
      // una sesión sin series no llegó a hacer nada (puede ser un duplicado que cerró la sincronización)
      const withSets = new Set((await db.setLogs.orderBy('sessionId').uniqueKeys()) as string[])
      const sessions = (await db.sessions.toArray()).filter(s => withSets.has(s.id))
      const itemIds = [...new Set(sessions.flatMap(s => Object.keys(s.overrides.swaps)))]
      const items = await db.routineItems.bulkGet(itemIds)
      const matching = new Set(items.filter(i => i && names.keyOf(i.name) === wanted).map(i => i!.id))

      const counts = new Map<string, { name: string; count: number }>()
      for (const session of sessions) {
        for (const [itemId, alternative] of Object.entries(session.overrides.swaps)) {
          if (!matching.has(itemId)) continue
          const key = names.keyOf(alternative)
          // tras juntar dos ejercicios, la alternativa puede ser el propio
          if (key === wanted) continue
          const entry = counts.get(key)
          if (entry) entry.count += 1
          else counts.set(key, { name: names.show(alternative), count: 1 })
        }
      }
      return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    },
  }
}
