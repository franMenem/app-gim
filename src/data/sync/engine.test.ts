import Dexie from 'dexie'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { exportBackup, importBackup } from '../backupService'
import { sampleDraft } from '../testFixtures'
import { validateBackup } from '../../domain/backup'
import { weekCompletedAt } from '../../domain/schedule'
import { settleConflicts } from './apply'
import { ApiError, createSyncApi } from './client'
import { createPost } from './http'
import { isSyncing, syncNow } from './engine'
import { fakeServiceWorker } from '../../test/fakeServiceWorker'
import { createFakeServer, type FakeServer } from './fakeServer'
import type { Change } from './protocol'
import { clearDevice, connect, createDevice, disconnect, snapshot, startWorkout, tick, type Device } from './testDevices'
import { CURSOR_KEY, nextStamp, SERVER_KEY, SYNCED_TABLES, trackDelete, trackPut, type SyncedTable } from './track'

let server: FakeServer
let iphone: Device
let computer: Device

const T0 = Date.parse('2026-12-26T12:00:00.000Z')
const MIN = 60_000
/** Each device may have a skewed clock; real time advances with `later`. */
let real = T0
const at = (skew = 0) => vi.setSystemTime(new Date(real + skew))
const later = (ms = MIN) => {
  real += ms
  at()
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  real = T0
  at()
  server = createFakeServer()
  iphone = createDevice('iphone', server)
  computer = createDevice('computer', server)
  await clearDevice(iphone)
  await clearDevice(computer)
  await connect(iphone)
  await connect(computer)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const sync = async (device: Device) => {
  later(1000)
  return syncNow(device.db, device.api)
}

/** Syncs alternately until neither has anything pending. */
async function settle(): Promise<void> {
  for (let round = 0; round < 6; round++) {
    expect(await sync(iphone)).toBe('ok')
    expect(await sync(computer)).toBe('ok')
    if ((await iphone.db.outbox.count()) + (await computer.db.outbox.count()) === 0) {
      expect(await sync(iphone)).toBe('ok')
      return
    }
  }
  throw new Error('no se estabiliza')
}

async function expectSame(): Promise<void> {
  const [a, b] = [await snapshot(iphone), await snapshot(computer)]
  expect(a).toEqual(b)
  for (const table of SYNCED_TABLES) expect(a[table]).toEqual(server.live(table))
}

const sets = async (device: Device) => (await device.db.setLogs.toArray()).sort((a, b) => a.setNumber - b.setNumber)

/** On adding a table the keys are renamed: what was stored now belongs to the previous version. */
async function updateApp(device: Device) {
  for (const key of [CURSOR_KEY, SERVER_KEY]) {
    const value = await device.meta.get(key)
    if (value === undefined) continue
    await device.db.meta.delete(key)
    await device.meta.set(`${key},anterior`, value)
  }
}

describe('syncNow entre dos dispositivos', () => {
  test('lo hecho en uno aparece en el otro: rutina, sesión, series, cambios y cierre', async () => {
    const { tree, session, routine } = await startWorkout(iphone)
    const [squat, jump, press] = tree.days[0].items
    await tick(iphone, session.id, squat.id, 1, { weightKg: 72.5 })
    await tick(iphone, session.id, jump.id, 1)
    await iphone.sessions.setOverrides(session.id, { swaps: { [squat.id]: 'Front Squat' }, joins: [[jump.id, press.id]] })
    await settle()
    await expectSame()
    expect((await computer.sessions.getOpen())?.id).toBe(session.id)
    expect((await computer.routines.getActiveTree())?.routine.id).toBe(routine.id)

    later()
    await computer.sessions.finish(session.id, { heelPain: 2, kneePain: 0, notes: 'Bien' })
    await computer.routines.updateItem({ ...squat, name: 'Sentadilla' })
    await computer.routines.removeItem(press.id)
    await settle()
    await expectSame()
    expect(await iphone.sessions.getOpen()).toBeUndefined()
    expect((await iphone.db.sessions.get(session.id))?.notes).toBe('Bien')
    expect((await iphone.routines.getItem(squat.id))?.name).toBe('Sentadilla')
    expect(await iphone.routines.getItem(press.id)).toBeUndefined()
    expect(await iphone.db.setLogs.count()).toBe(2)
  })

  test('si se pierde la respuesta después de guardar, el reintento deja todo igual y sin duplicados', async () => {
    const { tree, session } = await startWorkout(iphone)
    await tick(iphone, session.id, tree.days[0].items[0].id, 1)
    iphone.api.faults = ['after']
    const before = await snapshot(iphone)
    expect(await sync(iphone)).toBe('offline')
    expect(await snapshot(iphone)).toEqual(before)
    expect(await iphone.db.outbox.count()).toBeGreaterThan(0)

    await settle()
    await expectSame()
    expect(await computer.db.setLogs.count()).toBe(1)
    expect(await computer.db.sessions.count()).toBe(1)
    expect(await computer.db.routines.count()).toBe(1)
  })

  test('una edición hecha durante el envío sigue pendiente y no la pisa la respuesta', async () => {
    const { tree, session } = await startWorkout(iphone)
    const log = await tick(iphone, session.id, tree.days[0].items[0].id, 1, { weightKg: 60 })
    let edited = false
    iphone.api.afterServer = async () => {
      if (edited) return
      edited = true
      iphone.api.faults = ['before'] // and the next request of the same run does not go out
      later(1000)
      await iphone.sessions.updateSet({ ...log, weightKg: 80 })
    }
    expect(await sync(iphone)).toBe('offline')
    expect((await sets(iphone))[0].weightKg).toBe(80)
    expect(await iphone.db.outbox.get(`setLogs:${log.id}`)).toBeDefined()

    iphone.api.afterServer = undefined
    await settle()
    await expectSame()
    expect((await sets(computer))[0].weightKg).toBe(80)
  })

  test('con el reloj del iPhone 10 minutos atrasado, editar ahí un dato que vino de la compu queda en los dos', async () => {
    at(0)
    const routine = await computer.routines.importDraft(sampleDraft(), 'Rutina')
    await settle()
    later(1000)
    at(-10 * MIN)
    await iphone.routines.setDuration(routine.id, 8)
    await settle()
    await expectSame()
    expect((await computer.db.routines.get(routine.id))?.durationWeeks).toBe(8)
  })

  test('la semana elegida, el corte y la semana de cada entrenamiento viajan, y una fila sin ellos sigue valiendo', async () => {
    const { routine, tree, session } = await startWorkout(iphone)
    await tick(iphone, session.id, tree.days[0].items[0].id, 1)
    await iphone.sessions.finish(session.id, {})
    await settle()
    expect('currentWeek' in (await computer.db.routines.get(routine.id))!).toBe(false)
    expect('week' in (await computer.db.sessions.get(session.id))!).toBe(false)

    later()
    await iphone.routines.setDuration(routine.id, 6)
    await iphone.routines.setWeek(routine.id, 3, '2026-12-20T00:00:00.000Z')
    const next = await iphone.sessions.start(routine.id, tree.days[1].id)
    await tick(iphone, next.id, tree.days[1].items[0].id, 1)
    await iphone.sessions.finish(next.id, {})
    await settle()
    await expectSame()
    const expected = { currentWeek: 3, weekCutAt: '2026-12-20T00:00:00.000Z' }
    expect(await computer.db.routines.get(routine.id)).toMatchObject(expected)
    expect(server.live('routines')[0]).toMatchObject(expected)
    expect((await computer.db.sessions.get(next.id))?.week).toBe(3)
  })

  test('un entrenamiento que llega tarde de otro dispositivo cuenta para la semana que trae', async () => {
    const routine = await computer.routines.importDraft(sampleDraft(), 'Rutina', 4)
    await settle()
    const tree = (await computer.routines.getTree(routine.id))!
    const train = async (device: Device, day: number) => {
      later()
      const session = await device.sessions.start(routine.id, tree.days[day].id)
      await tick(device, session.id, tree.days[day].items[0].id, 1)
      later()
      await device.sessions.finish(session.id, {})
    }
    await train(iphone, 0) // still offline
    await train(computer, 1)
    const complete = async () => weekCompletedAt(tree, await computer.sessions.listFinished(routine.id), 1)
    expect(await complete()).toBeUndefined()
    await settle()
    expect(await complete()).toBeDefined()
  })

  test('las dos sesiones abiertas: la que cierra la sincronización queda con la semana que se veía', async () => {
    const routine = await iphone.routines.importDraft(sampleDraft(), 'Rutina', 6)
    await settle()
    const tree = (await iphone.routines.getTree(routine.id))!
    later()
    const older = await iphone.sessions.start(routine.id, tree.days[0].id)
    await tick(iphone, older.id, tree.days[0].items[0].id, 1)
    later()
    await computer.routines.setWeek(routine.id, 4)
    await computer.sessions.start(routine.id, tree.days[1].id)
    await settle()
    await expectSame()
    expect((await computer.db.sessions.get(older.id))?.week).toBe(4)
  })

  test('sin semana elegida, las dos viejas que se cierran quedan con la misma propuesta', async () => {
    const routine = await iphone.routines.importDraft(sampleDraft(), 'Rutina')
    await iphone.routines.setDuration(routine.id, 6)
    await settle()
    const tree = (await iphone.routines.getTree(routine.id))!
    await iphone.db.routines.update(routine.id, { activatedAt: new Date(real - 8 * 24 * 60 * MIN).toISOString() })
    const open = (id: string, hour: number) => iphone.db.sessions.add({
      id, routineId: routine.id, dayId: tree.days[0].id, startedAt: `2026-12-26T0${hour}:00:00.000Z`,
      overrides: { swaps: {}, joins: [] }, createdAt: `2026-12-26T0${hour}:00:00.000Z`, updatedAt: `2026-12-26T0${hour}:00:00.000Z`,
    })
    for (const [i, id] of ['a', 'b', 'c'].entries()) {
      await open(id, i + 1)
      await tick(iphone, id, tree.days[0].items[0].id, 1)
    }
    await settleSync()
    // with no sessions done before, the proposed week is 1 for both, even if on closing the first there is already one
    expect([(await iphone.db.sessions.get('a'))?.week, (await iphone.db.sessions.get('b'))?.week]).toEqual([1, 1])

    async function settleSync() {
      const tables = [iphone.db.routines, iphone.db.routineDays, iphone.db.routineItems, iphone.db.sessions, iphone.db.setLogs, iphone.db.outbox, iphone.db.meta]
      await iphone.db.transaction('rw', tables, async () => settleConflicts(iphone.db))
    }
  })

  test('la semana 1 que deja "Empezar" no le gana a un cambio hecho en otro dispositivo', async () => {
    const routine = await iphone.routines.importDraft(sampleDraft(), 'Rutina')
    await settle()
    const tree = (await iphone.routines.getTree(routine.id))!
    later()
    await computer.routines.setDuration(routine.id, 8)
    await sync(computer)
    await iphone.db.routines.update(routine.id, { durationWeeks: 3 }) // the iPhone has not found out yet
    later()
    await iphone.sessions.start(routine.id, tree.days[0].id)
    await settle()
    await expectSame()
    expect((await iphone.db.routines.get(routine.id))?.durationWeeks).toBe(8)
  })

  test('la misma serie tildada en los dos queda una sola vez, con el valor más nuevo', async () => {
    const { tree, session } = await startWorkout(iphone)
    const item = tree.days[0].items[0]
    await settle()
    await tick(iphone, session.id, item.id, 1, { weightKg: 60 })
    later()
    await tick(computer, session.id, item.id, 1, { weightKg: 65 })
    await settle()
    await expectSame()
    expect((await sets(iphone)).map(s => s.weightKg)).toEqual([65])
  })

  test('dos sesiones abiertas: queda la más nueva y la otra se cierra conservando sus series', async () => {
    const routine = await iphone.routines.importDraft(sampleDraft(), 'Rutina')
    await settle()
    const tree = (await iphone.routines.getTree(routine.id))!
    later()
    const older = await iphone.sessions.start(routine.id, tree.days[0].id)
    later()
    const set = await tick(iphone, older.id, tree.days[0].items[0].id, 1)
    later()
    const newer = await computer.sessions.start(routine.id, tree.days[1].id)
    await iphone.meta.set('restEndAt', 'x')
    await iphone.meta.set('restFor', '60')
    await settle()
    await expectSame()
    for (const device of [iphone, computer]) {
      expect((await device.sessions.getOpen())?.id).toBe(newer.id)
      expect((await device.db.sessions.get(older.id))?.finishedAt).toBe(set.doneAt)
      expect(await device.db.setLogs.count()).toBe(1)
    }
    expect(await iphone.meta.get('restEndAt')).toBeUndefined()
    expect(await iphone.meta.get('restFor')).toBeUndefined()
  })

  test('el descanso en curso no se toca si la sesión abierta es la misma', async () => {
    await startWorkout(iphone)
    await settle()
    await computer.meta.set('restEndAt', 'x')
    await iphone.routines.importDraft(sampleDraft(), 'Otra')
    await settle()
    expect(await computer.meta.get('restEndAt')).toBe('x')
  })

  test('la sesión cerrada por conflicto recibe sin perderse las series que el otro sube después', async () => {
    const routine = await iphone.routines.importDraft(sampleDraft(), 'Rutina')
    await settle()
    const tree = (await iphone.routines.getTree(routine.id))!
    later()
    const older = await iphone.sessions.start(routine.id, tree.days[0].id)
    expect(await sync(iphone)).toBe('ok')
    later()
    await tick(iphone, older.id, tree.days[0].items[0].id, 1) // not uploaded
    const newer = await computer.sessions.start(routine.id, tree.days[1].id)
    expect(await sync(computer)).toBe('ok') // brings the old one without sets and closes it
    expect(await sync(computer)).toBe('ok')
    await settle()
    await expectSame()
    expect(await computer.db.setLogs.where('sessionId').equals(older.id).count()).toBe(1)
    expect((await computer.sessions.getOpen())?.id).toBe(newer.id)
    expect((await computer.db.sessions.get(older.id))?.finishedAt).toBeDefined()
  })

  test('borrar en la compu una sesión que en el iPhone tiene series no borra esas series', async () => {
    const { tree, session } = await startWorkout(iphone)
    await settle()
    later()
    await tick(iphone, session.id, tree.days[0].items[0].id, 1) // not uploaded
    later()
    await computer.sessions.discard(session.id) // on the computer it has no sets
    expect(await sync(computer)).toBe('ok')
    await settle()
    await expectSame()
    expect((await computer.db.sessions.get(session.id))?.id).toBe(session.id)
    expect(await computer.db.setLogs.count()).toBe(1)
  })

  test('el borrado de una sesión y el de sus series no la reviven, aunque lleguen en otro orden', async () => {
    const { tree, session } = await startWorkout(iphone)
    const log = await tick(iphone, session.id, tree.days[0].items[0].id, 1)
    await settle()
    later()
    await computer.sessions.removeSet(log.id)
    await computer.sessions.discard(session.id)
    await settle()
    await expectSame()
    expect(await iphone.db.sessions.count()).toBe(0)
    expect(await iphone.db.setLogs.count()).toBe(0)
  })

  test('dos rutinas activas: los dos terminan con la misma, la última activada', async () => {
    const first = await iphone.routines.importDraft(sampleDraft(), 'Una')
    later()
    const second = await computer.routines.importDraft(sampleDraft(), 'Dos')
    await settle()
    await expectSame()
    for (const device of [iphone, computer]) {
      expect((await device.db.routines.toArray()).filter(r => r.isActive).map(r => r.id)).toEqual([second.id])
    }
    expect((await iphone.db.routines.get(first.id))?.activatedAt).toBe(first.activatedAt)
  })

  test('sin ninguna rutina activa se activa la última, sin tocar activatedAt', async () => {
    const first = await iphone.routines.importDraft(sampleDraft(), 'Una')
    later()
    const second = await iphone.routines.importDraft(sampleDraft(), 'Dos')
    await settle()
    later()
    await computer.routines.remove(second.id)
    await settle()
    await expectSame()
    expect(await iphone.db.routines.get(first.id)).toMatchObject({ isActive: true, activatedAt: first.activatedAt })
  })

  test('activar otra rutina en la compu no corta la sesión abierta del iPhone', async () => {
    const other = await computer.routines.importDraft(sampleDraft(), 'Otra')
    await settle()
    later()
    const { session, routine } = await startWorkout(iphone)
    await settle()
    later()
    await computer.routines.activate(other.id)
    await settle()
    await expectSame()
    expect((await iphone.sessions.getOpen())?.id).toBe(session.id)
    expect((await iphone.sessions.getOpen())?.routineId).toBe(routine.id)
    expect((await iphone.routines.getActiveTree())?.routine.id).toBe(other.id)
  })

  test('destildar, sincronizar y volver a tildar con el reloj atrasado conserva la serie', async () => {
    const { tree, session } = await startWorkout(iphone)
    const item = tree.days[0].items[0]
    const log = await tick(iphone, session.id, item.id, 1)
    await settle()
    later()
    await computer.sessions.removeSet(log.id)
    await settle()
    later()
    at(-10 * MIN)
    await tick(iphone, session.id, item.id, 1)
    await settle()
    await expectSame()
    expect(await computer.db.setLogs.count()).toBe(1)
  })

  test('un RM cargado en uno aparece en el otro, y su borrado también llega', async () => {
    const first = await iphone.maxes.add({ exerciseName: 'Back Squat', weightKg: 61, source: 'manual' })
    later()
    const second = await iphone.maxes.add({ exerciseName: 'Back Squat', weightKg: 64, source: 'estimated' })
    await settle()
    expect(await computer.maxes.forExercise('back squat')).toEqual([second, first])

    later()
    await computer.maxes.remove(second.id)
    await settle()
    expect(await iphone.maxes.forExercise('back squat')).toEqual([first])
    await expectSame()
  })

  const rice = { foodId: 'arroz', name: 'Arroz', grams: 100, kcalPer100: 130, proteinPer100: 2.5, measure: 'g' as const }

  test('lo anotado, los propios y el objetivo aparecen en el otro, y los borrados también llegan', async () => {
    const entry = await iphone.food.addEntry({ ...rice, day: '2026-12-28', meal: 'lunch' })
    const own = await iphone.food.saveCustomFood({ name: 'Barrita', basis: 'portion', kcal: 132, portionGrams: 30, measure: 'g' })
    await iphone.food.setGoal('2026-12-28', 2200)
    await settle()
    expect(await computer.food.entry(entry.id)).toEqual(entry)
    expect(await computer.food.customFoods()).toEqual([own])
    expect(await computer.food.goals()).toMatchObject([{ id: '2026-12-28', kcal: 2200 }])

    later()
    await computer.food.removeEntry(entry.id)
    await computer.food.removeCustomFood(own.id)
    await computer.food.setGoal('2026-12-28')
    await settle()
    expect(await iphone.food.hasEntries()).toBe(false)
    expect(await iphone.food.customFoods()).toEqual([])
    expect((await iphone.food.goals())[0]).not.toHaveProperty('kcal')
    await expectSame()
  })

  test('el objetivo del mismo día puesto en los dos queda uno solo, el más nuevo', async () => {
    await iphone.food.setGoal('2026-12-28', 2200)
    later()
    await computer.food.setGoal('2026-12-28', 1900)
    await settle()
    for (const device of [iphone, computer]) expect((await device.food.goals()).map(g => g.kcal)).toEqual([1900])
    await expectSame()
  })

  test('una novedad de una tabla desconocida se ignora y el resto se aplica', async () => {
    const routine = await computer.routines.importDraft(sampleDraft(), 'Rutina')
    await sync(computer)
    iphone.api.afterServer = (_request, response) => {
      response.changes.unshift(
        { table: 'figures', op: 'put', row: { id: 'fig:x', updatedAt: new Date().toISOString() } },
        { table: 'figures', op: 'delete', id: 'fig:y', updatedAt: new Date().toISOString() },
      )
    }
    expect(await sync(iphone)).toBe('ok')
    expect((await iphone.routines.getActiveTree())?.routine.id).toBe(routine.id)
  })

  test('una fila rechazada no frena a las demás y se reintenta solo si cambia', async () => {
    const routine = await iphone.routines.importDraft(sampleDraft(), 'Mala')
    server.rejects = (table, row) => (table === 'routines' && (row as { name?: string }).name === 'Mala' ? 'campo inválido' : undefined)
    expect(await sync(iphone)).toBe('ok')
    expect(server.live('routineItems')).toHaveLength(5)
    expect(server.live('routines')).toHaveLength(0)
    expect(await iphone.db.outbox.toArray()).toMatchObject([{ key: `routines:${routine.id}`, blocked: 'campo inválido' }])

    iphone.api.requests = []
    expect(await sync(iphone)).toBe('ok')
    expect(iphone.api.requests.flatMap(r => r.changes)).toEqual([])

    server.rejects = undefined
    later()
    await iphone.routines.setDuration(routine.id, 4)
    expect(await sync(iphone)).toBe('ok')
    expect(server.live('routines')).toHaveLength(1)
    expect(await iphone.db.outbox.count()).toBe(0)
  })

  test('1.200 series viejas bajan completas a un dispositivo nuevo', async () => {
    const { session } = await startWorkout(iphone)
    await iphone.db.transaction('rw', iphone.db.setLogs, iphone.db.outbox, async () => {
      for (let n = 1; n <= 1200; n++) {
        const stamp = new Date(T0 - 1_000_000 + n).toISOString()
        const row = { id: `s${n}`, sessionId: session.id, exerciseName: 'Remo', exerciseKey: 'remo', setNumber: n, reps: 5, doneAt: stamp, createdAt: stamp, updatedAt: stamp }
        await iphone.db.setLogs.add(row)
        await iphone.db.outbox.add({ key: `setLogs:s${n}`, table: 'setLogs', id: `s${n}`, op: 'put', updatedAt: stamp, queuedAt: stamp, token: `t${n}` })
      }
    })
    expect(await sync(iphone)).toBe('ok')
    expect(iphone.api.requests.every(r => r.changes.length <= 200)).toBe(true)
    expect(await iphone.db.outbox.count()).toBe(0)

    expect(await sync(computer)).toBe('ok')
    expect(await computer.db.setLogs.count()).toBe(1200)
  }, 30_000)

  test('un fallo a mitad de camino no aplica nada ni mueve el cursor', async () => {
    server = createFakeServer({ pageSize: 3 })
    iphone.api = server.api()
    computer.api = server.api()
    await startWorkout(computer)
    expect(await sync(computer)).toBe('ok')
    iphone.api.faults = [undefined, 'before'] // the first page gets through and the second is cut
    const cursor = await iphone.meta.get(CURSOR_KEY)
    expect(await sync(iphone)).toBe('offline')
    for (const rows of Object.values(await snapshot(iphone))) expect(rows).toEqual([])
    expect(await iphone.meta.get(CURSOR_KEY)).toBe(cursor)
    expect(await iphone.meta.get('syncProblem')).toBe('offline')

    expect(await sync(iphone)).toBe('ok')
    await expectSame()
    expect(await iphone.meta.get('syncProblem')).toBeUndefined()
    expect(await iphone.meta.get('lastSyncAt')).toBeDefined()
  })

  test('si la versión del servidor llega y después se corta, el reintento la vuelve a pedir', async () => {
    const routine = await iphone.routines.importDraft(sampleDraft(), 'Rutina')
    await settle()
    later()
    at(-10 * MIN)
    await iphone.routines.setDuration(routine.id, 3) // stays pending, older than the computer's
    later(20 * MIN)
    await computer.routines.setDuration(routine.id, 8)
    await sync(computer)
    // the iPhone already passed that rev: the only way to receive it is as the response to its old change
    const cursor = String(Math.max(...[...server.rows.values()].map(s => s.rev)))
    await iphone.meta.set(CURSOR_KEY, cursor)
    iphone.api.afterServer = () => {
      iphone.api.afterServer = undefined
      iphone.api.faults = ['before']
      return iphone.sessions.start(routine.id, routine.id) // something new pending, so that there is another request
    }
    expect(await sync(iphone)).toBe('offline')
    expect(await sync(iphone)).toBe('ok')
    expect((await iphone.db.routines.get(routine.id))?.durationWeeks).toBe(8)
  })

  test('borrar algo que el servidor todavía no tenía no deja distintos a los dispositivos', async () => {
    server = createFakeServer({ pageSize: 2 })
    iphone.api = server.api()
    computer.api = server.api()
    const { tree, session } = await startWorkout(iphone)
    await settle()
    later()
    await computer.routines.importDraft(sampleDraft(), 'Muchas novedades') // so that the iPhone needs several pages
    expect(await sync(computer)).toBe('ok')
    later()
    const item = tree.days[0].items[0]
    const log = await tick(computer, session.id, item.id, 1) // the computer ticked it before, and has not uploaded it yet
    later()
    await tick(iphone, session.id, item.id, 1)
    later()
    await iphone.sessions.removeSet(log.id) // the iPhone unticked it afterwards, without ever having uploaded it
    let pushed = false
    iphone.api.afterServer = async () => {
      if (pushed) return
      pushed = true
      await syncNow(computer.db, computer.api) // uploads its set when the deletion has already gone by
    }
    expect(await sync(iphone)).toBe('ok')
    expect(iphone.api.requests.length).toBeGreaterThan(1)
    await settle()
    await expectSame()
  })

  test('respuestas 401, 409, 500, corte y espera agotada dan su outcome y no tocan datos', async () => {
    await startWorkout(iphone)
    const before = { tables: await snapshot(iphone), outbox: await iphone.db.outbox.toArray(), cursor: await iphone.meta.get(CURSOR_KEY) }
    const respond = (status: number, body: string) => (async () => new Response(body, { status })) as typeof fetch
    const hangs: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(new DOMException('abort', 'AbortError'))))
    const cases: Array<[typeof fetch, string]> = [
      [respond(401, '{"code":"no_access","message":""}'), 'no_access'],
      [respond(409, '{"code":"update_required","message":""}'), 'update_required'],
      [respond(422, '{"code":"invalid_request","message":""}'), 'server_error'],
      [respond(500, '{"code":"server_error","message":""}'), 'server_error'],
      [respond(200, '<!doctype html>'), 'server_error'],
      [respond(200, '{"cursor":1,"changes":[{"table":"routines","op":"put"}],"hasMore":false,"rejected":[]}'), 'server_error'],
      [async () => { throw new TypeError('Load failed') }, 'offline'],
    ]
    for (const [fetchFn, outcome] of cases) {
      expect(await syncNow(iphone.db, createSyncApi(createPost(undefined, fetchFn)))).toBe(outcome)
      expect(await iphone.meta.get('syncProblem')).toBe(outcome)
    }

    vi.useRealTimers()
    vi.useRealTimers() // there were already fake clocks for the date only: they have to be removed to change which ones they are
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    let asked = false
    const pending = syncNow(iphone.db, createSyncApi(createPost(undefined, (url, init) => { asked = true; return hangs(url, init) })))
    while (!asked) await new Promise(resolve => setImmediate(resolve))
    await vi.advanceTimersByTimeAsync(30_000)
    expect(await pending).toBe('offline')

    expect({ tables: await snapshot(iphone), outbox: await iphone.db.outbox.toArray(), cursor: await iphone.meta.get(CURSOR_KEY) }).toEqual(before)
  })

  test.each([[409, '{"code":"update_required","message":""}', 1], [500, '{"code":"server_error","message":""}', 0]])(
    'con un %i busca la versión nueva de la app si el servidor la pide', async (status, body, searches) => {
      const sw = fakeServiceWorker()
      await syncNow(iphone.db, createSyncApi(createPost(undefined, async () => new Response(body, { status }))))
      expect(sw.registration.update).toHaveBeenCalledTimes(searches)
      sw.stop()
    })

  test('sin respuesta del servidor, el acceso vencido se sigue avisando; con una buena, se va', async () => {
    const respond = (status: number, body: string) => async () => new Response(body, { status })
    const run = (fetchFn: typeof fetch) => syncNow(iphone.db, createSyncApi(createPost(undefined, fetchFn)))
    await run(respond(401, '{"code":"no_access","message":""}'))
    expect(await run(async () => { throw new TypeError('Load failed') })).toBe('offline')
    expect(await iphone.meta.get('syncProblem')).toBe('no_access')
    expect(await run(respond(500, '{"code":"server_error","message":""}'))).toBe('server_error')
    expect(await iphone.meta.get('syncProblem')).toBe('no_access')
    expect(await sync(iphone)).toBe('ok')
    expect(await iphone.meta.get('syncProblem')).toBeUndefined()
  })

  test('dos pedidos a la vez hacen una corrida y la repiten una sola vez', async () => {
    iphone.api.requests = []
    const all = [syncNow(iphone.db, iphone.api), syncNow(iphone.db, iphone.api), syncNow(iphone.db, iphone.api)]
    expect(await Promise.all(all)).toEqual(['ok', 'ok', 'ok'])
    expect(iphone.api.requests).toHaveLength(2)
  })

  test('restaurar un respaldo en uno deja al otro igual a ese respaldo', async () => {
    const { tree, session } = await startWorkout(iphone)
    await tick(iphone, session.id, tree.days[0].items[0].id, 1, { weightKg: 70 })
    await iphone.sessions.finish(session.id, {})
    await settle()
    const backup = await exportBackup(iphone.db)
    expect(validateBackup(JSON.parse(JSON.stringify(backup))).ok).toBe(true)
    later()
    const extra = await startWorkout(computer, 'Después del respaldo')
    await tick(computer, extra.session.id, extra.tree.days[0].items[0].id, 1)
    await computer.sessions.finish(extra.session.id, {})
    await settle()

    later()
    expect(await sync(computer)).toBe('ok')
    await importBackup(backup, computer.db)
    await settle()
    await expectSame()
    const strip = (rows: Array<{ id: string; updatedAt: string }>) => rows.map(({ updatedAt: _u, ...r }) => r).sort((a, b) => (a.id < b.id ? -1 : 1))
    const after = await exportBackup(iphone.db)
    for (const table of SYNCED_TABLES) expect(strip(after[table]!)).toEqual(strip(backup[table]!))
  })

  test('una restauración cortada entre dos envíos termina con los dos en la rutina activa del respaldo y el mismo activatedAt', async () => {
    const wanted = await computer.routines.importDraft(sampleDraft(), 'La del respaldo')
    await settle()
    const backup = await exportBackup(computer.db)
    later()
    // many extra exercises, so that the restore does not fit in a single send
    const big = sampleDraft()
    big.days[0].items = Array.from({ length: 450 }, () => big.days[0].items[2])
    await computer.routines.importDraft(big, 'La nueva')
    await settle()

    later()
    await importBackup(backup, computer.db)
    computer.api.faults = [undefined, 'before'] // the first send goes out and the rest do not
    expect(await sync(computer)).toBe('offline')
    expect(await sync(iphone)).toBe('ok') // sees the restore half done
    expect(await sync(iphone)).toBe('ok')
    await settle()
    await expectSame()
    for (const device of [iphone, computer]) {
      const active = (await device.db.routines.toArray()).filter(r => r.isActive)
      expect(active.map(r => [r.id, r.activatedAt])).toEqual([[wanted.id, wanted.activatedAt]])
    }
  }, 30_000)

  test('un cierre con dolor y nota hecho sin señal no lo pisa el cierre automático del otro', async () => {
    const routine = await iphone.routines.importDraft(sampleDraft(), 'Rutina')
    await settle()
    const tree = (await iphone.routines.getTree(routine.id))!
    later()
    const older = await iphone.sessions.start(routine.id, tree.days[0].id)
    await tick(iphone, older.id, tree.days[0].items[0].id, 1)
    expect(await sync(iphone)).toBe('ok')
    later()
    await computer.sessions.start(routine.id, tree.days[1].id) // has not yet seen the iPhone's
    later()
    at(-10 * MIN)
    await iphone.sessions.finish(older.id, { heelPain: 7, notes: 'Me dolió' }) // offline and with a slow clock
    expect(await sync(computer)).toBe('ok') // sees two open ones and closes the old one
    expect((await computer.db.sessions.get(older.id))?.finishedAt).toBeDefined()
    expect(await sync(computer)).toBe('ok') // and uploads the fix before the iPhone uploads its close
    await settle()
    await expectSame()
    for (const device of [iphone, computer]) {
      expect(await device.db.sessions.get(older.id)).toMatchObject({ heelPain: 7, notes: 'Me dolió' })
    }
  })

  test('un cambio real le gana al arreglo automático aunque haya salido en el mismo milisegundo siguiente', async () => {
    const first = await iphone.routines.importDraft(sampleDraft(), 'Una')
    later()
    await iphone.routines.importDraft(sampleDraft(), 'Dos')
    await settle()
    // the iPhone saw nothing newer than the row, and its clock is slow: its next change is what was seen + the minimum
    const row = (await iphone.db.routines.get(first.id))!
    await iphone.meta.set('lastStamp', row.updatedAt)
    at(-60 * MIN)
    await iphone.routines.setDuration(first.id, 8)
    const real8 = (await iphone.db.routines.get(first.id))!
    expect(Date.parse(real8.updatedAt) - Date.parse(row.updatedAt)).toBeGreaterThan(1)
  })
})

