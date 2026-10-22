import type { GymDb } from '../db'
import { newId } from '../../lib/id'
import type { SessionRepo } from '../repositories'
import { exerciseKey } from '../../domain/text'

const now = () => new Date().toISOString()
/** Pasado este tiempo desde la última serie, se considera que la sesión quedó olvidada abierta. */
const FORGOTTEN_AFTER_MS = 3 * 60 * 60 * 1000

export function createSessionRepo(db: GymDb): SessionRepo {
  return {
    getOpen: () => db.sessions.filter(s => !s.finishedAt).first(),

    async start(routineId, dayId) {
      return db.transaction('rw', db.sessions, async () => {
        if (await db.sessions.filter(s => !s.finishedAt).first()) throw new Error('Ya hay una sesión abierta')
        const stamp = now()
        const session = {
          id: newId(), routineId, dayId, startedAt: stamp, createdAt: stamp, updatedAt: stamp,
          overrides: { swaps: {}, joins: [] },
        }
        await db.sessions.add(session)
        return session
      })
    },

    async setOverrides(sessionId, overrides) {
      const changed = await db.sessions.update(sessionId, { overrides, updatedAt: now() })
      if (changed === 0) throw new Error('La sesión no existe')
    },

    async finish(sessionId, closing) {
      await db.transaction('rw', db.sessions, db.setLogs, async () => {
        const session = await db.sessions.get(sessionId)
        if (!session) throw new Error('La sesión no existe')
        if (session.finishedAt) return
        const stamp = now()
        const lastDoneAt = (await db.setLogs.where('sessionId').equals(sessionId).toArray())
          .reduce<string | undefined>((max, l) => (max === undefined || l.doneAt > max ? l.doneAt : max), undefined)
        const forgotten = lastDoneAt !== undefined && Date.parse(stamp) - Date.parse(lastDoneAt) > FORGOTTEN_AFTER_MS
        await db.sessions.put({
          ...session, finishedAt: forgotten ? lastDoneAt : stamp, updatedAt: stamp,
          ...(closing.heelPain !== undefined ? { heelPain: closing.heelPain } : {}),
          ...(closing.kneePain !== undefined ? { kneePain: closing.kneePain } : {}),
          ...(closing.notes ? { notes: closing.notes } : {}),
        })
      })
    },

    async discard(sessionId) {
      await db.transaction('rw', db.sessions, db.setLogs, async () => {
        if (!(await db.sessions.get(sessionId))) throw new Error('La sesión no existe')
        if ((await db.setLogs.where('sessionId').equals(sessionId).count()) > 0) throw new Error('La sesión tiene series')
        await db.sessions.delete(sessionId)
      })
    },

    async listFinished(routineId) {
      const withSets = new Set((await db.setLogs.orderBy('sessionId').uniqueKeys()) as string[])
      const finished = (await db.sessions.where('finishedAt').aboveOrEqual('').reverse().toArray()).filter(s => withSets.has(s.id))
      return routineId === undefined ? finished : finished.filter(s => s.routineId === routineId)
    },

    async logSet(log) {
      const stamp = now()
      const row = { ...log, id: newId(), exerciseKey: exerciseKey(log.exerciseName), createdAt: stamp, updatedAt: stamp }
      await db.setLogs.add(row)
      return row
    },

    async updateSet(log) {
      await db.transaction('rw', db.setLogs, async () => {
        const stored = await db.setLogs.get(log.id)
        if (!stored) throw new Error('La serie no existe')
        await db.setLogs.put({ ...log, exerciseKey: exerciseKey(log.exerciseName), createdAt: stored.createdAt, updatedAt: now() })
      })
    },

    removeSet: logId => db.setLogs.delete(logId),

    logsForSession: sessionId => db.setLogs.where('sessionId').equals(sessionId).sortBy('doneAt'),
  }
}
