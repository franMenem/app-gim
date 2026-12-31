import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { db } from '../db'
import { createRepos } from '../createRepos'
import { sampleDraft } from '../testFixtures'
import type { Routine, RoutineTree } from '../../domain/types'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const { routines, sessions } = createRepos()
let routine: Routine
let tree: RoutineTree

beforeEach(async () => {
  await db.delete()
  await db.open()
  routine = await routines.importDraft(sampleDraft(), 'Rutina')
  tree = (await routines.getTree(routine.id))!
})
afterEach(() => vi.useRealTimers())

const aSet = (sessionId: string) =>
  sessions.logSet({ sessionId, exerciseName: 'Back Squat', setNumber: 1, reps: 5, doneAt: new Date().toISOString() })

function freezeAt(iso: string) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(iso))
}

describe('SessionRepo', () => {
  test('start creates the open session with empty overrides and getOpen returns it', async () => {
    freezeAt('2026-10-20T10:00:00.000Z')
    const s = await sessions.start(routine.id, tree.days[0].id)
    expect(s).toEqual({
      id: s.id, routineId: routine.id, dayId: tree.days[0].id, startedAt: '2026-10-20T10:00:00.000Z',
      createdAt: '2026-10-20T10:00:00.000Z', updatedAt: expect.any(String), overrides: { swaps: {}, joins: [] },
    })
    expect(s.id).toMatch(UUID)
    expect(await sessions.getOpen()).toEqual(s)
  })

  test('saves sessions and sets even if crypto.randomUUID does not exist (http on the local network, old iOS)', async () => {
    const real = globalThis.crypto
    vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) })
    try {
      const s = await sessions.start(routine.id, tree.days[0].id)
      const log = await sessions.logSet({ sessionId: s.id, exerciseName: 'Back Squat', setNumber: 1, weightKg: 70, reps: 5, doneAt: new Date().toISOString() })
      expect(s.id).toMatch(UUID)
      expect(log.id).toMatch(UUID)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  test('getOpen is undefined without sessions', async () => {
    expect(await sessions.getOpen()).toBeUndefined()
  })

  test('start fails if there is already an open session', async () => {
    await sessions.start(routine.id, tree.days[0].id)
    await expect(sessions.start(routine.id, tree.days[1].id)).rejects.toThrow('Ya hay una sesión abierta')
    expect(await db.sessions.count()).toBe(1)
  })

  test('two simultaneous starts do not leave two open sessions', async () => {
    const results = await Promise.allSettled([
      sessions.start(routine.id, tree.days[0].id),
      sessions.start(routine.id, tree.days[1].id),
    ])
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    expect(await db.sessions.count()).toBe(1)
  })

  test("setOverrides saves the session's changes and updates updatedAt", async () => {
    freezeAt('2026-10-20T10:00:00.000Z')
    const s = await sessions.start(routine.id, tree.days[0].id)
    freezeAt('2026-10-20T10:30:00.000Z')
    const overrides = { swaps: { [tree.days[0].items[0].id]: 'Front Squat' }, joins: [[tree.days[0].items[1].id, tree.days[0].items[2].id]] }
    await sessions.setOverrides(s.id, overrides)
    const changed = (await sessions.getOpen())!
    expect(changed).toMatchObject({ overrides, createdAt: '2026-10-20T10:00:00.000Z' })
    expect(changed.updatedAt > s.updatedAt).toBe(true)
  })

  test('finish closes the session with date, pain and note, and allows opening another', async () => {
    freezeAt('2026-10-20T10:00:00.000Z')
    const s = await sessions.start(routine.id, tree.days[0].id)
    freezeAt('2026-10-20T11:05:00.000Z')
    await aSet(s.id)
    await sessions.finish(s.id, { heelPain: 3, kneePain: 0, notes: 'Buen día' })

    expect(await sessions.getOpen()).toBeUndefined()
    const [finished] = await sessions.listFinished()
    expect(finished).toMatchObject({ id: s.id, finishedAt: '2026-10-20T11:05:00.000Z', heelPain: 3, kneePain: 0, notes: 'Buen día' })
    expect(finished.updatedAt > s.updatedAt).toBe(true)

    const next = await sessions.start(routine.id, tree.days[1].id)
    expect(next.id).not.toBe(s.id)
  })

  test("finish of a forgotten session: if the last set was more than 3 hours ago, it ends at that set's time", async () => {
    freezeAt('2026-10-20T10:00:00.000Z')
    const s = await sessions.start(routine.id, tree.days[0].id)
    await sessions.logSet({ sessionId: s.id, exerciseName: 'Back Squat', setNumber: 1, reps: 5, doneAt: '2026-10-20T10:20:00.000Z' })
    await sessions.logSet({ sessionId: s.id, exerciseName: 'Back Squat', setNumber: 2, reps: 5, doneAt: '2026-10-20T10:40:00.000Z' })
    freezeAt('2026-10-20T20:00:00.000Z')
    await sessions.finish(s.id, {})
    expect((await sessions.listFinished())[0].finishedAt).toBe('2026-10-20T10:40:00.000Z')
  })

  test('finish: with the last set exactly 3 hours ago or less, it ends now', async () => {
    freezeAt('2026-10-20T10:00:00.000Z')
    const s = await sessions.start(routine.id, tree.days[0].id)
    await sessions.logSet({ sessionId: s.id, exerciseName: 'Back Squat', setNumber: 1, reps: 5, doneAt: '2026-10-20T10:40:00.000Z' })
    freezeAt('2026-10-20T13:40:00.000Z')
    await sessions.finish(s.id, {})
    expect((await sessions.listFinished())[0].finishedAt).toBe('2026-10-20T13:40:00.000Z')
  })

  test('discard deletes a session without sets', async () => {
    const s = await sessions.start(routine.id, tree.days[0].id)
    await sessions.discard(s.id)
    expect(await sessions.getOpen()).toBeUndefined()
    expect(await db.sessions.count()).toBe(0)
  })

  test('discard does not delete a session that has sets and throws an error', async () => {
    const s = await sessions.start(routine.id, tree.days[0].id)
    await sessions.logSet({ sessionId: s.id, exerciseName: 'Back Squat', setNumber: 1, reps: 5, doneAt: '2026-10-20T10:05:00.000Z' })
    await expect(sessions.discard(s.id)).rejects.toThrow('La sesión tiene series')
    await expect(sessions.discard(s.id, { withSets: false })).rejects.toThrow('La sesión tiene series')
    expect(await db.setLogs.count()).toBe(1)
    expect(await db.sessions.count()).toBe(1)
    await expect(sessions.discard('no-existe')).rejects.toThrow('La sesión no existe')
  })

  test('discard with withSets deletes the session and its sets, and records the deletions', async () => {
    const s = await sessions.start(routine.id, tree.days[0].id)
    const log = await aSet(s.id)
    await db.outbox.clear()

    await sessions.discard(s.id, { withSets: true })

    expect(await db.sessions.count()).toBe(0)
    expect(await db.setLogs.count()).toBe(0)
    expect((await db.outbox.toArray()).map(o => `${o.op} ${o.key}`).sort()).toEqual([`delete sessions:${s.id}`, `delete setLogs:${log.id}`])
  })

  test('listFinished does not include finished sessions without any set', async () => {
    const empty = await sessions.start(routine.id, tree.days[0].id)
    await sessions.finish(empty.id, {})
    const real = await sessions.start(routine.id, tree.days[1].id)
    await sessions.logSet({ sessionId: real.id, exerciseName: 'Plancha', setNumber: 1, durationSeconds: 30, doneAt: new Date().toISOString() })
    await sessions.finish(real.id, {})
    expect((await sessions.listFinished()).map(s => s.id)).toEqual([real.id])
  })

  test('finish without answers saves neither pain nor note', async () => {
    const s = await sessions.start(routine.id, tree.days[0].id)
    await aSet(s.id)
    await sessions.finish(s.id, {})
    const [finished] = await sessions.listFinished()
    expect(finished.finishedAt).toBeDefined()
    expect('heelPain' in finished).toBe(false)
    expect('kneePain' in finished).toBe(false)
    expect('notes' in finished).toBe(false)
  })

  test('finish on an already finished session does not change it; on a nonexistent one it fails', async () => {
    freezeAt('2026-10-20T10:00:00.000Z')
    const s = await sessions.start(routine.id, tree.days[0].id)
    freezeAt('2026-10-20T11:00:00.000Z')
    await aSet(s.id)
    await sessions.finish(s.id, { heelPain: 2 })
    freezeAt('2026-10-20T12:00:00.000Z')
    await sessions.finish(s.id, { heelPain: 9 })
    expect((await sessions.listFinished())[0]).toMatchObject({ finishedAt: '2026-10-20T11:00:00.000Z', heelPain: 2 })
    await expect(sessions.finish('no-existe', {})).rejects.toThrow('La sesión no existe')
  })

  test('listFinished returns only finished ones, the most recent first, and filters by routine', async () => {
    const other = await routines.importDraft(sampleDraft(), 'Otra')
    const otherTree = (await routines.getTree(other.id))!

    freezeAt('2026-10-18T10:00:00.000Z')
    const s1 = await sessions.start(routine.id, tree.days[0].id)
    freezeAt('2026-10-18T11:00:00.000Z')
    await aSet(s1.id)
    await sessions.finish(s1.id, {})
    freezeAt('2026-10-20T10:00:00.000Z')
    const s2 = await sessions.start(routine.id, tree.days[1].id)
    freezeAt('2026-10-20T11:00:00.000Z')
    await aSet(s2.id)
    await sessions.finish(s2.id, {})
    freezeAt('2026-10-19T10:00:00.000Z')
    const s3 = await sessions.start(other.id, otherTree.days[0].id)
    freezeAt('2026-10-19T11:00:00.000Z')
    await aSet(s3.id)
    await sessions.finish(s3.id, {})
    await sessions.start(routine.id, tree.days[0].id) // open: it does not show up

    expect((await sessions.listFinished()).map(s => s.id)).toEqual([s2.id, s3.id, s1.id])
    expect((await sessions.listFinished(routine.id)).map(s => s.id)).toEqual([s2.id, s1.id])
    expect((await sessions.listFinished(other.id)).map(s => s.id)).toEqual([s3.id])
  })

  test('logSet computes exerciseKey from exerciseName and fills in id and dates', async () => {
    freezeAt('2026-10-20T10:05:00.000Z')
    const s = await sessions.start(routine.id, tree.days[0].id)
    const log = await sessions.logSet({
      sessionId: s.id, itemId: tree.days[0].items[0].id, exerciseName: 'Extensión  de Tríceps', setNumber: 1,
      weightKg: 72.5, reps: 8, doneAt: '2026-10-20T10:05:00.000Z',
    })
    expect(log).toMatchObject({
      sessionId: s.id, exerciseName: 'Extensión  de Tríceps', exerciseKey: 'extension de triceps', setNumber: 1, weightKg: 72.5, reps: 8,
      doneAt: '2026-10-20T10:05:00.000Z', createdAt: '2026-10-20T10:05:00.000Z',
    })
    expect(log.id).toBe(`${s.id}:${tree.days[0].items[0].id}:1`)
    expect(log.updatedAt > s.updatedAt).toBe(true)
    expect(await db.setLogs.get(log.id)).toEqual(log)
  })

  test('updateSet changes the values, recomputes the key and keeps createdAt', async () => {
    freezeAt('2026-10-20T10:05:00.000Z')
    const s = await sessions.start(routine.id, tree.days[0].id)
    const log = await sessions.logSet({ sessionId: s.id, exerciseName: 'Back Squat', setNumber: 1, weightKg: 75, reps: 5, doneAt: '2026-10-20T10:05:00.000Z' })
    freezeAt('2026-10-20T10:20:00.000Z')
    await sessions.updateSet({ ...log, weightKg: 77.5, exerciseName: 'Front Squat' })
    expect((await sessions.logsForSession(s.id))[0]).toMatchObject({
      id: log.id, weightKg: 77.5, exerciseName: 'Front Squat', exerciseKey: 'front squat',
      createdAt: '2026-10-20T10:05:00.000Z',
    })
    expect((await sessions.logsForSession(s.id))[0].updatedAt > log.updatedAt).toBe(true)
    await expect(sessions.updateSet({ ...log, id: 'fantasma' })).rejects.toThrow('La serie no existe')
  })

  test('removeSet deletes the record (unticking)', async () => {
    const s = await sessions.start(routine.id, tree.days[0].id)
    const log = await sessions.logSet({ sessionId: s.id, exerciseName: 'Back Squat', setNumber: 1, reps: 5, doneAt: '2026-10-20T10:05:00.000Z' })
    await sessions.removeSet(log.id)
    expect(await sessions.logsForSession(s.id)).toEqual([])
  })

  test("logsForSession returns only that session's, in time order", async () => {
    const s1 = await sessions.start(routine.id, tree.days[0].id)
    await sessions.finish(s1.id, {})
    const s2 = await sessions.start(routine.id, tree.days[1].id)
    await sessions.logSet({ sessionId: s2.id, exerciseName: 'Plancha', setNumber: 2, durationSeconds: 30, doneAt: '2026-10-20T10:09:00.000Z' })
    await sessions.logSet({ sessionId: s2.id, exerciseName: 'Plancha', setNumber: 1, durationSeconds: 30, doneAt: '2026-10-20T10:06:00.000Z' })
    await sessions.logSet({ sessionId: s1.id, exerciseName: 'Back Squat', setNumber: 1, reps: 5, doneAt: '2026-10-19T10:00:00.000Z' })
    expect((await sessions.logsForSession(s2.id)).map(l => [l.exerciseName, l.setNumber])).toEqual([['Plancha', 1], ['Plancha', 2]])
    expect(await sessions.logsForSession('no-existe')).toEqual([])
  })
})