describe('el cursor que dejó una versión con menos tablas', () => {
  test('aunque la página vieja lo vuelva a escribir después de actualizar la base, los RM bajan igual', async () => {
    await startWorkout(iphone)
    await settle()
    const max = await computer.maxes.add({ exerciseName: 'Back Squat', weightKg: 61, source: 'manual' })
    expect(await sync(computer)).toBe('ok')
    // the just-updated iPhone: nothing of what the new version left, and something of its own not uploaded
    await iphone.db.meta.where('key').startsWith('syncCursor').delete()
    later()
    const pending = await iphone.maxes.add({ exerciseName: 'Remo', weightKg: 40, source: 'manual' })
    // the old page left open opens the already updated database and saves its cursor, beyond the 1RM it ignored
    const old = new Dexie(iphone.db.name)
    old.version(2).stores({ meta: 'key' })
    await old.open()
    await old.table('meta').put({ key: 'syncCursor', value: String(Math.max(...[...server.rows.values()].map(s => s.rev))) })
    old.close()

    expect(await sync(iphone)).toBe('ok')
    expect(await iphone.maxes.forExercise('back squat')).toEqual([max])
    expect(await iphone.maxes.forExercise('remo')).toEqual([pending])
    await settle()
    await expectSame()
    expect(await iphone.db.exerciseMaxes.count()).toBe(2)
  })
})

