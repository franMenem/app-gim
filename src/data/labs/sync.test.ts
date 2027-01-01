import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { applyRemote } from '../sync/apply'
import { retrySync } from '../sync/cloud'
import { syncNow } from '../sync/engine'
import { createFakeServer, type FakeServer } from '../sync/fakeServer'
import { clearDevice, connect, createDevice, type Device } from '../sync/testDevices'
import { LAB_DRAFT_KEY } from './local'
import { labData } from './testLabs'

let server: FakeServer
let iphone: Device
let computer: Device

beforeEach(async () => {
  server = createFakeServer()
  iphone = createDevice('analisis-iphone', server)
  computer = createDevice('analisis-compu', server)
  for (const device of [iphone, computer]) {
    await clearDevice(device)
    await connect(device)
  }
})
afterEach(() => {
  iphone.db.close()
  computer.db.close()
})

const sync = async (...devices: Device[]) => {
  for (const device of devices) expect(await syncNow(device.db, device.api)).toBe('ok')
}

describe('lab reports between two phones', () => {
  test('a saved one reaches the other in full', async () => {
    const saved = await iphone.labs.save(labData({ lab: 'Ficticio' }))
    await sync(iphone, computer)
    expect(await computer.labs.list()).toEqual([saved])
  })

  test('on receiving the deletion it also leaves the internal copies and the draft that was editing it', async () => {
    const saved = await iphone.labs.save(labData())
    const other = await iphone.labs.save(labData())
    await sync(iphone, computer)
    await computer.db.snapshots.put({ id: 'copia', createdAt: saved.createdAt, json: JSON.stringify({ labReports: [saved, other] }) })
    await computer.labs.saveDraft({ reportId: saved.id, baseUpdatedAt: saved.updatedAt, source: 'manual', results: [] })
    await iphone.labs.remove(saved.id)
    await sync(iphone, computer)
    expect(await computer.labs.list()).toEqual([other])
    expect(await computer.labs.draft()).toBeUndefined()
    expect(JSON.parse((await computer.db.snapshots.get('copia'))!.json).labReports).toEqual([other])
  })

  // if one's own edit uploads fine, the server answers with it and the deletion never arrives; rejected, it arrives
  // and loses
  test('a deletion that loses to a newer own edit cleans up nothing', async () => {
    const saved = await iphone.labs.save(labData())
    await sync(iphone, computer)
    await computer.db.snapshots.put({ id: 'copia', createdAt: saved.createdAt, json: JSON.stringify({ labReports: [saved] }) })
    await iphone.labs.remove(saved.id)
    await sync(iphone)
    const edited = await computer.labs.update(saved.id, labData({ lab: 'Corregido' }), saved.updatedAt)
    await computer.labs.saveDraft({ reportId: saved.id, baseUpdatedAt: edited.updatedAt, source: 'manual', results: [] })
    server.rejects = table => (table === 'labReports' ? 'campo inválido' : undefined)
    await sync(computer)
    expect(await computer.labs.list()).toEqual([edited])
    expect((await computer.labs.draft())?.report).toBe('same')
    expect(JSON.parse((await computer.db.snapshots.get('copia'))!.json).labReports).toEqual([saved])
    expect(await computer.labs.blockedIds()).toEqual([saved.id])
  })

  // the run leaves a single version per row, so these two batches are passed directly to `applyRemote`
  describe('a single batch with the deletion and another version of the lab report', () => {
    async function setup() {
      const saved = await computer.labs.save(labData())
      await sync(computer)
      await computer.db.snapshots.put({ id: 'copia', createdAt: saved.createdAt, json: JSON.stringify({ labReports: [saved] }) })
      await computer.labs.saveDraft({ reportId: saved.id, baseUpdatedAt: saved.updatedAt, source: 'manual', results: [] })
      return saved
    }
    const copied = async () => JSON.parse((await computer.db.snapshots.get('copia'))!.json).labReports
    const draftRow = () => computer.db.meta.get(LAB_DRAFT_KEY)

    test('deleted and then saved again: cleans up nothing', async () => {
      const saved = await setup()
      const again = { ...saved, updatedAt: '2999-01-02T00:00:00.000Z' }
      await applyRemote(computer.db, [
        { table: 'labReports', op: 'delete', id: saved.id, updatedAt: '2999-01-01T00:00:00.000Z' },
        { table: 'labReports', op: 'put', row: again },
      ], 99)
      expect(await computer.db.labReports.get(saved.id)).toEqual(again)
      expect(await draftRow()).toBeDefined()
      expect(await copied()).toEqual([saved])
    })

    test('saved and then deleted: cleans up', async () => {
      const saved = await setup()
      await applyRemote(computer.db, [
        { table: 'labReports', op: 'put', row: { ...saved, updatedAt: '2999-01-01T00:00:00.000Z' } },
        { table: 'labReports', op: 'delete', id: saved.id, updatedAt: '2999-01-02T00:00:00.000Z' },
      ], 99)
      expect(await computer.db.labReports.get(saved.id)).toBeUndefined()
      expect(await draftRow()).toBeUndefined()
      expect(await copied()).toBeUndefined()
    })
  })

  test('a rejected one stays on the phone, it can be told which it is, and the rest uploads', async () => {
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

  test('deleting all syncs first, so it covers what was added on the other one', async () => {
    await computer.labs.save(labData())
    await sync(computer)
    await iphone.labs.removeAll(() => retrySync(iphone.db, iphone.api))
    await sync(iphone, computer)
    expect(await computer.labs.list()).toEqual([])
    expect(server.live('labReports')).toEqual([])
  })
})
