import { beforeEach, describe, expect, test } from 'vitest'
import { sampleDraft } from '../testFixtures'
import { markConnected, retryAfterUpdate, retrySync } from './cloud'
import { syncNow } from './engine'
import { createFakeServer, type FakeServer } from './fakeServer'
import { clearDevice, connect, createDevice, disconnect, snapshot, type Device } from './testDevices'
import { CURSOR_KEY } from './track'

let server: FakeServer
let iphone: Device

beforeEach(async () => {
  server = createFakeServer()
  iphone = createDevice('nube-iphone', server)
  await clearDevice(iphone)
})

describe('connecting and disconnecting', () => {
  test('connecting uploads what was there; disconnecting deletes nothing and on reconnecting it starts from cursor 0', async () => {
    await iphone.routines.importDraft(sampleDraft(), 'Antes')
    await connect(iphone)
    expect(await iphone.meta.get('cloudConnectedAt')).toBeDefined()
    expect(server.live('routines')).toHaveLength(1)

    const data = await snapshot(iphone)
    await disconnect(iphone)
    expect(await snapshot(iphone)).toEqual(data)
    for (const key of ['cloudConnectedAt', CURSOR_KEY, 'lastSyncAt', 'syncProblem']) expect(await iphone.meta.get(key)).toBeUndefined()
    expect(await iphone.meta.get('lastStamp')).toBeDefined()

    await iphone.routines.importDraft(sampleDraft(), 'Desconectado')
    const pending = await iphone.db.outbox.count()
    expect(pending).toBeGreaterThan(0)
    iphone.api.requests = []
    await connect(iphone)
    expect(iphone.api.requests[0].cursor).toBe(0)
    expect(iphone.api.requests[0].changes).toHaveLength(pending)
    expect(server.live('routines')).toHaveLength(2)
  })

  test('marking the connection again without having disconnected does not reset the cursor', async () => {
    await iphone.routines.importDraft(sampleDraft(), 'Antes')
    await connect(iphone)
    const connectedAt = await iphone.meta.get('cloudConnectedAt')
    iphone.api.access = false
    expect(await syncNow(iphone.db, iphone.api)).toBe('no_access')
    expect(await iphone.meta.get('syncProblem')).toBe('no_access')
    iphone.api.requests = []
    await connect(iphone)
    expect(iphone.api.requests[0].cursor).toBeGreaterThan(0)
    expect(await iphone.meta.get('cloudConnectedAt')).toBe(connectedAt)
    expect(await iphone.meta.get('syncProblem')).toBeUndefined()
  })

  test('disconnecting in the middle of a sync does not leave the cursor saved', async () => {
    await iphone.routines.importDraft(sampleDraft(), 'Antes')
    await connect(iphone)
    iphone.api.afterServer = () => disconnect(iphone)
    await syncNow(iphone.db, iphone.api)
    expect(await iphone.meta.get(CURSOR_KEY)).toBeUndefined()
    expect(await iphone.meta.get('lastSyncAt')).toBeUndefined()
  })
})

describe('what the server rejected is retried when it may have been fixed', () => {
  beforeEach(async () => {
    await connect(iphone)
    server.rejects = table => (table === 'routines' ? 'campo inválido' : undefined)
    await iphone.routines.importDraft(sampleDraft(), 'Rechazada')
    await syncNow(iphone.db, iphone.api)
    server.rejects = undefined // the server was fixed
    await syncNow(iphone.db, iphone.api)
    expect(server.live('routines')).toEqual([]) // on its own, it does not insist
  })

  test.each([
    ['on marking the connection (sign in)', async () => {
      await markConnected(iphone.db)
      await syncNow(iphone.db, iphone.api)
    }],
    ['on tapping "Sincronizar ahora"', () => retrySync(iphone.db, iphone.api)],
    ['on starting a new version of the app', async () => {
      await retryAfterUpdate(iphone.db, 'version-2')
      await syncNow(iphone.db, iphone.api)
    }],
  ])('%s', async (_when, action) => {
    await action()
    expect(server.live('routines')).toHaveLength(1)
    expect(await iphone.db.outbox.count()).toBe(0)
  })

  test('starting the same version again does not', async () => {
    await retryAfterUpdate(iphone.db, 'version-2')
    await iphone.db.outbox.toCollection().modify({ blocked: 'campo inválido' })
    await retryAfterUpdate(iphone.db, 'version-2')
    expect((await iphone.db.outbox.toArray()).every(o => o.blocked !== undefined)).toBe(true)
  })
})