describe('el cursor de una versión con menos tablas', () => {
  const rice = {
    foodId: 'arroz', name: 'Arroz', grams: 100, kcalPer100: 130, measure: 'g' as const,
    day: '2026-12-26', meal: 'lunch' as const,
  }
  const newestRev = () => String(Math.max(...[...server.rows.values()].map(s => s.rev)))

  /** What that version does on syncing: it ignores rows of tables it does not know and saves how far it got. */
  async function oldVersionSyncs(device: Device) {
    const old = new Dexie(device.db.name)
    old.version(2).stores({ meta: 'key' })
    await old.open()
    await old.table('meta').put({ key: 'syncCursor', value: newestRev() })
    old.close()
  }

  async function eatOnComputer() {
    const entry = await computer.food.addEntry(rice)
    expect(await sync(computer)).toBe('ok')
    return entry
  }

  test('recién actualizada no usa el `syncCursor` guardado: pide todo desde cero', async () => {
    await settle()
    const entry = await eatOnComputer()
    // how a phone is left on updating: only the previous version's cursor, already beyond the food
    await iphone.db.meta.delete(CURSOR_KEY)
    await iphone.meta.set('syncCursor', newestRev())
    iphone.api.requests.length = 0

    expect(await sync(iphone)).toBe('ok')
    expect(iphone.api.requests[0].cursor).toBe(0)
    expect(await iphone.db.foodEntries.toArray()).toEqual([entry])
  })

  test('aunque la página vieja que quedó abierta sincronice después de actualizar, la comida baja igual', async () => {
    await startWorkout(iphone)
    await settle()
    const entry = await eatOnComputer()
    await oldVersionSyncs(iphone)

    expect(await sync(iphone)).toBe('ok')
    expect(await iphone.db.foodEntries.toArray()).toEqual([entry])
    await settle()
    await expectSame()
  })

  test('volver a la versión anterior y de nuevo a esta no pierde lo que llegó en el medio', async () => {
    await startWorkout(iphone)
    const first = await eatOnComputer()
    await settle()
    const second = await eatOnComputer()
    await oldVersionSyncs(iphone)

    expect(await sync(iphone)).toBe('ok')
    expect((await iphone.db.foodEntries.toArray()).map(e => e.id).sort()).toEqual([first.id, second.id].sort())
    await settle()
    await expectSame()
  })
})

