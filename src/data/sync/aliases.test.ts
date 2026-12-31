/** Renaming an exercise with two devices, offline and in any order of arrival. */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { exerciseNames } from '../../domain/aliases'
import type { RoutineItem } from '../../domain/types'
import { createHistoryRepo } from '../dexie/history'
import { syncNow } from './engine'
import { createFakeServer, type FakeServer } from './fakeServer'
import { clearDevice, connect, createDevice, snapshot, startWorkout, tick, type Device } from './testDevices'

let server: FakeServer
let iphone: Device
let computer: Device
let now = Date.parse('2026-12-26T12:00:00.000Z')
const later = (ms = 60_000) => vi.setSystemTime(new Date((now += ms)))

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  later()
  server = createFakeServer()
  iphone = createDevice('nombres-iphone', server)
  computer = createDevice('nombres-compu', server)
  await clearDevice(iphone)
  await clearDevice(computer)
})
afterEach(() => vi.useRealTimers())

const sync = async (device: Device, batchSize?: number) => {
  later(1000)
  expect(await syncNow(device.db, device.api, batchSize === undefined ? {} : { batchSize })).toBe('ok')
}
const settle = async () => {
  for (const device of [iphone, computer, iphone, computer]) await sync(device)
  expect(await snapshot(computer)).toEqual(await snapshot(iphone))
}

/** Both connected with the same routine and an open session. */
async function both() {
  const workout = await startWorkout(iphone)
  await connect(iphone)
  await connect(computer)
  await sync(computer)
  return workout
}

async function rename(device: Device, id: string, to: string): Promise<void> {
  later()
  const stored = (await device.db.routineItems.get(id))!
  const edit = { name: { openedWith: stored.name }, keepAlternatives: true }
  const item: RoutineItem = { ...stored, name: to }
  const result = await device.routines.updateItem(item, edit)
  if (result.status === 'question') {
    await device.routines.updateItem(item, { ...edit, name: { openedWith: stored.name, answer: { kind: result.question.kind, same: true, current: result.question.current } } })
  }
}
const names = async (device: Device) => exerciseNames(await device.aliases.list())
const reps = async (device: Device, name: string) => (await createHistoryRepo(device.db).logsForExercise(name)).map((l) => l.reps)

describe('two devices', () => {
  test('what was logged offline under the old name shows up under the new one', async () => {
    const { tree, session } = await both()
    const item = tree.days[0].items[0]
    await rename(iphone, item.id, 'Sentadilla')
    await sync(iphone)
    later()
    await tick(computer, session.id, item.id, 1, { exerciseName: item.name, reps: 7 })
    await settle()
    expect(await reps(iphone, 'Sentadilla')).toEqual([7])
    expect(await reps(computer, 'Sentadilla')).toEqual([7])
  })

  test.each(['las series', 'la equivalencia'])('gives the same result whichever arrives first: %s', async (first) => {
    const { tree, session } = await both()
    const item = tree.days[0].items[0]
    await rename(iphone, item.id, 'Sentadilla')
    later()
    await tick(computer, session.id, item.id, 1, { exerciseName: item.name, reps: 7 })
    for (const device of first === 'las series' ? [computer, iphone] : [iphone, computer]) await sync(device)
    await settle()
    expect(await reps(computer, 'Sentadilla')).toEqual([7])
  })

  test('sending one at a time, the alias uploads before the exercises', async () => {
    const { tree } = await both()
    await rename(iphone, tree.days[0].items[0].id, 'Sentadilla')
    const sent: string[] = []
    const handle = server.handle
    server.handle = (request) => {
      sent.push(...request.changes.map((c) => c.table))
      return handle(request)
    }
    await sync(iphone, 1)
    expect(sent.indexOf('exerciseAliases')).toBeGreaterThanOrEqual(0)
    expect(sent.indexOf('exerciseAliases')).toBeLessThan(sent.indexOf('routineItems'))
  })

  test('one goes back to the previous name while the other, offline, changes it to a third: the history is not broken', async () => {
    const { tree, session } = await both()
    const item = tree.days[0].items[0]
    later()
    await tick(iphone, session.id, item.id, 1, { exerciseName: item.name, reps: 7 })
    await rename(iphone, item.id, 'Sentadilla')
    await settle()
    await rename(iphone, item.id, item.name)
    await rename(computer, item.id, 'Hack')
    await settle()
    for (const device of [iphone, computer]) {
      expect((await names(device)).show(item.name)).toBe('Hack')
      expect(await reps(device, 'Hack')).toEqual([7])
    }
  })

  test('X to Y versus X to Z: the newest change wins', async () => {
    const { tree } = await both()
    const item = tree.days[0].items[0]
    await rename(iphone, item.id, 'Uno')
    await rename(computer, item.id, 'Dos')
    await settle()
    for (const device of [iphone, computer]) expect((await names(device)).show(item.name)).toBe('Dos')
  })

  test('X to Y versus Y to X: the loop is broken the same way on both and separating does not merge them again', async () => {
    const { tree } = await both()
    const [first, second] = tree.days[0].items
    await rename(iphone, first.id, second.name)
    await rename(computer, second.id, first.name)
    await settle()
    expect((await names(iphone)).show(second.name)).toBe((await names(computer)).show(second.name))
    const [former] = (await names(iphone)).formerNames(first.name)
    later()
    await iphone.aliases.separate(former.id)
    await settle()
    for (const device of [iphone, computer]) {
      const found = await names(device)
      expect(found.keyOf(first.name)).not.toBe(found.keyOf(second.name))
    }
  })

  test('separating on one while the other logs', async () => {
    const { tree, session } = await both()
    const item = tree.days[0].items[0]
    await rename(iphone, item.id, 'Sentadilla')
    await settle()
    later()
    await iphone.aliases.separate((await names(iphone)).formerNames('Sentadilla')[0].id)
    later()
    await tick(computer, session.id, item.id, 1, { exerciseName: 'Sentadilla', reps: 7 })
    await settle()
    expect(await reps(iphone, 'Sentadilla')).toEqual([7])
    expect(await reps(iphone, item.name)).toEqual([])
  })

  test('separating and merging again revives the deleted alias', async () => {
    const { tree } = await both()
    const item = tree.days[0].items[0]
    await rename(iphone, item.id, 'Sentadilla')
    await settle()
    later()
    await iphone.aliases.separate((await names(iphone)).formerNames('Sentadilla')[0].id)
    await settle()
    later()
    // the exercise goes back to its name on that one only (they are no longer the same) and is renamed again
    await computer.routines.updateItem({ ...(await computer.db.routineItems.get(item.id))!, name: item.name })
    await rename(computer, item.id, 'Sentadilla')
    await settle()
    expect((await names(iphone)).show(item.name)).toBe('Sentadilla')
  })
})
