import { findOpenSession, type GymDb } from '../db'
import { newId } from '../../lib/id'
import type { SessionRepo } from '../repositories'
import { nextStamp, setLogId, trackDelete, trackPut } from '../sync/track'
import { exerciseKey } from '../../domain/text'

const now = () => new Date().toISOString()
/** Pasado este tiempo desde la última serie, se considera que la sesión quedó olvidada abierta. */
const FORGOTTEN_AFTER_MS = 3 * 60 * 60 * 1000

export function createSessionRepo(db: GymDb): SessionRepo {
  return {
    getOpen: () => findOpenSession(db),

    async start(routineId, dayId) {
      return db.transaction('rw', db.sessions, db.outbox, db.meta, async () => {
        if (await findOpenSession(db)) throw new Error('Ya hay una sesión abierta')
        const at = now()
        const session = {
          id: newId(), routineId, dayId, startedAt: at, createdAt: at, updatedAt: await nextStamp(db),
          overrides: { swaps: {}, joins: [] },
        }
        await db.sessions.add(session)
        await trackPut(db, 'sessions', [session])
        return session
      })
    },

    async setOverrides(sessionId, overrides) {
      await db.transaction('rw', db.sessions, db.outbox, db.meta, async () => {
        const session = await db.sessions.get(sessionId)
        if (!session) throw new Error('La sesión no existe')
        const changed = { ...session, overrides, updatedAt: await nextStamp(db) }
        await db.sessions.put(changed)
        await trackPut(db, 'sessions', [changed])
      })
    },

    async finish(sessionId, closing) {
      await db.transaction('rw', [db.sessions, db.setLogs, db.outbox, db.meta], async () => {
        const session = await db.sessions.get(sessionId)
        if (!session) throw new Error('La sesión no existe')
        if (session.finishedAt) return
        const at = now()
        const lastDoneAt = (await db.setLogs.where('sessionId').equals(sessionId).toArray())
          .reduce<string | undefined>((max, l) => (max === undefined || l.doneAt > max ? l.doneAt : max), undefined)
        const forgotten = lastDoneAt !== undefined && Date.parse(at) - Date.parse(lastDoneAt) > FORGOTTEN_AFTER_MS
        const finished = {
          ...session, finishedAt: forgotten ? lastDoneAt : at, updatedAt: await nextStamp(db),
          ...(closing.heelPain !== undefined ? { heelPain: closing.heelPain } : {}),
          ...(closing.kneePain !== undefined ? { kneePain: closing.kneePain } : {}),
          ...(closing.notes ? { notes: closing.notes } : {}),
        }
        await db.sessions.put(finished)
        await trackPut(db, 'sessions', [finished])
      })
    },

    async discard(sessionId, { withSets = false } = {}) {
      await db.transaction('rw', [db.sessions, db.setLogs, db.outbox, db.meta], async () => {
        if (!(await db.sessions.get(sessionId))) throw new Error('La sesión no existe')
        const setIds = (await db.setLogs.where('sessionId').equals(sessionId).primaryKeys()) as string[]
        if (setIds.length > 0 && !withSets) throw new Error('La sesión tiene series')
        const stamp = await nextStamp(db)
        await db.setLogs.bulkDelete(setIds)
        await trackDelete(db, 'setLogs', setIds.map(id => ({ id, updatedAt: stamp })))
        await db.sessions.delete(sessionId)
        await trackDelete(db, 'sessions', [{ id: sessionId, updatedAt: stamp }])
      })
    },

    async listFinished(routineId) {
      const withSets = new Set((await db.setLogs.orderBy('sessionId').uniqueKeys()) as string[])
      const finished = (await db.sessions.where('finishedAt').aboveOrEqual('').reverse().toArray()).filter(s => withSets.has(s.id))
      return routineId === undefined ? finished : finished.filter(s => s.routineId === routineId)
    },

    async logSet(log) {
      return db.transaction('rw', db.sessions, db.setLogs, db.outbox, db.meta, async () => {
        // otro dispositivo pudo borrarla con la pantalla a la vista: una serie suelta no se vería nunca
        if (!(await db.sessions.get(log.sessionId))) throw new Error('La sesión no existe')
        const id = log.itemId === undefined ? newId() : setLogId(log.sessionId, log.itemId, log.setNumber)
        const stored = await db.setLogs.get(id)
        const row = {
          ...log, id, exerciseKey: exerciseKey(log.exerciseName),
          createdAt: stored?.createdAt ?? now(), updatedAt: await nextStamp(db),
        }
        await db.setLogs.put(row)
        await trackPut(db, 'setLogs', [row])
        return row
      })
    },

    async updateSet(log) {
      await db.transaction('rw', db.setLogs, db.outbox, db.meta, async () => {
        const stored = await db.setLogs.get(log.id)
        if (!stored) throw new Error('La serie no existe')
        const changed = { ...log, exerciseKey: exerciseKey(log.exerciseName), createdAt: stored.createdAt, updatedAt: await nextStamp(db) }
        await db.setLogs.put(changed)
        await trackPut(db, 'setLogs', [changed])
      })
    },

    async removeSet(logId) {
      await db.transaction('rw', db.setLogs, db.outbox, db.meta, async () => {
        if (!(await db.setLogs.get(logId))) return
        await db.setLogs.delete(logId)
        await trackDelete(db, 'setLogs', [{ id: logId, updatedAt: await nextStamp(db) }])
      })
    },

    logsForSession: sessionId => db.setLogs.where('sessionId').equals(sessionId).sortBy('doneAt'),
  }
}