describe('desconectar, restaurar y reconectar', () => {
  test('un respaldo viejo no borra ni pisa nada en ningún dispositivo', async () => {
    const { tree, session, routine } = await startWorkout(iphone)
    const [squat, jump] = tree.days[0].items
    const first = await tick(iphone, session.id, squat.id, 1, { weightKg: 60 })
    await iphone.sessions.finish(session.id, {})
    await settle()
    const old = await exportBackup(computer.db)

    // after the backup: another routine, another session, a corrected set and a renamed exercise
    later()
    const newer = await startWorkout(iphone, 'Después del respaldo')
    await tick(iphone, newer.session.id, newer.tree.days[0].items[0].id, 1)
    await iphone.sessions.finish(newer.session.id, {})
    await iphone.sessions.updateSet({ ...first, weightKg: 75 })
    await iphone.routines.updateItem({ ...jump, name: 'Salto' })
    await settle()
    const before = await snapshot(iphone)

    later()
    await disconnect(computer)
    await importBackup(old, computer.db)
    later()
    await connect(computer)
    await settle()
    await expectSame()
    expect(await snapshot(iphone)).toEqual(before)
    expect((await computer.db.setLogs.get(first.id))?.weightKg).toBe(75)
    expect((await computer.routines.getActiveTree())?.routine.id).not.toBe(routine.id)
  })
})

describe('la base del servidor se vacía o vuelve a un punto anterior', () => {
  /** A finished session with one set, already on both. */
  async function trained() {
    const work = await startWorkout(iphone)
    const first = await tick(iphone, work.session.id, work.tree.days[0].items[0].id, 1, { weightKg: 60 })
    await iphone.sessions.finish(work.session.id, {})
    await settle()
    return { ...work, first }
  }

  test('vaciada: los dispositivos vuelven a subir todo y quedan iguales', async () => {
    await trained()
    const before = await snapshot(iphone)
    server.wipe()
    await settle()
    await expectSame()
    expect(await snapshot(computer)).toEqual(before)
    expect(await computer.meta.get(SERVER_KEY)).toBe(server.id)
  })

  test('vuelta atrás: se entera también el que sincroniza después, aunque el primero ya haya adelantado los rev', async () => {
    const { tree, session, first } = await trained()
    const point = server.checkpoint()
    later()
    await iphone.sessions.updateSet({ ...first, weightKg: 70 })
    await iphone.sessions.logSet({ sessionId: session.id, itemId: tree.days[0].items[0].id, exerciseName: 'Back Squat', setNumber: 2, reps: 5, doneAt: new Date().toISOString() })
    await settle()
    const before = await snapshot(iphone)
    server.rollback(point)
    expect(await sync(computer)).toBe('ok') // its cursor was left ahead: this gives it away
    await settle()
    await expectSame()
    expect(await snapshot(computer)).toEqual(before)
  })

  test('reconectar después de desconectar, con la base ya vaciada, vuelve a subir todo', async () => {
    await trained()
    const before = await snapshot(iphone)
    await disconnect(iphone)
    server.wipe()
    await connect(iphone)
    await settle()
    await expectSame()
    expect(await snapshot(iphone)).toEqual(before)
  })

  test('un servidor que pide empezar de cero todo el tiempo no deja la corrida en un ciclo', async () => {
    await trained()
    let calls = 0
    iphone.api.sync = async () => {
      expect(++calls).toBeLessThan(5)
      return { serverId: `s${calls}`, reset: true, cursor: 0, changes: [], hasMore: false, rejected: [] }
    }
    expect(await sync(iphone)).toBe('server_error')
    expect(calls).toBe(2)
  })
})

describe('el cursor, que habilita editar la dieta, solo existe después de una bajada completa', () => {
  test('la base cambia en medio de la primera bajada de un teléfono recién actualizado y la corrida se corta', async () => {
    await computer.diet.setNote('De base: verduras.')
    expect(await sync(computer)).toBe('ok')
    for (const name of ['Creatina', 'Zinc']) await iphone.reminders.create({ name, timeOfDay: '09:00', days: [1] })
    await iphone.db.meta.bulkDelete([SERVER_KEY, CURSOR_KEY]) // how it is left on updating
    const api = iphone.api.sync.bind(iphone.api)
    let calls = 0
    iphone.api.sync = async (request) => {
      calls += 1
      if (calls === 2) server.wipe()
      if (calls === 3) throw new ApiError('offline')
      return api(request)
    }
    later(1000)
    expect(await syncNow(iphone.db, iphone.api, { batchSize: 1 })).toBe('offline')
    expect(await iphone.meta.get(CURSOR_KEY)).toBeUndefined()
    // what is here has already been recorded to upload it again
    expect(await iphone.db.outbox.count()).toBe(2)

    iphone.api.sync = api
    await settle()
    await expectSame()
    expect(await iphone.meta.get(CURSOR_KEY)).toBeDefined()
  })
})

