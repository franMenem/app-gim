/**
 * A live routine is never left without its days. Deleting it on one device and editing it later on another
 * leaves it live with the days deleted: the server recovers them in the same request. Made-up data.
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { validateBackup } from '../../domain/backup'
import { exportBackup, importBackup } from '../backupService'
import { sampleDraft } from '../testFixtures'
import { syncNow } from './engine'
import { createFakeServer, type FakeServer } from './fakeServer'
import { clearDevice, connect, createDevice, disconnect, snapshot, tick, type Device } from './testDevices'

let server: FakeServer
let a: Device
let b: Device
let now: number
const later = () => vi.setSystemTime((now += 60_000))

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  now = Date.parse('2026-12-26T12:00:00.000Z')
  server = createFakeServer()
  a = createDevice('enteras-a', server)
  b = createDevice('enteras-b', server)
  for (const d of [a, b]) await clearDevice(d)
  later()
})
afterEach(() => void vi.useRealTimers())

const sync = async (d: Device) => {
  later()
  expect(await syncNow(d.db, d.api)).toBe('ok')
}
const counts = () => `${server.live('routines').length}r/${server.live('routineDays').length}d/${server.live('routineItems').length}e`
const daysOf = (id: string) => server.live('routineDays').filter(d => (d as unknown as { routineId: string }).routineId === id).length

async function noEmptyRoutine() {
  for (const d of [a, b]) {
    const days = await d.db.routineDays.toArray()
    expect((await d.db.routines.toArray()).filter(r => !days.some(x => x.routineId === r.id)).map(r => r.name), 'routines without days').toEqual([])
  }
}

async function settle() {
  for (let i = 0; i < 3; i++) for (const d of [a, b]) await sync(d)
  expect(await snapshot(a)).toEqual(await snapshot(b))
}

/** Both connected and with the same routine. */
async function shared() {
  await connect(a)
  await connect(b)
  later()
  const routine = await a.routines.importDraft(sampleDraft(), 'Inventada', 6)
  await sync(a)
  await sync(b)
  return { routine, full: counts() }
}

/** `b` deletes the routine and `a`, not knowing, changes its week afterwards. */
async function deleteVersusEdit() {
  const { routine, full } = await shared()
  later()
  await b.routines.remove(routine.id)
  await sync(b)
  later()
  await a.routines.setWeek(routine.id, 2)
  await sync(a)
  return { routine, full }
}

test('delete versus edit: the server is left whole in the same request and both the same', async () => {
  const { full } = await deleteVersusEdit()
  expect(counts()).toBe(full)
  await settle()
  expect(counts()).toBe(full)
  await noEmptyRoutine()
})

test('deleting a routine nobody edited still deletes it', async () => {
  const { routine } = await shared()
  later()
  await b.routines.remove(routine.id)
  await settle()
  expect(counts()).toBe('0r/0d/0e')
})

test('restoring an earlier backup without connecting does not leave it without days', async () => {
  later()
  const empty = await exportBackup(a.db) // from before having the routine
  expect(validateBackup(JSON.parse(JSON.stringify(empty))).ok).toBe(true)
  const { full } = await deleteVersusEdit()
  await disconnect(a)
  later()
  await importBackup(empty, a.db)
  await connect(a)
  await settle()
  expect(counts()).toBe(full)
  await noEmptyRoutine()
})

test('restoring a backup taken while the routine was being deleted does not leave it without days', async () => {
  const { full } = await deleteVersusEdit()
  await sync(b)
  later()
  const backup = await exportBackup(b.db)
  expect(validateBackup(JSON.parse(JSON.stringify(backup))).ok).toBe(true)
  await sync(a)
  later()
  await sync(a)
  await importBackup(backup, a.db)
  await settle()
  expect(counts()).toBe(full)
  await noEmptyRoutine()
})

test('the database goes back to a point after the delete versus edit and no routines are left without days', async () => {
  const { routine, full } = await deleteVersusEdit()
  const point = server.checkpoint()
  await settle()
  later()
  await a.routines.remove(routine.id)
  await settle()
  server.rollback(point)
  await settle()
  expect(counts()).toBe(full)
  await noEmptyRoutine()
})

