import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { retrySync } from '../sync/cloud'
import { syncNow } from '../sync/engine'
import { createFakeServer, type FakeServer } from '../sync/fakeServer'
import { clearDevice, connect, createDevice, type Device } from '../sync/testDevices'
import { labData } from './testLabs'

let server: FakeServer
let iphone: Device
let compu: Device

beforeEach(async () => {
  server = createFakeServer()
  iphone = createDevice('analisis-iphone', server)
  compu = createDevice('analisis-compu', server)
  for (const device of [iphone, compu]) {
    await clearDevice(device)
    await connect(device)
  }
})
afterEach(() => {
  iphone.db.close()
  compu.db.close()
})

const sync = async (...devices: Device[]) => {
  for (const device of devices) expect(await syncNow(device.db, device.api)).toBe('ok')
}

describe('los análisis entre dos teléfonos', () => {
  test('uno guardado llega entero al otro', async () => {
    const saved = await iphone.labs.save(labData({ lab: 'Ficticio' }))
    await sync(iphone, compu)
    expect(await compu.labs.list()).toEqual([saved])
  })

  test('al recibir el borrado se va también de las copias internas y del borrador que lo editaba', async () => {
    const saved = await iphone.labs.save(labData())
    const other = await iphone.labs.save(labData())
    await sync(iphone, compu)
    await compu.db.snapshots.put({ id: 'copia', createdAt: saved.createdAt, json: JSON.stringify({ labReports: [saved, other] }) })
    await compu.labs.saveDraft({ reportId: saved.id, baseUpdatedAt: saved.updatedAt, source: 'manual', results: [] })
    await iphone.labs.remove(saved.id)
    await sync(iphone, compu)
    expect(await compu.labs.list()).toEqual([other])
    expect(await compu.labs.draft()).toBeUndefined()
    expect(JSON.parse((await compu.db.snapshots.get('copia'))!.json).labReports).toEqual([other])
  })

  test('un borrado que pierde contra una edición propia más nueva no limpia nada', async () => {
    const saved = await iphone.labs.save(labData())
    await sync(iphone, compu)
    await iphone.labs.remove(saved.id)
    await sync(iphone)
    const edited = await compu.labs.update(saved.id, labData({ lab: 'Corregido' }), saved.updatedAt)
    await compu.labs.saveDraft({ reportId: saved.id, baseUpdatedAt: edited.updatedAt, source: 'manual', results: [] })
    await sync(compu)
    expect(await compu.labs.list()).toEqual([edited])
    expect((await compu.labs.draft())?.report).toBe('same')
  })

  test('uno rechazado queda en el teléfono, se puede saber cuál es, y lo demás sube', async () => {
    server.rejects = table => (table === 'labReports' ? 'solo la cuenta dueña' : undefined)
    const saved = await iphone.labs.save(labData())
    await iphone.runs.save({ day: '2026-12-20', name: 'Ronda', distanceMeters: 1000 })
    await sync(iphone)
    expect(await iphone.labs.blockedIds()).toEqual([saved.id])
    expect(await iphone.labs.list()).toEqual([saved])
    expect(server.live('runs')).toHaveLength(1)
    server.rejects = undefined
    expect(await retrySync(iphone.db, iphone.api)).toBe('ok')
    expect(await iphone.labs.blockedIds()).toEqual([])
    expect(server.live('labReports')).toEqual([saved])
  })

  test('borrar todos sincroniza antes, así alcanza lo cargado en el otro', async () => {
    await compu.labs.save(labData())
    await sync(compu)
    await iphone.labs.removeAll(() => retrySync(iphone.db, iphone.api))
    await sync(iphone, compu)
    expect(await compu.labs.list()).toEqual([])
    expect(server.live('labReports')).toEqual([])
  })
})