describe('rutinas que siguen en uso aunque otro las haya borrado', () => {
  const wholeRoutine = async (device: Device, routineId: string) => {
    const tree = await device.routines.getTree(routineId)
    return tree?.days.map(d => d.items.length)
  }

  test('activar otra rutina sin señal después de una restauración ajena no la deja sin días', async () => {
    await computer.routines.importDraft(sampleDraft(), 'La vieja')
    await settle()
    const backup = await exportBackup(computer.db)
    later()
    const newer = await computer.routines.importDraft(sampleDraft(), 'La nueva')
    await settle()

    later()
    await importBackup(backup, computer.db) // the new one disappears
    expect(await sync(computer)).toBe('ok')
    later()
    await iphone.routines.activate(backup.routines[0].id) // has not found out yet: deactivates the new one
    await settle()
    await expectSame()
    for (const device of [iphone, computer]) {
      expect((await device.db.routines.get(newer.id))?.isActive).toBe(false)
      expect(await wholeRoutine(device, newer.id)).toEqual([3, 2])
    }
  })

  test('entrenar sin señal en una rutina que el otro borró conserva la rutina entera', async () => {
    const routine = await iphone.routines.importDraft(sampleDraft(), 'La que entreno')
    later()
    await iphone.routines.importDraft(sampleDraft(), 'Otra')
    await iphone.routines.activate(routine.id)
    await settle()
    later()
    const tree = (await iphone.routines.getTree(routine.id))!
    const session = await iphone.sessions.start(routine.id, tree.days[0].id) // offline
    await tick(iphone, session.id, tree.days[0].items[0].id, 1)
    later()
    await computer.routines.remove(routine.id)
    expect(await sync(computer)).toBe('ok')

    expect(await sync(iphone)).toBe('ok')
    expect(await wholeRoutine(iphone, routine.id)).toEqual([3, 2])
    await settle()
    await expectSame()
    expect((await computer.sessions.getOpen())?.id).toBe(session.id)
    expect(await wholeRoutine(computer, routine.id)).toEqual([3, 2])
    expect((await computer.db.routines.toArray()).filter(r => r.isActive)).toHaveLength(1)
  })

  test('borrar un ejercicio suelto de la rutina de una sesión abierta no se deshace', async () => {
    const { tree, routine } = await startWorkout(iphone)
    await settle()
    later()
    await computer.routines.removeItem(tree.days[0].items[2].id)
    await settle()
    await expectSame()
    expect(await wholeRoutine(iphone, routine.id)).toEqual([2, 2])
  })

  test('al conservar la rutina en uso, el ejercicio borrado suelto antes sigue borrado', async () => {
    const { tree, routine } = await startWorkout(iphone)
    await settle()
    later()
    await computer.routines.removeItem(tree.days[0].items[2].id)
    later()
    await computer.routines.remove(routine.id) // without seeing yet that the iPhone is training with it
    expect(await sync(computer)).toBe('ok')
    expect(await sync(iphone)).toBe('ok')
    await settle()
    await expectSame()
    expect(await wholeRoutine(iphone, routine.id)).toEqual([2, 2])
  })

  test('el borrado de una rutina que nadie está usando llega igual, aunque salga en varios envíos', async () => {
    const kept = await computer.routines.importDraft(sampleDraft(), 'Queda')
    later()
    const gone = await computer.routines.importDraft(sampleDraft(), 'Se va')
    await settle()
    later()
    await computer.routines.remove(gone.id)
    let pulled = false
    computer.api.afterServer = async () => {
      if (pulled) return
      pulled = true
      expect(await syncNow(iphone.db, iphone.api)).toBe('ok') // sees the deletion half done
    }
    expect(await syncNow(computer.db, computer.api, { batchSize: 2 })).toBe('ok')
    computer.api.afterServer = undefined
    await settle()
    await expectSame()
    expect((await iphone.db.routines.toArray()).map(r => r.id)).toEqual([kept.id])
    expect(await iphone.db.routineDays.count()).toBe(2)
    expect(await iphone.db.routineItems.count()).toBe(5)
  })
})

test('descartar una sesión sin haber visto sus series no las deja sin sesión, aunque su dueño ya no las tenga', async () => {
  const routine = await computer.routines.importDraft(sampleDraft(), 'Rutina')
  await settle()
  const before = await exportBackup(computer.db)
  later()
  const tree = (await computer.routines.getTree(routine.id))!
  const session = await computer.sessions.start(routine.id, tree.days[0].id)
  await settle()
  later()
  await tick(computer, session.id, tree.days[0].items[0].id, 1)
  await computer.sessions.finish(session.id, {})
  expect(await sync(computer)).toBe('ok')
  await disconnect(computer)
  await importBackup(before, computer.db) // the computer is left without the session or the set

  later()
  await iphone.sessions.discard(session.id) // for the iPhone it has no sets
  expect(await sync(iphone)).toBe('ok')
  await connect(computer)
  await settle()
  await expectSame()
  expect(await iphone.db.sessions.get(session.id)).toBeDefined()
  expect(await iphone.db.setLogs.count()).toBe(1)
})

test('una subida partida y cortada nunca deja en la nube una rutina sin días ni series sin sesión', async () => {
  const { routine, session, tree } = await startWorkout(iphone, 'Partida')
  await tick(iphone, session.id, tree.days[0].items[0].id, 1)
  expect(await sync(iphone)).toBe('ok')
  // the database is emptied and the routine changes before finding out: it is recorded before its days
  server.wipe()
  later()
  await iphone.routines.setDuration(routine.id, 8)
  later()
  const handle = server.handle
  const seen: number[] = []
  server.handle = request => {
    const response = handle(request)
    const days = server.live('routineDays') as unknown as Array<{ routineId: string }>
    expect(server.live('routines').filter(r => !days.some(d => d.routineId === r.id))).toEqual([])
    const sessionIds = new Set(server.live('sessions').map(s => s.id))
    expect((server.live('setLogs') as unknown as Array<{ sessionId: string }>).filter(l => !sessionIds.has(l.sessionId))).toEqual([])
    seen.push(server.live('routines').length)
    return response
  }
  later()
  expect(await syncNow(iphone.db, iphone.api, { batchSize: 1 })).toBe('ok')
  expect(seen.length).toBeGreaterThan(3)
  expect(server.live('routines')).toHaveLength(1)
})

test('desconectar con un pedido en camino corta la corrida: no sale nada más, ni medio envío a una base vaciada', async () => {
  const routine = await iphone.routines.importDraft(sampleDraft(), 'Rutina')
  expect(await sync(iphone)).toBe('ok')
  server.wipe()
  later()
  await iphone.routines.setDuration(routine.id, 8) // the only thing pending: the routine, without its days
  iphone.api.requests = []
  iphone.api.afterServer = () => disconnect(iphone)
  await sync(iphone)
  expect(iphone.api.requests).toHaveLength(1)
  expect(server.live('routines')).toEqual([])
})

test('recuperar los días de una rutina en uso no le gana a un cambio real posterior al borrado', async () => {
  const routine = await computer.routines.importDraft(sampleDraft(), 'Rutina')
  await settle()
  const before = await exportBackup(computer.db)
  const item = (await iphone.routines.getTree(routine.id))!.days[0].items[0]
  later()
  await iphone.routines.updateItem({ ...item, name: 'Viejo' }) // not uploaded: the deletion, which is later, overwrites it
  later()
  await computer.routines.remove(routine.id)
  expect(await sync(computer)).toBe('ok')
  later()
  await importBackup(before, computer.db) // real change after the deletion, still not uploaded
  later()
  await iphone.routines.importDraft(sampleDraft(), 'Otra')
  await iphone.routines.activate((await iphone.routines.list()).find(r => r.name === 'Otra')!.id)
  expect(await sync(iphone)).toBe('ok')
  await settle()
  await expectSame()
  expect((await iphone.db.routineItems.get(item.id))!.name).toBe(item.name)
})

describe('el turno entre pestañas', () => {
  /** A `navigator.locks` that hands over the turn when the test wants (like another tab releasing it). */
  let grant: () => void
  beforeEach(() => {
    const request = (_name: string, options: { signal?: AbortSignal }, run: () => Promise<unknown>) =>
      new Promise((resolve, reject) => {
        let granted = false
        grant = () => {
          granted = true
          run().then(resolve, reject)
        }
        options.signal?.addEventListener('abort', () => !granted && reject(new DOMException('cortado', 'AbortError')))
      })
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } })
    vi.useRealTimers() // there were already fake clocks for the date only: they have to be removed to change which ones they are
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  })
  afterEach(() => void Reflect.deleteProperty(navigator, 'locks'))

  test('se espera 45 s y se devuelve "offline", sin quedar en "Sincronizando…"', async () => {
    const outcome = syncNow(iphone.db, iphone.api)
    await vi.advanceTimersByTimeAsync(44_000)
    expect(isSyncing(iphone.db)).toBe(true)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(await outcome).toBe('offline')
    expect(isSyncing(iphone.db)).toBe(false)
  })

  test('el límite es solo para esperar el turno: la corrida ya empezada no se corta', async () => {
    let release!: () => void
    iphone.api.beforeServer = () => new Promise<void>(resolve => { release = resolve })
    const outcome = syncNow(iphone.db, iphone.api)
    grant()
    vi.useRealTimers()
    await vi.waitFor(() => expect(release).toBeDefined())
    release()
    expect(await outcome).toBe('ok')
  })

  test('pasados los 45 s con la corrida empezada tampoco', async () => {
    let release!: () => void
    iphone.api.beforeServer = () => new Promise<void>(resolve => { release = resolve })
    const outcome = syncNow(iphone.db, iphone.api)
    grant()
    for (let i = 0; i < 200 && !release; i++) await new Promise(resolve => setImmediate(resolve))
    await vi.advanceTimersByTimeAsync(60_000)
    release()
    expect(await outcome).toBe('ok')
  })
})

describe('destildar en uno y tildar en otro con la misma fecha: el alta le gana al borrado', () => {
  test.each([['primero llega el borrado', true], ['primero llega el alta', false]])('%s', async (_order, deleteFirst) => {
    const { session, tree } = await startWorkout(iphone, 'Rutina')
    const item = tree.days[0].items[0].id
    const set = await tick(iphone, session.id, item, 1)
    await settle()
    later()
    await iphone.sessions.removeSet(set.id)
    const gone = (await iphone.db.outbox.get(`setLogs:${set.id}`))!.updatedAt
    await tick(computer, session.id, item, 1, { reps: 9 })
    await computer.db.setLogs.update(set.id, { updatedAt: gone })
    await computer.db.outbox.update(`setLogs:${set.id}`, { updatedAt: gone })
    for (const device of deleteFirst ? [iphone, computer] : [computer, iphone]) expect(await sync(device)).toBe('ok')
    await settle()
    await expectSame()
    expect((await sets(iphone)).map(l => l.reps)).toEqual([9])
  })

  test('tampoco se lo lleva el borrado si el alta se anotó con un pedido en camino', async () => {
    const { session, tree } = await startWorkout(iphone, 'Rutina')
    const item = tree.days[0].items[0].id
    const set = await tick(iphone, session.id, item, 1)
    await settle()
    later()
    await iphone.sessions.removeSet(set.id)
    const gone = (await iphone.db.outbox.get(`setLogs:${set.id}`))!.updatedAt
    expect(await sync(iphone)).toBe('ok')
    let once = true
    computer.api.afterServer = async () => {
      if (!once) return
      once = false
      await tick(computer, session.id, item, 1, { reps: 9 })
      await computer.db.setLogs.update(set.id, { updatedAt: gone })
      await computer.db.outbox.update(`setLogs:${set.id}`, { updatedAt: gone })
    }
    expect(await sync(computer)).toBe('ok')
    await settle()
    await expectSame()
    expect((await sets(iphone)).map(l => l.reps)).toEqual([9])
  })
})

