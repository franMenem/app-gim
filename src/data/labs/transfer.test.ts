import { afterEach, describe, expect, test } from 'vitest'
import type { BackupV1 } from '../../domain/backup'
import { copyInto, finishTransfer, offerFor, reserve } from '../accounts/transfer'
import { GymDb } from '../db'
import { createLabRepo } from '../dexie/labs'
import { labData } from './testLabs'

const opened: GymDb[] = []
let next = 0
function open(name = `traspaso-analisis-${++next}`): GymDb {
  const db = new GymDb(name)
  opened.push(db)
  return db
}
afterEach(async () => {
  for (const db of opened) db.close()
  for (const db of opened) await db.delete()
  opened.length = 0
})

async function move(source: GymDb, target: GymDb, isOwner?: boolean) {
  await reserve(source, 'ana', 'own+free', isOwner)
  await copyInto(source, target, 'ana')
  await finishTransfer(target, 'ana', open)
}

describe('transfer on sign-in', () => {
  test("they move to the owner account, are counted in the question and do not stay in the source's copies", async () => {
    const [source, target] = [open(), open()]
    const saved = await createLabRepo(source).save(labData())
    await source.snapshots.put({ id: 'vieja', createdAt: saved.createdAt, json: JSON.stringify({ labReports: [saved] }) })
    expect((await offerFor(source, 'ana', true)).free).toMatchObject({ labs: 1 })
    await move(source, target, true)
    expect(await target.labReports.toArray()).toEqual([saved])
    expect(await source.labReports.count()).toBe(0)
    expect(JSON.parse((await source.snapshots.get('vieja'))!.json).labReports).toBeUndefined()
    const [copy] = await target.snapshots.toArray()
    expect((JSON.parse(copy.json) as BackupV1).labReports).toEqual([saved])
  })

  test('without lab reports, the internal copy does not mention them: restoring it does not delete the current ones', async () => {
    const [source, target] = [open(), open()]
    await createLabRepo(source).save(labData())
    await move(source, target) // non-owner account: nothing travels
    await source.runs.put({ id: 'r1', day: '2026-12-01', kind: 'continuous', createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z' } as never)
    await move(source, target)
    const [copy] = await target.snapshots.toArray()
    expect(copy).toBeDefined()
    expect(Object.keys(JSON.parse(copy.json))).not.toContain('labReports')
  })

  test('to one that is not the owner they are not taken, not copied and not deleted from the source', async () => {
    const [source, target] = [open(), open()]
    const saved = await createLabRepo(source).save(labData())
    expect((await offerFor(source, 'ana')).free).toBeNull()
    await move(source, target)
    expect(await source.labReports.toArray()).toEqual([saved])
    expect(await source.outbox.count()).toBe(1)
    expect([await target.labReports.count(), await target.snapshots.count()]).toEqual([0, 0])
  })
})