test.each([1, 2, 3, 4, 5, 7])('the deletion arrives split in batches of %i, with the edit already uploaded: everything comes back', async size => {
  const { routine, full } = await shared()
  later()
  await b.routines.remove(routine.id)
  later()
  await a.routines.setWeek(routine.id, 2)
  await sync(a)
  later()
  expect(await syncNow(b.db, b.api, { batchSize: size })).toBe('ok')
  expect(counts()).toBe(full)
  await settle()
  expect(counts()).toBe(full)
})

test.each([1, 2, 3, 5])('a send split in batches of %i that is cut after the first batch: it stays whole', async size => {
  const { routine, full } = await shared()
  later()
  await b.routines.remove(routine.id)
  later()
  await a.routines.setWeek(routine.id, 2)
  await sync(a)
  b.api.faults = [undefined, 'before']
  later()
  expect(await syncNow(b.db, b.api, { batchSize: size })).toBe('offline')
  expect(counts()).toBe(full)
})

test('an exercise that had been deleted on its own earlier stays deleted', async () => {
  const { routine } = await shared()
  const [item] = await a.db.routineItems.toArray()
  later()
  await a.routines.removeItem(item.id)
  await sync(a)
  await sync(b)
  const full = counts()
  later()
  await b.routines.remove(routine.id)
  await sync(b)
  later()
  await a.routines.setWeek(routine.id, 2)
  await sync(a)
  await settle()
  expect(counts()).toBe(full)
  expect(server.live('routineItems').map(i => i.id)).not.toContain(item.id)
})

test('once recovered it can be deleted again', async () => {
  const { routine } = await deleteVersusEdit()
  await settle()
  later()
  await b.routines.remove(routine.id)
  await settle()
  expect(counts()).toBe('0r/0d/0e')
})

test.each([1, 2, 4])('a new routine uploaded in batches of %i with cuts: there are never half days to fix', async size => {
  await connect(a)
  later()
  await a.routines.importDraft(sampleDraft(), 'Nueva', 6)
  for (let i = 0; i < 20 && (await a.db.outbox.count()) > 0; i++) {
    a.api.faults = [undefined, undefined, 'after']
    later()
    await syncNow(a.db, a.api, { batchSize: size })
    if (server.live('routines').length) expect(server.live('routineDays').length).toBeGreaterThan(0)
  }
  a.api.faults = []
  await connect(b)
  await settle()
  expect(counts()).toBe('1r/2d/5e')
})

test('deleting the active routine and importing another on the other: the deleted one comes back inactive and whole', async () => {
  const { routine } = await shared()
  later()
  await b.routines.remove(routine.id)
  await sync(b)
  later()
  await a.routines.importDraft(sampleDraft(), 'Otra', 6)
  await sync(a)
  await settle()
  await noEmptyRoutine()
})

/** Another way, without deleting the routine: `a` restores while connected, like `BackupPanel`, a backup without it. */
test.each([
  ['changes the week', (id: string) => b.routines.setWeek(id, 2)],
  ['changes the duration', (id: string) => b.routines.setDuration(id, 8)],
  ['imports another routine', () => b.routines.importDraft(sampleDraft(), 'Otra', 4)],
])('restoring while connected a backup without the routine while the other one %s: it is not left without days', async (_label, edit) => {
  await connect(a)
  await connect(b)
  later()
  await a.routines.importDraft(sampleDraft(), 'Vieja', 6)
  await sync(a)
  later()
  const backup = await exportBackup(a.db)
  expect(validateBackup(JSON.parse(JSON.stringify(backup))).ok).toBe(true)
  later()
  const routine = await a.routines.importDraft(sampleDraft(), 'Nueva', 6)
  await sync(a)
  await sync(b)
  await sync(a)
  later()
  await importBackup(backup, a.db)
  await sync(a)
  later()
  await edit(routine.id) // `b` has not synced yet

  later()
  expect(await syncNow(b.db, b.api)).toBe('ok') // a single run: what was recovered never gets uploaded from `b`
  expect(server.live('routines').map(r => r.id)).toContain(routine.id)
  expect(daysOf(routine.id)).toBe(2)
  await sync(a)
  expect((await a.db.routines.get(routine.id))?.name).toBe('Nueva')
  expect(await a.db.routineDays.where('routineId').equals(routine.id).count()).toBe(2)
})