describe('sin conectar', () => {
  test('sin conectar no se hace ningún pedido', async () => {
    const lone = createDevice('suelto', server)
    await clearDevice(lone)
    await startWorkout(lone)
    expect(await syncNow(lone.db, lone.api)).toBe('not_connected')
    expect(lone.api.requests).toEqual([])
    expect(await lone.meta.get('syncProblem')).toBeUndefined()
  })
})

describe('avisos', () => {
  test('viajan de un dispositivo al otro; marcar en los dos deja un solo registro', async () => {
    const reminder = await iphone.reminders.create({ name: 'Creatina', timeOfDay: '09:00', days: [1] })
    await syncNow(iphone.db, iphone.api)
    await syncNow(computer.db, computer.api)
    await iphone.reminders.markTaken(reminder.id, '2026-12-28')
    await computer.reminders.markTaken(reminder.id, '2026-12-28')
    await syncNow(iphone.db, iphone.api)
    await syncNow(computer.db, computer.api)
    await syncNow(iphone.db, iphone.api)
    expect(await computer.db.reminderLogs.count()).toBe(1)
    expect(await snapshot(iphone)).toEqual(await snapshot(computer))
    await computer.reminders.undoTaken(reminder.id, '2026-12-28')
    await syncNow(computer.db, computer.api)
    await syncNow(iphone.db, iphone.api)
    expect(await iphone.db.reminderLogs.count()).toBe(0)
  })

  test('el borrado remoto de un aviso no toca las rutinas ni lo tomado', async () => {
    await startWorkout(iphone)
    const reminder = await iphone.reminders.create({ name: 'Creatina', timeOfDay: '09:00', days: [1] })
    await iphone.reminders.markTaken(reminder.id, '2026-12-28')
    await syncNow(iphone.db, iphone.api)
    await syncNow(computer.db, computer.api)
    const before = await snapshot(iphone)
    await computer.reminders.remove(reminder.id)
    await syncNow(computer.db, computer.api)
    expect(await syncNow(iphone.db, iphone.api)).toBe('ok')
    expect(await snapshot(iphone)).toEqual({ ...before, reminders: [] })
    expect(await iphone.db.outbox.count()).toBe(0)
  })
})

describe('el servidor conocido es de cada versión', () => {
  const rice = {
    foodId: 'arroz', name: 'Arroz', grams: 100, kcalPer100: 130, measure: 'g' as const,
    day: '2026-12-26', meal: 'lunch' as const,
  }
  const OLD_TABLES = ['routines', 'routineDays', 'routineItems', 'sessions', 'setLogs'] as const
  const newestRev = () => Math.max(0, ...[...server.rows.values()].map(s => s.rev))
  const foodNames = (rows: object[]) => (rows as Array<{ name: string }>).map(r => r.name).sort()

  /**
   * What an old page (without food) does on the same database: it uses the shared mark and its own cursor, and if the
   * server asks it to start from scratch it uploads only its tables again.
   */
  async function oldPageSyncs(device: Device) {
    const api = server.api()
    const serverId = await device.meta.get('serverId')
    let response = await api.sync({ schema: 1, cursor: Number(await device.meta.get('syncCursor')) || 0, changes: [], serverId })
    if (response.reset) {
      const changes: Change[] = []
      for (const table of OLD_TABLES) for (const row of await device.db.table(table).toArray()) changes.push({ table, op: 'put', row })
      response = await api.sync({ schema: 1, cursor: 0, changes, serverId: response.serverId })
    }
    await device.meta.set('syncCursor', String(response.cursor))
    await device.meta.set('serverId', response.serverId)
  }

  /** The copy is taken before the iPhone logs food; the old page had already synced. */
  async function beforeRestoring() {
    const { routine } = await startWorkout(iphone)
    for (let week = 1; week <= 8; week++) {
      later()
      await iphone.routines.setDuration(routine.id, week)
      await sync(iphone)
    }
    await sync(computer)
    const point = server.checkpoint()
    later()
    await iphone.food.addEntry(rice)
    expect(await sync(iphone)).toBe('ok')
    await iphone.meta.set('serverId', server.id)
    await iphone.meta.set('syncCursor', String(newestRev()))
    return point
  }

  /** The computer logs a lot: the restored database's `rev` passes the iPhone's cursor and no longer gives it away. */
  async function computerMovesOn() {
    for (let i = 0; i < 30; i++) {
      later()
      await computer.food.addEntry({ ...rice, name: `Compu ${i}` })
    }
    expect(await sync(computer)).toBe('ok')
    expect(await sync(computer)).toBe('ok')
  }

  async function expectNothingLost() {
    expect(await sync(iphone)).toBe('ok')
    await settle()
    await expectSame()
    expect(foodNames(server.live('foodEntries'))).toContain('Arroz')
    expect(server.live('foodEntries')).toHaveLength(31)
    expect(await iphone.meta.get(SERVER_KEY)).toBe(server.id)
  }

  test.each(['restaurada', 'vaciada'])('base %s y una página vieja sincroniza primero: no se saltea ni se pierde nada', async how => {
    const point = await beforeRestoring()
    if (how === 'vaciada') server.wipe()
    else server.rollback(point)
    later()
    await oldPageSyncs(iphone)
    await computerMovesOn()
    await expectNothingLost()
  })

  test('primera apertura tras actualizar, con la marca compartida ya cambiada por la página vieja', async () => {
    await beforeRestoring()
    server.wipe()
    later()
    await oldPageSyncs(iphone)
    await computerMovesOn()
    await iphone.db.meta.delete(SERVER_KEY) // how a phone with the previous version is left
    await expectNothingLost()
  })

  test('sin marca propia vuelve a subir y bajar todo una sola vez', async () => {
    await startWorkout(iphone)
    await settle()
    await iphone.db.meta.delete(SERVER_KEY)
    await iphone.meta.set('serverId', server.id)

    iphone.api.requests.length = 0
    expect(await sync(iphone)).toBe('ok')
    const [probe, first] = iphone.api.requests
    expect(probe.changes).toEqual([])
    expect(probe.cursor).toBeGreaterThan(0)
    expect(first.cursor).toBe(0)
    expect(first.changes.length).toBeGreaterThan(0)
    expect(await iphone.db.outbox.count()).toBe(0)

    later()
    iphone.api.requests.length = 0
    expect(await sync(iphone)).toBe('ok')
    expect(iphone.api.requests[0].cursor).toBeGreaterThan(0)
    expect(iphone.api.requests[0].changes).toEqual([])
  })
})

describe('sesión abierta que queda sin su rutina (FUN-21)', () => {
  test('si la base vuelve atrás y deshace un descarte, vuelve abierta sin rutina y se puede cerrar', async () => {
    const { routine, session } = await startWorkout(iphone)
    expect(await sync(iphone)).toBe('ok')
    const point = server.checkpoint()
    later()
    await iphone.sessions.discard(session.id)
    expect(await sync(iphone)).toBe('ok')
    later()
    await iphone.routines.remove(routine.id)
    server.rollback(point)

    expect(await sync(iphone)).toBe('ok')
    expect((await iphone.sessions.getOpen())?.id).toBe(session.id)
    expect(await iphone.db.routines.count()).toBe(0)

    later()
    await iphone.sessions.finish(session.id, {})
    expect(await sync(iphone)).toBe('ok')
    expect(await iphone.sessions.getOpen()).toBeUndefined()
  })

  test('sin vuelta atrás es pasajero: la repone el dispositivo que todavía tiene la rutina', async () => {
    const routine = await iphone.routines.importDraft(sampleDraft(), 'Rutina')
    await settle()
    const tree = (await iphone.routines.getTree(routine.id))!
    later()
    await iphone.sessions.start(routine.id, tree.days[0].id)
    expect(await sync(iphone)).toBe('ok')
    later()
    await computer.routines.remove(routine.id)
    expect(await sync(computer)).toBe('ok')
    expect(await computer.db.routines.count()).toBe(0) // nobody has put it back yet

    await settle()
    await expectSame()
    expect(await computer.db.routines.get(routine.id)).toBeDefined()
  })
})

describe('sumar una tabla sincronizada después (claves con otro sufijo)', () => {
  const rice = {
    foodId: 'arroz', name: 'Arroz', grams: 100, kcalPer100: 130, measure: 'g' as const,
    day: '2026-12-26', meal: 'lunch' as const,
  }

  /** The previous version's tab, faced with the `reset`: it uploads again and saves the mark under its own name. */
  async function previousTabSyncs(device: Device) {
    const api = server.api()
    const serverId = await device.meta.get(SERVER_KEY)
    let response = await api.sync({ schema: 1, cursor: Number(await device.meta.get(CURSOR_KEY)) || 0, changes: [], serverId })
    expect(response.reset).toBe(true)
    const changes: Change[] = []
    for (const table of SYNCED_TABLES) for (const row of await device.db.table(table).toArray()) changes.push({ table, op: 'put', row })
    response = await api.sync({ schema: 1, cursor: 0, changes, serverId: response.serverId })
    await device.meta.set(SERVER_KEY, response.serverId)
    await device.meta.set(CURSOR_KEY, String(response.cursor))
  }

  test.each([
    ['vaciada', 'instalado después', false],
    ['restaurada', 'instalado después', false],
    ['vaciada', 'instalado antes', false],
    ['restaurada', 'instalado antes', false],
    ['vaciada', 'instalado después', true],
    ['restaurada', 'instalado después', true],
  ])('base %s, %s, pestaña anterior primero: %s', async (how, installed, previousTab) => {
    await startWorkout(iphone)
    await settle()
    // whoever comes from today's version also keeps the common mark, with the server of back then
    if (installed === 'instalado antes') await iphone.meta.set('serverId', server.id)
    else await iphone.db.meta.delete('serverId')
    const point = server.checkpoint()
    later()
    await iphone.food.addEntry(rice)
    expect(await sync(iphone)).toBe('ok')
    if (how === 'vaciada') server.wipe()
    else server.rollback(point)
    later()
    if (previousTab) {
      await previousTabSyncs(iphone)
    }
    await updateApp(iphone)

    expect(await sync(iphone)).toBe('ok')
    await settle()
    await expectSame()
    expect(server.live('foodEntries')).toHaveLength(1)
    expect(server.live('sessions')).toHaveLength(1)
  })
})