describe('sets of a session that is no longer there', () => {
  test('logSet fails instead of leaving an orphan set (the session may have been deleted from another device)', async () => {
    await expect(
      sessions.logSet({ sessionId: 'no-existe', itemId: 'i', exerciseName: 'Remo', setNumber: 1, reps: 5, doneAt: new Date().toISOString() }),
    ).rejects.toThrow('La sesión no existe')
    expect(await db.setLogs.count()).toBe(0)
  })
})

describe('the week on the session', () => {
  const stored = async () => (await db.routines.get(routine.id))!
  const weekOf = async (id: string) => (await db.sessions.get(id))!.week
  const startFirst = () => sessions.start(routine.id, tree.days[0].id)
  /** The routine as the previous version left it: with a duration and no week chosen, active 15 days ago. */
  async function unchosen(weeks = 6) {
    await routines.setDuration(routine.id, weeks)
    await db.routines.update(routine.id, { activatedAt: new Date(Date.now() - 15 * 24 * 60 * 60 * 1000).toISOString() })
  }
  /** A session finished before the change: with sets and without a week. */
  async function oldSession() {
    const id = 'vieja'
    await db.sessions.add({
      id, routineId: routine.id, dayId: tree.days[1].id, startedAt: '2026-09-01T09:00:00.000Z', finishedAt: '2026-09-01T10:00:00.000Z',
      overrides: { swaps: {}, joins: [] }, createdAt: '2026-09-01T09:00:00.000Z', updatedAt: '2026-09-01T10:00:00.000Z',
    })
    await db.setLogs.add({
      id: 'serie-vieja', sessionId: id, exerciseName: 'Back Squat', exerciseKey: 'back squat', setNumber: 1, reps: 5,
      doneAt: '2026-09-01T09:30:00.000Z', createdAt: '2026-09-01T09:30:00.000Z', updatedAt: '2026-09-01T09:30:00.000Z',
    })
  }

  test('without past sessions, starting saves week 1, and the first session ends with 1', async () => {
    await unchosen()
    const session = await startFirst()
    expect((await stored()).currentWeek).toBe(1)
    await aSet(session.id)
    await sessions.finish(session.id, {})
    expect(await weekOf(session.id)).toBe(1)
  })

  test('with past sessions and no choice made, starting saves nothing and on finishing the proposed one is kept', async () => {
    await unchosen()
    await oldSession()
    const session = await startFirst()
    expect('currentWeek' in (await stored())).toBe(false)
    await sessions.finish(session.id, {})
    expect(await weekOf(session.id)).toBe(3)
  })

  test('the week is the one chosen on finishing, even if it changed mid-workout', async () => {
    await unchosen()
    const session = await startFirst()
    await routines.setWeek(routine.id, 4)
    await sessions.finish(session.id, {})
    expect(await weekOf(session.id)).toBe(4)
  })

  test("it is that of the session's routine, not of the active one", async () => {
    await unchosen()
    const session = await startFirst()
    await routines.setWeek(routine.id, 2)
    await routines.importDraft(sampleDraft(), 'Otra', 8)
    await sessions.finish(session.id, {})
    expect(await weekOf(session.id)).toBe(2)
  })

  test('if the routine does not use weeks, or no longer exists, it is not written', async () => {
    const first = await startFirst()
    await sessions.finish(first.id, {})
    expect('week' in (await db.sessions.get(first.id))!).toBe(false)
    expect('currentWeek' in (await stored())).toBe(false)

    await routines.setDuration(routine.id, 6)
    const second = await startFirst()
    await routines.remove(routine.id)
    await sessions.finish(second.id, {})
    expect('week' in (await db.sessions.get(second.id))!).toBe(false)
  })
})