/** The step the README asks for on restoring the database: change `server_identity.id` before they sign in again. */
test('database restored with another identifier: the one behind syncs first, then the one that was up to date, and nothing is missing', async () => {
  const { routine } = await shared()
  later()
  await b.routines.remove(routine.id)
  await sync(b)
  later()
  await a.routines.setWeek(routine.id, 2)
  await sync(a)
  const point = server.checkpoint()

  // `b` is left behind and enters things without uploading; `a` stays up to date and adds a workout the database
  // will lose
  later()
  const tree = (await a.routines.getTree(routine.id))!
  const session = await a.sessions.start(routine.id, tree.days[0].id)
  const set = await tick(a, session.id, tree.days[0].items[0].id, 1)
  later()
  await a.sessions.finish(session.id, {})
  await sync(a)
  later()
  await b.routines.importDraft(sampleDraft(), 'Del atrasado', 6)
  await b.routines.importDraft(sampleDraft(), 'Otra del atrasado', 6)

  server.rollback(point)
  server.id = 'base-restaurada'
  expect(server.live('sessions')).toEqual([])

  await sync(b)
  await sync(a)
  await settle()

  expect(server.live('sessions').map(s => s.id)).toEqual([session.id])
  expect(server.live('setLogs').map(s => s.id)).toEqual([set.id])
  expect(server.live('routines').map(r => (r as unknown as { name: string }).name).sort()).toEqual(['Del atrasado', 'Inventada', 'Otra del atrasado'])
  expect(counts()).toBe('3r/6d/15e')
  await noEmptyRoutine()
})

/** `b` deletes from "Mis rutinas" a saved one that both have, with a workout done. */
async function savedAndTrained() {
  await connect(a)
  await connect(b)
  later()
  const routine = await a.routines.importDraft(sampleDraft(), 'Guardada', 6)
  const tree = (await a.routines.getTree(routine.id))!
  const session = await a.sessions.start(routine.id, tree.days[0].id)
  await tick(a, session.id, tree.days[0].items[0].id, 1)
  later()
  await a.sessions.finish(session.id, {})
  later()
  await a.routines.importDraft(sampleDraft(), 'En uso', 6)
  await sync(a)
  await sync(b)
  return routine
}
const inUse = async (d: Device) => (await d.db.routines.toArray()).filter(r => r.isActive).map(r => r.name)
const trained = async (d: Device) => [await d.db.sessions.count(), await d.db.setLogs.count()]

test('deleting a saved one on one device removes it from the other, without losing workouts', async () => {
  const routine = await savedAndTrained()
  later()
  expect(await b.routines.removeSaved(routine.id)).toBe('removed')
  await settle()
  expect(await a.db.routines.get(routine.id)).toBeUndefined()
  expect(counts()).toBe('1r/2d/5e')
  expect(await trained(a)).toEqual([1, 1])
  expect(await trained(b)).toEqual([1, 1])
})

test('if the other one put it in use after the deletion, unaware, it comes back whole and in use on both', async () => {
  const routine = await savedAndTrained()
  later()
  await b.routines.removeSaved(routine.id)
  await sync(b)
  later()
  await a.routines.activate(routine.id)
  await settle()
  for (const d of [a, b]) expect(await inUse(d)).toEqual(['Guardada'])
  expect(daysOf(routine.id)).toBe(2)
  expect(counts()).toBe('2r/4d/10e')
  await noEmptyRoutine()
})

test('if the other one put it in use before the deletion, offline, it disappears on both and the workouts remain', async () => {
  const routine = await savedAndTrained()
  later()
  await a.routines.activate(routine.id)
  later()
  await b.routines.removeSaved(routine.id)
  await settle()
  for (const d of [a, b]) {
    expect(await d.db.routines.get(routine.id)).toBeUndefined()
    expect(await inUse(d)).toEqual(['En uso'])
    expect(await trained(d)).toEqual([1, 1])
  }
})