describe('sin la marca de servidor de esta versión', () => {
  const forget = async (device: Device) => {
    await device.db.meta.delete(SERVER_KEY)
    await device.db.meta.delete(CURSOR_KEY)
  }

  test('ninguna marca ajena se usa: ni la común ni la de otra versión, ni un cursor que dejó otro', async () => {
    await startWorkout(iphone)
    await settle()
    await iphone.db.meta.delete(SERVER_KEY)
    await iphone.db.meta.bulkPut([
      { key: 'serverId', value: server.id }, { key: 'serverId:routines', value: server.id }, { key: CURSOR_KEY, value: '999' },
    ])
    iphone.api.requests.length = 0

    expect(await sync(iphone)).toBe('ok')
    // the other versions' marks only serve to show the old cursor: the run goes from 0 and without an identifier
    const [probe, first] = iphone.api.requests
    expect(probe).toMatchObject({ cursor: 999, changes: [] })
    expect(first.serverId).toBeUndefined()
    expect(first.cursor).toBe(0)
    expect(first.changes.length).toBeGreaterThan(0)
  })

  test('lo que no se había subido (cambio, borrado y alta) llega igual, aun con la primera corrida cortada', async () => {
    const { routine, tree, session } = await startWorkout(iphone)
    const gone = await tick(iphone, session.id, tree.days[0].items[0].id, 1)
    const edited = await tick(iphone, session.id, tree.days[0].items[0].id, 2, { weightKg: 60 })
    await settle()
    later()
    await iphone.sessions.removeSet(gone.id)
    await iphone.sessions.updateSet({ ...edited, weightKg: 80 })
    await iphone.routines.setDuration(routine.id, 7)
    const added = await iphone.maxes.add({ exerciseName: 'Remo', weightKg: 40, source: 'manual' })
    await forget(iphone)

    iphone.api.faults = ['before']
    expect(await sync(iphone)).toBe('offline')
    iphone.api.faults = ['after']
    expect(await sync(iphone)).toBe('offline')
    expect(await sync(iphone)).toBe('ok')
    await settle()
    await expectSame()
    expect(await computer.db.setLogs.get(gone.id)).toBeUndefined()
    expect((await computer.db.setLogs.get(edited.id))?.weightKg).toBe(80)
    expect((await computer.db.routines.get(routine.id))?.durationWeeks).toBe(7)
    expect(await computer.db.exerciseMaxes.get(added.id)).toEqual(added)
  })

  test.each(['sin ningún cursor', 'como al publicar'])('actualizar sin restauración, %s: no revive lo borrado, no cambia datos y después vuelve a bajar solo lo nuevo', async how => {
    const { tree, session } = await startWorkout(iphone)
    const gone = await tick(iphone, session.id, tree.days[0].items[0].id, 1)
    await settle()
    later()
    await computer.sessions.removeSet(gone.id) // the iPhone has not found out yet
    expect(await sync(computer)).toBe('ok')
    const before = await snapshot(computer)
    if (how === 'como al publicar') {
      await iphone.meta.set('serverId', server.id)
      await iphone.db.meta.delete(SERVER_KEY)
    } else await forget(iphone)
    const id = server.id

    expect(await sync(iphone)).toBe('ok')
    await settle()
    await expectSame()
    expect(await snapshot(computer)).toEqual(before)
    expect(server.id).toBe(id)
    later()
    iphone.api.requests.length = 0
    expect(await sync(iphone)).toBe('ok')
    expect(iphone.api.requests).toHaveLength(1)
    expect(iphone.api.requests[0].changes).toEqual([])
    expect(iphone.api.requests[0].cursor).toBeGreaterThan(0)
  })

  test('una corrida que falla no vuelve a anotar lo que ya estaba anotado', async () => {
    await startWorkout(iphone)
    await settle()
    await forget(iphone)
    iphone.api.faults = ['before']
    expect(await sync(iphone)).toBe('offline')
    const queued = await iphone.db.outbox.orderBy('key').toArray()
    expect(queued.length).toBeGreaterThan(0)

    iphone.api.faults = ['before']
    expect(await sync(iphone)).toBe('offline')
    expect(await iphone.db.outbox.orderBy('key').toArray()).toEqual(queued)
  })

  test('lo que el servidor había rechazado sigue apartado', async () => {
    const { session } = await startWorkout(iphone)
    await settle()
    server.rejects = table => (table === 'sessions' ? 'campo inválido' : undefined)
    later()
    await iphone.sessions.setOverrides(session.id, { swaps: { x: 'y' }, joins: [] })
    expect(await sync(iphone)).toBe('ok')
    const blocked = await iphone.db.outbox.get(`sessions:${session.id}`)
    expect(blocked?.blocked).toBeDefined()

    await forget(iphone)
    expect(await sync(iphone)).toBe('ok')
    expect(await iphone.db.outbox.get(`sessions:${session.id}`)).toEqual(blocked)
  })

  test('una instalación nueva no manda nada de más', async () => {
    await clearDevice(iphone)
    iphone.api.requests.length = 0
    await connect(iphone)
    expect(iphone.api.requests[0].changes).toEqual([])
    expect(iphone.api.requests[0].serverId).toBeUndefined()
    expect(await iphone.meta.get(SERVER_KEY)).toBe(server.id)
  })
})

describe('sin marca y con un cursor guardado: la restauración que conserva el identificador se sigue notando', () => {
  const rice = {
    foodId: 'arroz', name: 'Arroz', grams: 100, kcalPer100: 130, measure: 'g' as const,
    day: '2026-12-26', meal: 'lunch' as const,
  }

  /** How a phone is left on deploy: cursor saved, the common mark and none of its own. */
  async function asToday(device: Device) {
    await device.meta.set('serverId', (await device.meta.get(SERVER_KEY))!)
    await device.db.meta.delete(SERVER_KEY)
  }

  async function eat(device: Device, times: number, name = 'Pan') {
    for (let i = 0; i < times; i++) {
      later()
      await device.food.addEntry({ ...rice, name: `${name} ${i}` })
    }
    expect(await sync(device)).toBe('ok')
  }

  /**
   * Copy; the computer (today's version) moves on; the iPhone (already marked) logs rice; restored without the
   * manual step.
   */
  async function restoredKeepingId() {
    await startWorkout(iphone)
    await settle()
    const point = server.checkpoint()
    await eat(computer, 5)
    later()
    await iphone.food.addEntry(rice)
    expect(await sync(iphone)).toBe('ok')
    server.rollback(point)
    await asToday(computer)
  }

  async function expectRiceBack() {
    await eat(computer, 30, 'Compu') // the `rev` passes the iPhone's cursor
    expect(await sync(iphone)).toBe('ok')
    await settle()
    await expectSame()
    expect((server.live('foodEntries') as unknown as Array<{ name: string }>).map(r => r.name)).toContain('Arroz')
  }

  test('el que se actualiza muestra su cursor y todos se enteran', async () => {
    await restoredKeepingId()
    const before = server.id
    expect(await sync(computer)).toBe('ok')
    await expectRiceBack()
    expect(server.id).not.toBe(before)
  })

  test('con la marca de la versión anterior, sin la común, también se nota', async () => {
    await startWorkout(iphone)
    await settle()
    expect(await computer.meta.get('serverId')).toBeUndefined() // installed after the per-version marks
    const point = server.checkpoint()
    await eat(computer, 5)
    later()
    await iphone.food.addEntry(rice)
    expect(await sync(iphone)).toBe('ok')
    server.rollback(point)
    await updateApp(computer) // the version that adds a table
    const before = server.id
    expect(await sync(computer)).toBe('ok')
    await expectRiceBack()
    expect(server.id).not.toBe(before)
  })

  test('con respuestas perdidas el identificador cambia una sola vez y nadie se reinicia sin fin', async () => {
    await restoredKeepingId()
    const before = server.id
    computer.api.faults = ['after']
    expect(await sync(computer)).toBe('offline')
    const changed = server.id
    expect(changed).not.toBe(before)
    for (let i = 0; i < 2; i++) {
      computer.api.faults = ['after']
      expect(await sync(computer)).toBe('offline')
    }
    computer.api.faults = [undefined, 'before'] // the query gets through and the first send is cut
    expect(await sync(computer)).toBe('offline')
    expect(await sync(computer)).toBe('ok')
    await expectRiceBack()
    expect(server.id).toBe(changed)
    for (const device of [iphone, computer]) {
      device.api.requests.length = 0
      expect(await sync(device)).toBe('ok')
      expect(device.api.requests).toHaveLength(1)
    }
  })

  test('de la consulta no se aplica nada ni se mueve ningún cursor, tampoco el de una pestaña vieja', async () => {
    await startWorkout(iphone)
    await settle()
    await iphone.meta.set('syncCursor:routines', '1')
    await eat(computer, 3)
    await asToday(iphone)
    const meta = await iphone.db.meta.toArray()
    const rows = await snapshot(iphone)
    const before = server.id
    iphone.api.requests.length = 0

    iphone.api.faults = [undefined, undefined, 'before'] // both queries get through and the send is cut
    expect(await sync(iphone)).toBe('offline')
    expect(iphone.api.requests.slice(0, 2).map(r => r.changes)).toEqual([[], []])
    expect(iphone.api.requests[2].cursor).toBe(0)
    expect(await snapshot(iphone)).toEqual(rows)
    expect((await iphone.db.meta.toArray()).filter(m => m.key !== 'syncProblem')).toEqual(meta)
    expect(server.id).toBe(before)
  })

  test('un cursor viejo de una base ya reemplazada cuesta a lo sumo un reinicio de más', async () => {
    await startWorkout(iphone)
    await settle()
    await iphone.meta.set('syncCursor:routines', '999') // an old version left it and its mark is the common one
    await asToday(iphone)
    const before = server.id
    expect(await sync(iphone)).toBe('ok')
    const changed = server.id
    expect(changed).not.toBe(before)
    await settle()

    await iphone.db.meta.delete(SERVER_KEY) // the next time its own mark is missing
    expect(await sync(iphone)).toBe('ok')
    await settle()
    await expectSame()
    expect(server.id).toBe(changed)
  })
})

describe('horas y stock entre dos dispositivos', () => {
  test('las tablas nuevas y los campos de la toma viajan iguales, altas y bajas', async () => {
    const stamp = await nextStamp(iphone.db)
    const rows = {
      reminderPlans: { id: 'a1', createdAt: stamp, updatedAt: stamp, mainSlot: '', mainTime: '09:00', moreTimes: [{ slot: 'b', time: '21:00' }] },
      stockEvents: { id: 'a1:e1', createdAt: stamp, updatedAt: stamp, reminderId: 'a1', kind: 'count' as const, amount: 300, unit: 'g', day: '2026-12-26', happenedAt: stamp },
      reminderLogs: { id: 'a1:2026-12-26:b', createdAt: stamp, updatedAt: stamp, reminderId: 'a1', name: 'Zinc', day: '2026-12-26', takenAt: stamp, amount: 2.25, dayTimes: 2 },
    }
    for (const [table, row] of Object.entries(rows) as Array<[SyncedTable, typeof rows[keyof typeof rows]]>) {
      await iphone.db.table(table).add(row)
      await trackPut(iphone.db, table, [row])
    }
    expect(await syncNow(iphone.db, iphone.api)).toBe('ok')
    expect(await syncNow(computer.db, computer.api)).toBe('ok')
    expect(await snapshot(computer)).toEqual(await snapshot(iphone))
    expect(await computer.db.stockEvents.count()).toBe(1)

    later()
    await computer.db.stockEvents.delete('a1:e1')
    await trackDelete(computer.db, 'stockEvents', [{ id: 'a1:e1', updatedAt: await nextStamp(computer.db) }])
    expect(await syncNow(computer.db, computer.api)).toBe('ok')
    expect(await syncNow(iphone.db, iphone.api)).toBe('ok')
    expect(await iphone.db.stockEvents.count()).toBe(0)
  })
})

