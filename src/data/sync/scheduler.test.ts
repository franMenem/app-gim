import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { db } from '../db'
import { createRepos } from '../createRepos'
import { sampleDraft } from '../testFixtures'
import type { SyncOutcome } from './protocol'
import { startScheduler } from './scheduler'
import { trackDelete, trackPut } from './track'

const { routines, sessions, reminders, food } = createRepos()
let outcome: SyncOutcome
let sync: ReturnType<typeof vi.fn<() => Promise<SyncOutcome>>>
let stop: (() => void) | undefined
let visibility: DocumentVisibilityState

/** Deja que la base y las consultas en vivo terminen, sin mover los relojes de la prueba. */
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
  await advance(0) // la primera consulta en vivo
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
  test('sincroniza al arrancar, al volver a la app y al volver la señal', async () => {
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

  test('varios cambios seguidos disparan una sola sincronización, 5 s después del último', async () => {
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

  test('terminar una sesión sincroniza enseguida', async () => {
    const routine = await routines.importDraft(sampleDraft(), 'R')
    const session = await sessions.start(routine.id, (await routines.getTree(routine.id))!.days[0].id)
    await start()
    sync.mockClear()
    await sessions.finish(session.id, {})
    await flush()
    await advance(100) // la consulta en vivo avisa en el siguiente turno; no llega ni cerca de los 5 s
    expect(sync).toHaveBeenCalledTimes(1)
  })

  test('crear, cambiar, pausar, marcar, deshacer y borrar un aviso se sube enseguida', async () => {
    await start()
    sync.mockClear()
    const soon = async () => {
      await flush()
      await advance(100) // muy lejos de los 5 s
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

  const rice = { foodId: 'arroz', name: 'Arroz', grams: 100, kcalPer100: 130, measure: 'g' as const }
  const anEntry = () => food.addEntry({ ...rice, day: '2026-12-28', meal: 'lunch' })
  const aFood = () => food.saveCustomFood({ name: 'Barrita', basis: 'hundred', kcal: 400, measure: 'g' })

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
  ] as Array<[string, () => Promise<() => Promise<unknown>>]>)('%s sincroniza enseguida', async (_name, prepare) => {
    const change = await prepare()
    await start()
    sync.mockClear()
    await change()
    await flush()
    await advance(100) // la consulta en vivo avisa en el siguiente turno; no llega ni cerca de los 5 s
    expect(sync).toHaveBeenCalledTimes(1)
  })

  test('crear, editar y borrar una carrera se sube enseguida', async () => {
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

  test('después de una comida, un cambio de rutina sigue esperando los 5 segundos', async () => {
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

  test('sin señal espera cada vez más; al volver la señal sincroniza al instante', async () => {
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
    // la espera vuelve a empezar de cero
    outcome = 'server_error'
    await setVisibility('visible')
    calls++
    await advance(10_000)
    expect(sync).toHaveBeenCalledTimes(calls + 1)
  })

  test('escondida no reintenta: espera a que la app vuelva a verse', async () => {
    outcome = 'offline'
    await start()
    await setVisibility('hidden')
    await advance(3_600_000)
    expect(sync).toHaveBeenCalledTimes(1)
    await setVisibility('visible')
    expect(sync).toHaveBeenCalledTimes(2)
  })

  test.each(['no_access', 'update_required'] as const)('con %s no reintenta sola', async problem => {
    outcome = problem
    await start()
    await advance(3_600_000)
    expect(sync).toHaveBeenCalledTimes(1)
  })

  test('si la sincronización lanza, se trata como un error del servidor', async () => {
    sync.mockRejectedValueOnce(new Error('se rompió'))
    await start()
    await advance(10_000)
    expect(sync).toHaveBeenCalledTimes(2)
  })

  test('al parar no quedan escuchas ni reintentos', async () => {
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
