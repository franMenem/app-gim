import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { db } from '../db'
import { createRepos } from '../createRepos'
import { sampleDraft } from '../testFixtures'
import { ApiError } from './client'
import { syncNow } from './engine'
import type { SyncOutcome } from './protocol'
import { startScheduler } from './scheduler'
import { nextStamp, trackDelete, trackPut } from './track'

const { routines, sessions, reminders, food, profile } = createRepos()
let outcome: SyncOutcome
let sync: ReturnType<typeof vi.fn<() => Promise<SyncOutcome>>>
let stop: (() => void) | undefined
let visibility: DocumentVisibilityState

/** Lets the database and the live queries finish, without moving the test's clocks. */
const flush = async () => {
  for (let i = 0; i < 30; i++) await new Promise(resolve => setImmediate(resolve))
}
const advance = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms)
  await flush()
}
const setVisibility = async (value: DocumentVisibilityState) => {
  visibility = value
  document.dispatchEvent(new Event('visibilitychange'))
  await flush()
}
async function start() {
  stop = startScheduler(sync, db)
  await flush()
  await advance(0) // the first live query
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  outcome = 'ok'
  sync = vi.fn(async () => outcome)
  visibility = 'visible'
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})
afterEach(() => {
  stop?.()
  stop = undefined
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('startScheduler', () => {
  test('syncs on startup, on coming back to the app and on getting signal back', async () => {
    await start()
    expect(sync).toHaveBeenCalledTimes(1)
    await setVisibility('hidden')
    expect(sync).toHaveBeenCalledTimes(1)
    await setVisibility('visible')
    expect(sync).toHaveBeenCalledTimes(2)
    window.dispatchEvent(new Event('online'))
    await flush()
    expect(sync).toHaveBeenCalledTimes(3)
  })

  test('several changes in a row trigger a single sync, 5 s after the last one', async () => {
    const routine = await routines.importDraft(sampleDraft(), 'R')
    await start()
    sync.mockClear()
    for (const weeks of [4, 5, 6]) {
      await routines.setDuration(routine.id, weeks)
      await flush()
      await advance(3000)
    }
    expect(sync).not.toHaveBeenCalled()
    await advance(2000)
    expect(sync).toHaveBeenCalledTimes(1)
    await advance(60_000)
    expect(sync).toHaveBeenCalledTimes(1)
  })

  test('finishing a session syncs right away', async () => {
    const routine = await routines.importDraft(sampleDraft(), 'R')
    const session = await sessions.start(routine.id, (await routines.getTree(routine.id))!.days[0].id)
    await start()
    sync.mockClear()
    await sessions.finish(session.id, {})
    await flush()
    await advance(100) // the live query notifies on the next turn; it does not get anywhere near 5 s
    expect(sync).toHaveBeenCalledTimes(1)
  })

  test('creating, changing, pausing, marking, undoing and deleting a reminder is uploaded right away', async () => {
    await start()
    sync.mockClear()
    const soon = async () => {
      await flush()
      await advance(100) // very far from 5 s
    }
    const { id } = await reminders.create({ name: 'Creatina', timeOfDay: '09:00', days: [1] })
    const actions = [
      () => reminders.update(id, { name: 'Zinc', timeOfDay: '10:00', days: [2] }),
      () => reminders.setActive(id, false),
      () => reminders.markTaken(id, '2026-12-28'),
      () => reminders.undoTaken(id, '2026-12-28'),
      () => reminders.remove(id),
    ]
    await soon()
    expect(sync).toHaveBeenCalledTimes(1)
    for (const [i, action] of actions.entries()) {
      await action()
      await soon()
      expect(sync).toHaveBeenCalledTimes(i + 2)
    }
  })

  test('buying and changing the times are also uploaded right away', async () => {
    const draft = { name: 'Creatina', timeOfDay: '09:00', days: [1], stock: { unit: 'g', dose: 5, warnDays: 3, count: 10 } }
    const { id } = await reminders.create(draft)
    await start()
    sync.mockClear()
    await reminders.addStock(id, 5)
    await flush()
    await advance(100)
    expect(sync).toHaveBeenCalledTimes(1)
  })

  const rice = { foodId: 'arroz', name: 'Arroz', grams: 100, kcalPer100: 130, measure: 'g' as const }
  const anEntry = () => food.addEntry({ ...rice, day: '2026-12-28', meal: 'lunch' })
  const aFood = () => food.saveCustomFood({ name: 'Barrita', basis: 'hundred', kcal: 400, measure: 'g' })
  const waterWrite = (table: 'waterLogs' | 'waterGoals', data: object) =>
    db.transaction('rw', db.table(table), db.outbox, db.meta, async () => {
      const row = { id: '2026-12-28', createdAt: new Date().toISOString(), updatedAt: await nextStamp(db), ...data }
      await db.table(table).put(row)
      await trackPut(db, table, [row])
    })

  test.each([
    ['anotar una comida', async () => () => anEntry()],
    ['cambiar lo anotado', async () => {
      const { id } = await anEntry()
      return () => food.updateEntry(id, { ...rice, grams: 200 })
    }],
    ['borrar lo anotado', async () => {
      const { id } = await anEntry()
      return () => food.removeEntry(id)
    }],
    ['guardar un alimento propio', async () => () => aFood()],
    ['borrar un alimento propio', async () => {
      const { id } = await aFood()
      return () => food.removeCustomFood(id)
    }],
    ['poner un objetivo', async () => () => food.setGoal('2026-12-28', 2200)],
    ['sumar un vaso de agua', async () => () => waterWrite('waterLogs', { day: '2026-12-28', ml: 250 })],
    ['guardar el objetivo de agua', async () => () => waterWrite('waterGoals', { day: '2026-12-28', ml: 2000 })],
    ['cargar una lesión', async () => () => profile.addInjury('Codo')],
    ['cargar el peso', async () => () => profile.setWeight('2026-12-28', 80)],
    ['marcar un ejercicio con peso corporal', async () => () => profile.setMarked('Dominadas', true)],
  ] as Array<[string, () => Promise<() => Promise<unknown>>]>)('%s syncs right away', async (_name, prepare) => {
    const change = await prepare()
    await start()
    sync.mockClear()
    await change()
    await flush()
    await advance(100) // the live query notifies on the next turn; it does not get anywhere near 5 s
    expect(sync).toHaveBeenCalledTimes(1)
  })

  test('creating, editing and deleting a run is uploaded right away', async () => {
    await start()
    const row = { id: 'c1', day: '2026-12-28', name: 'Ronda lunar', distanceMeters: 1000, createdAt: '2026-12-28T10:00:00.000Z' }
    const changes: Array<[op: 'put' | 'delete', updatedAt: string]> = [
      ['put', '2026-12-28T10:00:00.000Z'], ['put', '2026-12-28T10:01:00.000Z'], ['delete', '2026-12-28T10:02:00.000Z'],
    ]
    for (const [op, updatedAt] of changes) {
      const before = sync.mock.calls.length
      await db.transaction('rw', db.runs, db.outbox, db.meta, () => (op === 'put'
        ? db.runs.put({ ...row, updatedAt }).then(() => trackPut(db, 'runs', [{ id: row.id, updatedAt }]))
        : db.runs.delete(row.id).then(() => trackDelete(db, 'runs', [{ id: row.id, updatedAt }]))))
      await flush()
      await advance(0)
      expect(sync.mock.calls.length, op).toBe(before + 1)
    }
  })

  test('after a food entry, a routine change still waits the 5 seconds', async () => {
    const routine = await routines.importDraft(sampleDraft(), 'R')
    await anEntry()
    await start()
    sync.mockClear()
    await routines.setDuration(routine.id, 4)
    await flush()
    await advance(4000)
    expect(sync).not.toHaveBeenCalled()
    await advance(1000)
    expect(sync).toHaveBeenCalledTimes(1)
  })

  test('offline it waits longer each time; when signal returns it syncs instantly', async () => {
    outcome = 'offline'
    await start()
    let calls = 1
    for (const wait of [10_000, 30_000, 120_000, 300_000, 300_000]) {
      await advance(wait - 1)
      expect(sync).toHaveBeenCalledTimes(calls)
      await advance(1)
      expect(sync).toHaveBeenCalledTimes(++calls)
    }
    outcome = 'ok'
    window.dispatchEvent(new Event('online'))
    await flush()
    expect(sync).toHaveBeenCalledTimes(++calls)
    await advance(600_000)
    expect(sync).toHaveBeenCalledTimes(calls)
    // the wait starts again from zero
    outcome = 'server_error'
    await setVisibility('visible')
    calls++
    await advance(10_000)
    expect(sync).toHaveBeenCalledTimes(calls + 1)
  })

  test('hidden it does not retry: it waits for the app to be visible again', async () => {
    outcome = 'offline'
    await start()
    await setVisibility('hidden')
    await advance(3_600_000)
    expect(sync).toHaveBeenCalledTimes(1)
    await setVisibility('visible')
    expect(sync).toHaveBeenCalledTimes(2)
  })

  test.each(['no_access', 'update_required'] as const)('with %s it does not retry on its own', async problem => {
    outcome = problem
    await start()
    await advance(3_600_000)
    expect(sync).toHaveBeenCalledTimes(1)
  })

  test('if sync throws, it is treated as a server error', async () => {
    sync.mockRejectedValueOnce(new Error('se rompió'))
    await start()
    await advance(10_000)
    expect(sync).toHaveBeenCalledTimes(2)
  })

  test('on stopping, no listeners or retries remain', async () => {
    outcome = 'offline'
    await start()
    stop!()
    window.dispatchEvent(new Event('online'))
    await routines.importDraft(sampleDraft(), 'R')
    await flush()
    await advance(3_600_000)
    expect(sync).toHaveBeenCalledTimes(1)
  })
})

describe('startScheduler without the server mark (first run of a version)', () => {
  test.each(['offline', 'no_access'] as const)('with a finished session and %s the requests stay bounded', async problem => {
    const routine = await routines.importDraft(sampleDraft(), 'R')
    const session = await sessions.start(routine.id, (await routines.getTree(routine.id))!.days[0].id)
    await sessions.finish(session.id, {})
    await db.meta.put({ key: 'cloudConnectedAt', value: '2026-12-28T10:00:00.000Z' })
    const api = { sync: vi.fn(async (): Promise<never> => { throw new ApiError(problem) }) }
    const finished: SyncOutcome[] = []
    const run = async () => {
      const result = await syncNow(db, api)
      finished.push(result)
      return result
    }
    /** Until `count` calls finish; with the loop none finishes. */
    const until = async (count: number) => {
      for (let i = 0; i < 100 && finished.length < count; i++) await advance(0)
      await flush()
    }

    stop = startScheduler(run, db)
    await until(1)
    expect(finished.length).toBeGreaterThan(0)
    // the startup one and, at most, one repeat because of the first record
    const first = api.sync.mock.calls.length
    expect(first).toBeLessThanOrEqual(2)

    let done = finished.length
    await advance(9_000)
    expect(api.sync).toHaveBeenCalledTimes(first)
    if (problem === 'no_access') {
      await advance(3_600_000)
      expect(api.sync).toHaveBeenCalledTimes(first)
      return
    }
    await advance(1_000)
    await until(++done)
    expect(api.sync).toHaveBeenCalledTimes(first + 1)
    await advance(29_000)
    expect(api.sync).toHaveBeenCalledTimes(first + 1)
    await advance(1_000)
    await until(++done)
    expect(api.sync).toHaveBeenCalledTimes(first + 2)
  })
})