describe('la cuenta entre dos dispositivos sin señal', () => {
  const draft = { name: 'Creatina', timeOfDay: '09:00', days: [1, 2, 3, 4, 5, 6, 7], stock: { unit: 'g', dose: 5, warnDays: 3, count: 300 } }
  const DAY = '2026-12-26'

  async function shared() {
    const { id } = await iphone.reminders.create(draft)
    await syncNow(iphone.db, iphone.api)
    await syncNow(computer.db, computer.api)
    later()
    return id
  }
  const meet = async () => {
    later()
    for (const d of [iphone, computer, iphone]) expect(await syncNow(d.db, d.api)).toBe('ok')
  }
  const left = async (d: Device, id: string) => (await d.reminders.view(id))!.stock!.remaining
  const both = async (id: string) => [await left(iphone, id), await left(computer, id)]

  test('la misma toma en los dos se descuenta una vez, y deshacerla la devuelve', async () => {
    const id = await shared()
    await iphone.reminders.markTaken(id, DAY)
    later()
    await computer.reminders.markTaken(id, DAY)
    await meet()
    expect(await both(id)).toEqual([295, 295])
    await computer.reminders.undoTaken(id, DAY)
    await meet()
    expect(await both(id)).toEqual([300, 300])
  })

  test('una compra en uno y una toma en el otro se suman', async () => {
    const id = await shared()
    await iphone.reminders.addStock(id, 100)
    await computer.reminders.markTaken(id, DAY)
    await meet()
    expect(await both(id)).toEqual([395, 395])
  })

  test('una toma anterior a un conteo hecho en el otro no se resta', async () => {
    const id = await shared()
    await iphone.reminders.markTaken(id, DAY)
    later(60 * MIN)
    await computer.reminders.countStock(id, 100)
    await meet()
    expect(await both(id)).toEqual([100, 100])
  })

  test('una app vieja edita solo la hora: la cambia con el mismo identificador y lo marcado sigue marcado', async () => {
    const { id } = await iphone.reminders.create({ ...draft, times: [{ time: '09:00' }, { time: '21:00' }] })
    await iphone.reminders.markTaken(id, DAY)
    await meet()
    // like the previous version: writes the reminder's row and does not know the plan
    later()
    const row = { ...(await computer.db.reminders.get(id))!, timeOfDay: '10:00', updatedAt: await nextStamp(computer.db) }
    await computer.db.reminders.put(row)
    await trackPut(computer.db, 'reminders', [row])
    await meet()
    expect((await iphone.reminders.view(id))!.times.map(t => [t.slot === '', t.time])).toEqual([[true, '10:00'], [false, '21:00']])
    expect(await iphone.db.reminderLogs.get(`${id}:${DAY}`)).toBeDefined()
  })
})

describe('las tablas de suplementos al actualizar la app', () => {
  const draft = { name: 'Creatina', timeOfDay: '09:00', days: [1, 2, 3, 4, 5, 6, 7] }
  const stock = { unit: 'g', dose: 5, warnDays: 3, count: 300 }
  const DAY = '2026-12-26'
  /** Those that a tab on version 6 does not know. */
  const NEW_TABLES: SyncedTable[] = ['reminderPlans', 'stockEvents', 'waterLogs', 'waterGoals', 'dietDays', 'dietNotes', 'foodMarks', 'runs', 'injuries', 'bodyWeights', 'bodyweightExercises', 'labReports']

  test.each(['restaurada', 'vaciada'])('base %s justo al actualizar: lo de antes y lo de las tablas nuevas llega entero', async how => {
    const { id } = await iphone.reminders.create(draft)
    await settle()
    const point = server.checkpoint()
    later()
    await iphone.reminders.markTaken(id, DAY)
    expect(await sync(iphone)).toBe('ok')
    if (how === 'vaciada') server.wipe()
    else server.rollback(point)
    // the computer advances the `rev` beyond the iPhone's cursor: it no longer gives it away
    for (let i = 0; i < 10; i++) {
      later()
      await computer.food.addEntry({ foodId: 'arroz', name: `Arroz ${i}`, grams: 100, kcalPer100: 130, measure: 'g', day: DAY, meal: 'lunch' })
    }
    expect(await sync(computer)).toBe('ok')
    expect(await sync(computer)).toBe('ok')

    later()
    await updateApp(iphone)
    await iphone.reminders.update(id, { ...draft, times: [{ time: '09:00' }, { time: '21:00' }], stock })
    const night = (await iphone.reminders.view(id))!.times[1]
    later()
    await iphone.reminders.markTaken(id, DAY, night.slot)

    await settle()
    await expectSame()
    expect(server.live('reminderLogs')).toHaveLength(2)
    expect(server.live('reminderPlans')).toHaveLength(1)
    expect(server.live('stockEvents')).toHaveLength(1)
    // the dose from before the count is not subtracted; the one after is
    expect((await computer.reminders.view(id))!.stock!.remaining).toBe(295)
  })

  /** The previous tab on the same database: it declares up to version 6 and does not know the new tables. */
  function oldPage(device: Device) {
    const db = new Dexie(device.db.name)
    db.version(1).stores({
      routines: 'id, isActive', routineDays: 'id, routineId', routineItems: 'id, dayId', sessions: 'id, finishedAt, dayId',
      setLogs: 'id, sessionId, [exerciseKey+doneAt]', meta: 'key',
    })
    db.version(2).stores({ outbox: 'key', snapshots: 'id' })
    db.version(3).stores({ exerciseMaxes: 'id, exerciseKey' })
    db.version(4).stores({ reminders: 'id', reminderLogs: 'id, day' })
    db.version(5).stores({ foodEntries: 'id, day', customFoods: 'id', calorieGoals: 'id' })
    db.version(6).stores({ exerciseAliases: 'id' })
    const api = server.api()
    return {
      api,
      async sync() {
        const all = SYNCED_TABLES as unknown as SyncedTable[]
        const full = [...all]
        all.splice(0, all.length, ...full.filter(t => !NEW_TABLES.includes(t)))
        try {
          later(1000)
          return await syncNow(db as unknown as Device['db'], api)
        } finally {
          all.splice(0, all.length, ...full)
        }
      },
      close: () => db.close(),
    }
  }

  test('página vieja con cambios de tablas nuevas pendientes: falla sin perder nada y sube cuando la nueva sincroniza', async () => {
    const { id } = await iphone.reminders.create(draft)
    await settle()
    const old = oldPage(iphone)
    expect(await old.sync()).toBe('ok') // with nothing new pending it keeps working

    later()
    await iphone.reminders.update(id, { ...draft, stock })
    const pending = await iphone.db.outbox.toArray()
    expect(pending.map(o => o.table).sort()).toEqual(['reminderPlans', 'reminders', 'stockEvents'])
    const before = await snapshot(iphone)
    old.api.requests.length = 0
    expect(await old.sync()).toBe('server_error')
    expect(old.api.requests.flatMap(r => r.changes)).toEqual([])
    expect(await iphone.db.outbox.toArray()).toEqual(pending)
    expect(await snapshot(iphone)).toEqual(before)
    old.close()

    await settle()
    await expectSame()
    expect(await iphone.db.outbox.count()).toBe(0)
    expect(server.live('stockEvents')).toHaveLength(1)
  })
})

describe('agua', () => {
  const day = '2026-12-26'
  const put = (device: Device, id: string, ml: number) =>
    device.db.transaction('rw', device.db.waterLogs, device.db.outbox, device.db.meta, async () => {
      const row = { id, day, ml, createdAt: new Date().toISOString(), updatedAt: await nextStamp(device.db) }
      await device.db.waterLogs.add(row)
      await trackPut(device.db, 'waterLogs', [row])
    })
  const undo = (device: Device, id: string) =>
    device.db.transaction('rw', device.db.waterLogs, device.db.outbox, device.db.meta, async () => {
      await device.db.waterLogs.delete(id)
      await trackDelete(device.db, 'waterLogs', [{ id, updatedAt: await nextStamp(device.db) }])
    })
  const ids = async (device: Device) => (await device.db.waterLogs.toArray()).map(l => l.id).sort()

  test('un vaso en cada dispositivo sin señal: quedan los dos', async () => {
    await settle()
    await put(iphone, 'del-iphone', 250)
    await put(computer, 'de-la-compu', 250)
    await settle()
    expect(await ids(iphone)).toEqual(['de-la-compu', 'del-iphone'])
    await expectSame()
  })

  test('deshacer en uno y sumar en el otro', async () => {
    await put(iphone, 'primero', 250)
    await settle()
    later()
    await undo(computer, 'primero')
    await put(iphone, 'segundo', 500)
    await settle()
    expect(await ids(iphone)).toEqual(['segundo'])
    await expectSame()
  })
})

describe('carreras entre dos dispositivos', () => {
  const RUN = { day: '2026-12-26', name: 'Ronda lunar', intervals: [{ distanceMeters: 400, durationSeconds: 105 }, {}], restSeconds: 90 }
  async function save(device: Device, id: string, fields: object = {}) {
    await device.db.transaction('rw', device.db.runs, device.db.outbox, device.db.meta, async () => {
      const stamp = await nextStamp(device.db)
      const row = { id, createdAt: stamp, ...RUN, ...fields, updatedAt: stamp }
      await device.db.runs.put(row)
      await trackPut(device.db, 'runs', [row])
    })
  }

  test('anotadas sin señal quedan las dos, con las pasadas completas; editar y borrar llegan al otro', async () => {
    await save(iphone, 'a')
    later()
    await save(computer, 'b', { intervals: undefined, restSeconds: undefined, distanceMeters: 5000 })
    await settle()
    await expectSame()
    expect((await computer.db.runs.get('a'))?.intervals).toEqual(RUN.intervals)
    expect(await iphone.db.runs.count()).toBe(2)

    later()
    await save(computer, 'a', { name: 'Ronda solar' })
    await computer.db.transaction('rw', computer.db.runs, computer.db.outbox, computer.db.meta, async () => {
      await computer.db.runs.delete('b')
      await trackDelete(computer.db, 'runs', [{ id: 'b', updatedAt: await nextStamp(computer.db) }])
    })
    await settle()
    await expectSame()
    expect((await iphone.db.runs.toArray()).map((r) => [r.id, r.name])).toEqual([['a', 'Ronda solar']])
  })
})
