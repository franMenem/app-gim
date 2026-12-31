import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createRepos } from '../createRepos'
import { db } from '../db'
import { setLogId, type OutboxRow } from '../sync/track'
import type { RoutineDraft } from '../../domain/types'
import { RunGoneError } from './runs'

/* Made-up data. */
const { routines, sessions, runs } = createRepos()

const item = (name: string, sets: number, reps: string) => ({ block: 'Principal', name, sets, reps, alternatives: [] })
const DRAFT: RoutineDraft = { days: [{ name: 'Lunes', items: [item('Ronda lunar', 3, '400 m'), item('Vuelta larga', 1, '20 min')] }] }
const DATA = { day: '2026-12-29', name: 'Ronda lunar', intervals: [{ distanceMeters: 400, durationSeconds: 105 }, { distanceMeters: 400 }], restSeconds: 90 }

beforeEach(async () => {
  await db.delete()
  await db.open()
})
afterEach(() => vi.restoreAllMocks())

async function start() {
  const routine = await routines.importDraft(DRAFT, 'R')
  const tree = (await routines.getTree(routine.id))!
  const session = await sessions.start(routine.id, tree.days[0].id)
  const [short, long] = tree.days[0].items
  return { session, short, long, mark: { sessionId: session.id, itemId: short.id } }
}
const sets = async () => (await db.setLogs.toArray()).sort((a, b) => a.setNumber - b.setNumber)
const queued = async () => (await db.outbox.where('key').startsWith('runs:').toArray() as OutboxRow[]).map((o) => [o.id, o.op])

describe('save, edit and delete', () => {
  test('saves, records for upload and lists the most recent first', async () => {
    const older = await runs.save({ day: '2026-12-20', name: 'Vuelta larga', distanceMeters: 5000 })
    const newer = await runs.save(DATA)
    expect(await runs.list()).toEqual([newer, older])
    expect(await runs.get(newer.id)).toEqual(newer)
    expect(newer).toMatchObject(DATA)
    expect((await queued()).sort()).toEqual([[older.id, 'put'], [newer.id, 'put']].sort())
  })

  test('editing replaces the whole row and keeps when it was logged; the sets are not touched', async () => {
    const { mark } = await start()
    const saved = await runs.save(DATA, mark)
    const before = await sets()

    await runs.update(saved.id, { day: '2026-12-28', name: 'Ronda lunar', distanceMeters: 1000 })

    const found = (await runs.get(saved.id))!
    expect(found).toEqual({ id: saved.id, createdAt: saved.createdAt, updatedAt: found.updatedAt, day: '2026-12-28', name: 'Ronda lunar', distanceMeters: 1000 })
    expect(found.updatedAt > saved.updatedAt).toBe(true)
    expect(await sets()).toEqual(before)
  })

  test('deleting records it as deleted and leaves the sets', async () => {
    const { mark } = await start()
    const saved = await runs.save(DATA, mark)
    await runs.remove(saved.id)
    expect(await runs.list()).toEqual([])
    expect(await queued()).toEqual([[saved.id, 'delete']])
    expect(await db.setLogs.count()).toBe(3)
  })

  test('editing one that is no longer there does not revive it', async () => {
    const saved = await runs.save(DATA)
    await runs.remove(saved.id)
    await expect(runs.update(saved.id, DATA)).rejects.toThrow(RunGoneError)
    expect(await db.runs.count()).toBe(0)
    expect(await queued()).toEqual([[saved.id, 'delete']])
  })
})

describe('ticking the exercise', () => {
  test('marks all pending sets as done, without values, without overwriting the ticked ones', async () => {
    const { session, short, mark } = await start()
    const ticked = await sessions.logSet({ sessionId: session.id, itemId: short.id, exerciseName: 'Ronda lunar', setNumber: 2, reps: 1, doneAt: '2026-12-29T10:00:00.000Z' })

    await runs.save(DATA, mark)

    const found = await sets()
    expect(found.map((s) => s.id)).toEqual([1, 2, 3].map((n) => setLogId(session.id, short.id, n)))
    expect(found[1]).toEqual(ticked)
    for (const set of [found[0], found[2]]) {
      expect(set).toMatchObject({ exerciseName: 'Ronda lunar', exerciseKey: 'ronda lunar' })
      expect(set).not.toHaveProperty('durationSeconds')
      expect(set).not.toHaveProperty('reps')
      expect(set).not.toHaveProperty('weightKg')
    }
    expect(await db.outbox.where('key').startsWith('setLogs:').count()).toBe(3)
  })

  test('a single timed set gets the total duration', async () => {
    const { session, long } = await start()
    await runs.save({ ...DATA, name: 'Vuelta larga', intervals: Array.from({ length: 6 }, () => ({ distanceMeters: 400, durationSeconds: 105 })) },
      { sessionId: session.id, itemId: long.id })
    expect(await sets()).toMatchObject([{ itemId: long.id, durationSeconds: 630 }])
  })

  test('with the name of the alternative being done', async () => {
    const { mark } = await start()
    await runs.save({ ...DATA, name: 'Cuesta' }, mark)
    expect((await sets()).map((s) => s.exerciseKey)).toEqual(['cuesta', 'cuesta', 'cuesta'])
  })

  test.each(['terminada', 'borrada'])('with the session %s, saves the run and ticks nothing', async (how) => {
    const { session, mark } = await start()
    if (how === 'terminada') await sessions.finish(session.id, {})
    else await sessions.discard(session.id)
    await runs.save(DATA, mark)
    expect(await db.runs.count()).toBe(1)
    expect(await db.setLogs.count()).toBe(0)
  })

  test('all or nothing: if a set fails, not even the run remains', async () => {
    const { mark } = await start()
    vi.spyOn(db.setLogs, 'put').mockImplementation(() => { throw new Error('sin lugar') })
    await expect(runs.save(DATA, mark)).rejects.toThrow('sin lugar')
    expect(await db.runs.count()).toBe(0)
    expect(await queued()).toEqual([])
  })
})
