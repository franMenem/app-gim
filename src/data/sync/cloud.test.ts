import { beforeEach, describe, expect, test, vi } from 'vitest'
import { exportBackup, importBackup } from '../backupService'
import { sampleDraft } from '../testFixtures'
import { validateBackupText } from '../../domain/backup'
import { ApiError } from './client'
import { connectCloud, disconnectCloud, retryAfterUpdate, retrySync, SNAPSHOT_ID } from './cloud'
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

describe('lo que el servidor rechazó se reintenta cuando puede haberse arreglado', () => {
  beforeEach(async () => {
    await connectCloud(iphone.db, iphone.api, FAKE_CODE)
    server.rejects = table => (table === 'routines' ? 'campo inválido' : undefined)
    await iphone.routines.importDraft(sampleDraft(), 'Rechazada')
    await syncNow(iphone.db, iphone.api)
    server.rejects = undefined // se arregló el servidor
    await syncNow(iphone.db, iphone.api)
    expect(server.live('routines')).toEqual([]) // solo, no insiste
  })

  test.each([
    ['al conectar', () => connectCloud(iphone.db, iphone.api, FAKE_CODE)],
    ['al tocar "Sincronizar ahora"', () => retrySync(iphone.db, iphone.api)],
    ['al arrancar una versión nueva de la app', async () => {
      await retryAfterUpdate(iphone.db, 'version-2')
      await syncNow(iphone.db, iphone.api)
    }],
  ])('%s', async (_cuando, action) => {
    await action()
    expect(server.live('routines')).toHaveLength(1)
    expect(await iphone.db.outbox.count()).toBe(0)
  })

  test('al arrancar de nuevo la misma versión no', async () => {
    await retryAfterUpdate(iphone.db, 'version-2')
    await iphone.db.outbox.toCollection().modify({ blocked: 'campo inválido' })
    await retryAfterUpdate(iphone.db, 'version-2')
    expect((await iphone.db.outbox.toArray()).every(o => o.blocked !== undefined)).toBe(true)
  })
})

describe('desconectar sin señal deja la salida pendiente', () => {
  /** Anota los pedidos de entrada y salida; `offline` corta las salidas. */
  let calls: string[]
  let offline: boolean

  beforeEach(async () => {
    await connectCloud(iphone.db, iphone.api, FAKE_CODE)
    calls = []
    offline = true
    iphone.api.logout = async () => {
      if (offline) throw new ApiError('offline')
      calls.push('logout')
    }
    iphone.api.login = async () => {
      calls.push('login')
      return true
    }
    await disconnectCloud(iphone.db, iphone.api)
  })

  test('se repite al volver la señal, una sola vez y sin volver a conectar', async () => {
    expect(await syncNow(iphone.db, iphone.api)).toBe('not_connected')
    expect(calls).toEqual([])
    // ni restaurar un respaldo ni desconectar de nuevo la olvidan
    await importBackup(await exportBackup(iphone.db), iphone.db)
    offline = false
    iphone.api.requests = []
    expect(await syncNow(iphone.db, iphone.api)).toBe('not_connected')
    await syncNow(iphone.db, iphone.api)
    expect(calls).toEqual(['logout'])
    expect(iphone.api.requests).toEqual([])
    expect(await iphone.meta.get('cloudConnectedAt')).toBeUndefined()
  })

  test('si se conecta antes, se descarta', async () => {
    offline = false
    await connectCloud(iphone.db, iphone.api, FAKE_CODE)
    await disconnectCloud(iphone.db, { ...iphone.api, logout: async () => undefined })
    await syncNow(iphone.db, iphone.api)
    expect(calls).toEqual(['login'])
  })

  test('con un código incorrecto sigue pendiente', async () => {
    iphone.api.login = async () => false
    expect(await connectCloud(iphone.db, iphone.api, 'mal')).toBe('bad_code')
    offline = false
    await syncNow(iphone.db, iphone.api)
    expect(calls).toEqual(['logout'])
  })

  test('una salida vieja en camino no puede cerrar la sesión nueva: conectar la espera', async () => {
    let release!: () => void
    iphone.api.logout = async () => {
      calls.push('sale')
      await new Promise<void>(resolve => { release = resolve })
      calls.push('salió')
    }
    const retrying = syncNow(iphone.db, iphone.api)
    await vi.waitFor(() => expect(calls).toEqual(['sale']))
    const connecting = connectCloud(iphone.db, iphone.api, FAKE_CODE)
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(calls).toEqual(['sale'])
    release()
    await Promise.all([retrying, connecting])
    expect(calls).toEqual(['sale', 'salió', 'login'])
  })
})

test('un pedido en camino al desconectar renueva la cookie: la salida se repite cuando vuelve', async () => {
  await connectCloud(iphone.db, iphone.api, FAKE_CODE)
  await iphone.routines.importDraft(sampleDraft(), 'Rutina')
  const calls: string[] = []
  iphone.api.logout = async () => void calls.push('logout')
  iphone.api.afterServer = async () => {
    await disconnectCloud(iphone.db, iphone.api)
    calls.push('respuesta')
  }
  await syncNow(iphone.db, iphone.api)
  expect(calls).toEqual(['logout', 'respuesta', 'logout'])
})
