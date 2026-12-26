import { beforeEach, describe, expect, test } from 'vitest'
import { sampleDraft } from '../testFixtures'
import { validateBackupText } from '../../domain/backup'
import { ApiError } from './client'
import { connectCloud, disconnectCloud, SNAPSHOT_ID } from './cloud'
import { syncNow } from './engine'
import { createFakeServer, FAKE_CODE, type FakeServer } from './fakeServer'
import { clearDevice, createDevice, snapshot, type Device } from './testDevices'

let server: FakeServer
let iphone: Device

beforeEach(async () => {
  server = createFakeServer()
  iphone = createDevice('nube-iphone', server)
  await clearDevice(iphone)
})

describe('conectar y desconectar', () => {
  test('conectar guarda el respaldo previo una sola vez; desconectar no borra nada', async () => {
    await iphone.routines.importDraft(sampleDraft(), 'Antes')
    expect(await connectCloud(iphone.db, iphone.api, FAKE_CODE)).toBe('connected')
    expect(await iphone.meta.get('cloudConnectedAt')).toBeDefined()
    expect(server.live('routines')).toHaveLength(1)
    const first = (await iphone.db.snapshots.get(SNAPSHOT_ID))!
    const parsed = validateBackupText(first.json)
    expect(parsed.ok && parsed.counts.routines).toBe(1)

    const data = await snapshot(iphone)
    let loggedOut = false
    iphone.api.logout = async () => { loggedOut = true; throw new ApiError('offline') }
    await disconnectCloud(iphone.db, iphone.api)
    expect(loggedOut).toBe(true)
    expect(await snapshot(iphone)).toEqual(data)
    for (const key of ['cloudConnectedAt', 'syncCursor', 'lastSyncAt', 'syncProblem']) expect(await iphone.meta.get(key)).toBeUndefined()
    expect(await iphone.meta.get('lastStamp')).toBeDefined()

    await iphone.routines.importDraft(sampleDraft(), 'Desconectado')
    const pending = await iphone.db.outbox.count()
    expect(pending).toBeGreaterThan(0)
    iphone.api.requests = []
    expect(await connectCloud(iphone.db, iphone.api, FAKE_CODE)).toBe('connected')
    expect(iphone.api.requests[0].cursor).toBe(0)
    expect(iphone.api.requests[0].changes).toHaveLength(pending)
    expect(await iphone.db.snapshots.get(SNAPSHOT_ID)).toEqual(first)
    expect(server.live('routines')).toHaveLength(2)
  })

  test('volver a poner el código sin haber desconectado no reinicia el cursor', async () => {
    await iphone.routines.importDraft(sampleDraft(), 'Antes')
    await connectCloud(iphone.db, iphone.api, FAKE_CODE)
    const connectedAt = await iphone.meta.get('cloudConnectedAt')
    await iphone.meta.set('syncProblem', 'no_access')
    iphone.api.requests = []
    expect(await connectCloud(iphone.db, iphone.api, FAKE_CODE)).toBe('connected')
    expect(iphone.api.requests[0].cursor).toBeGreaterThan(0)
    expect(await iphone.meta.get('cloudConnectedAt')).toBe(connectedAt)
    expect(await iphone.meta.get('syncProblem')).toBeUndefined()
  })

  test('con un código incorrecto, sin señal o con el servidor caído no se conecta ni se guarda nada', async () => {
    expect(await connectCloud(iphone.db, iphone.api, 'mal')).toBe('bad_code')
    iphone.api.login = async () => { throw new ApiError('offline') }
    expect(await connectCloud(iphone.db, iphone.api, FAKE_CODE)).toBe('offline')
    iphone.api.login = async () => { throw new ApiError('server_error') }
    expect(await connectCloud(iphone.db, iphone.api, FAKE_CODE)).toBe('server_error')
    expect(await iphone.meta.get('cloudConnectedAt')).toBeUndefined()
    expect(await iphone.db.snapshots.count()).toBe(0)
    expect(iphone.api.requests).toEqual([])
  })

  test('desconectar en medio de una sincronización no deja el cursor guardado', async () => {
    await iphone.routines.importDraft(sampleDraft(), 'Antes')
    await connectCloud(iphone.db, iphone.api, FAKE_CODE)
    iphone.api.afterServer = () => disconnectCloud(iphone.db, iphone.api)
    await syncNow(iphone.db, iphone.api)
    expect(await iphone.meta.get('syncCursor')).toBeUndefined()
    expect(await iphone.meta.get('lastSyncAt')).toBeUndefined()
  })
})
