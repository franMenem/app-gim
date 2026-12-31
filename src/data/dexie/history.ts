import Dexie from 'dexie'
import type { GymDb } from '../db'
import type { HistoryRepo } from '../repositories'
import { hasValues } from '../../domain/history'
import type { SetLog } from '../../domain/types'
import { readNames } from './aliases'

export function createHistoryRepo(db: GymDb): HistoryRepo {
  const logsForKey = (key: string): Promise<SetLog[]> =>
    db.setLogs.where('[exerciseKey+doneAt]').between([key, Dexie.minKey], [key, Dexie.maxKey]).toArray()

  /** Those of all the names the exercise had, in time order. */
  async function logsForExercise(key: string): Promise<SetLog[]> {
    const keys = (await readNames(db)).keysOf(key)
    if (keys.length === 1) return logsForKey(keys[0])
    const logs = (await Promise.all(keys.map(logsForKey))).flat()
    return logs.sort((a, b) => (a.doneAt < b.doneAt ? -1 : a.doneAt > b.doneAt ? 1 : 0))
  }

  /** Those of the most recent session among the sets of that exercise that satisfy `counts`, in set order. */
  async function lastSession(key: string, excludeSessionId: string | undefined, counts: (log: SetLog) => boolean): Promise<SetLog[]> {
    const logs = (await logsForExercise(key)).filter(l => l.sessionId !== excludeSessionId && counts(l))
    if (logs.length === 0) return []
    // they come sorted by time: the last set done belongs to the most recent session
    const lastSessionId = logs[logs.length - 1].sessionId
    return logs.filter(l => l.sessionId === lastSessionId).sort((a, b) => a.setNumber - b.setNumber || a.doneAt.localeCompare(b.doneAt))
  }

  return {
    logsForExercise,

    // through the same index as `logsForExercise`: each exercise's last time comes out the same on both screens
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
      // with merged names the index no longer groups: they are sorted again by key and time
      return renamed
        ? resolved.sort((a, b) => a.exerciseKey.localeCompare(b.exerciseKey) || a.doneAt.localeCompare(b.doneAt))
        : resolved
    },

    lastSessionLogs: (key, excludeSessionId) => lastSession(key, excludeSessionId, () => true),

    lastValuedLogs: (key, excludeSessionId) => lastSession(key, excludeSessionId, hasValues),

    async doneInstead(itemName) {
      const names = await readNames(db)
      const wanted = names.keyOf(itemName)
      // a session without sets did not get to do anything (it may be a duplicate that sync closed)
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
          // after merging two exercises, the alternative can be the exercise itself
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
