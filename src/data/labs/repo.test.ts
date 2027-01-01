import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { LabReport } from '../../domain/labs/types'
import { GymDb } from '../db'
import { createLabRepo } from '../dexie/labs'
import { LabChangedError, LabGoneError, LabRemoveAllError } from './errors'
import { labData } from './testLabs'

let db: GymDb
let labs: ReturnType<typeof createLabRepo>

beforeEach(async () => {
  db = new GymDb('analisis')
  await db.delete()
  await db.open()
  labs = createLabRepo(db)
})
afterEach(() => db.close())

const notes = async () => (await db.outbox.toArray()).map(o => [o.key, o.op])
/** An internal copy like the one a transfer leaves. */
async function snapshotWith(...reports: LabReport[]) {
  const json = JSON.stringify({ app: 'app-gimnasio', routines: [], labReports: reports })
  await db.snapshots.put({ id: 'copia', createdAt: '2026-12-01T10:00:00.000Z', json })
}
const snapshotIds = async () =>
  (JSON.parse((await db.snapshots.get('copia'))!.json).labReports as LabReport[] | undefined)?.map(r => r.id)

describe('save and read', () => {
  test('saves, records for upload and lists by blood draw date, newest first', async () => {
    const old = await labs.save(labData({ day: '2026-06-02' }))
    const recent = await labs.save(labData({ day: '2026-12-20' }))
    const sameDayLater = await labs.save(labData({ day: '2026-06-02' }))
    expect((await labs.list()).map(r => r.id)).toEqual([recent.id, sameDayLater.id, old.id])
    expect(await labs.get(old.id)).toEqual(old)
    expect(await notes()).toHaveLength(3)
  })

  test('an empty optional field is omitted and only what belongs to the lab report is saved', async () => {
    const saved = await labs.save(labData({
      lab: '  ', note: '',
      results: [{ id: 'r', name: ' Urea ', sample: 'sangre', valueText: ' 30 ', unit: '', refText: undefined, labMark: '', labAlert: true, extra: 1 } as never],
    }))
    expect(Object.keys(saved).sort()).toEqual(['createdAt', 'day', 'id', 'results', 'source', 'updatedAt'])
    expect(saved.results).toEqual([{ id: 'r', name: 'Urea', sample: 'sangre', valueText: '30' }])
  })

  test('what a PDF adds stays in the draft and not in the lab report', async () => {
    const row = {
      id: 'r', name: 'Urea', sample: 'sangre' as const, valueText: '30', study: 'PANEL', refFrom: 'Adultos',
      refOptions: [{ refText: '1 - 2' }], warnings: [{ kind: 'repeated' as const, of: 'alfa|sangre' }],
    }
    const draft = { source: 'pdf' as const, day: '2026-12-20', results: [row], sex: 'hombres' as const, pdf: { read: 1, loaded: 1, merged: [] } }
    await labs.saveDraft(draft)
    expect((await labs.draft())!.draft).toEqual(draft)
    const saved = await labs.save(draft)
    expect(Object.keys(saved).sort()).toEqual(['createdAt', 'day', 'id', 'results', 'source', 'updatedAt'])
    expect(saved.results).toEqual([{ id: 'r', name: 'Urea', sample: 'sangre', valueText: '30' }])
  })

  test('editing keeps the date it was added and reports if it was deleted or changed since editing began', async () => {
    const saved = await labs.save(labData())
    const edited = await labs.update(saved.id, labData({ lab: 'Ficticio' }), saved.updatedAt)
    expect(edited).toMatchObject({ id: saved.id, createdAt: saved.createdAt, lab: 'Ficticio' })
    await expect(labs.update(saved.id, labData(), saved.updatedAt)).rejects.toBeInstanceOf(LabChangedError)
    expect((await labs.get(saved.id))!.lab).toBe('Ficticio')
    await labs.remove(saved.id)
    await expect(labs.update(saved.id, labData(), edited.updatedAt)).rejects.toBeInstanceOf(LabGoneError)
    expect(await db.labReports.count()).toBe(0)
  })
})

describe('delete', () => {
  test('removes the lab report, its draft and its place in the internal copies', async () => {
    const gone = await labs.save(labData())
    const kept = await labs.save(labData())
    await snapshotWith(gone, kept)
    await labs.saveDraft({ reportId: gone.id, baseUpdatedAt: gone.updatedAt, source: 'manual', results: [] })
    await labs.remove(gone.id)
    expect((await labs.list()).map(r => r.id)).toEqual([kept.id])
    expect(await snapshotIds()).toEqual([kept.id])
    expect(await labs.draft()).toBeUndefined()
    expect(await notes()).toContainEqual([`labReports:${gone.id}`, 'delete'])
  })

  test("does not touch another lab report's draft, and a copy left without any has no table", async () => {
    const gone = await labs.save(labData())
    await snapshotWith(gone)
    await labs.saveDraft({ source: 'manual', results: [{ id: 'x', name: 'Urea' }] })
    await labs.remove(gone.id)
    expect((await labs.draft())?.draft.results).toEqual([{ id: 'x', name: 'Urea' }])
    // with the table empty, restoring that copy would delete the current lab reports
    expect(await snapshotIds()).toBeUndefined()
  })

  test('deleting all syncs first, covers what arrived and removes the draft and the copies', async () => {
    const mine = await labs.save(labData())
    await snapshotWith(mine, { ...mine, id: 'ya-no-esta' })
    await labs.saveDraft({ source: 'manual', results: [] })
    const sync = vi.fn(async () => {
      await db.labReports.put({ ...mine, id: 'del-otro-telefono' })
      return 'ok' as const
    })
    await labs.removeAll(sync)
    expect(sync).toHaveBeenCalledTimes(1)
    expect(await db.labReports.count()).toBe(0)
    expect(await labs.draft()).toBeUndefined()
    expect(await snapshotIds()).toBeUndefined()
    expect((await notes()).sort()).toEqual([['labReports:del-otro-telefono', 'delete'], [`labReports:${mine.id}`, 'delete']].sort())
  })

  test.each(['offline', 'no_access', 'server_error', 'update_required'] as const)('delete all with %s deletes nothing', async outcome => {
    await labs.save(labData())
    await labs.saveDraft({ source: 'manual', results: [] })
    const error = await labs.removeAll(async () => outcome).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(LabRemoveAllError)
    expect((error as LabRemoveAllError).outcome).toBe(outcome)
    expect((error as Error).message).toMatch(/No se borró nada/)
    expect(await db.labReports.count()).toBe(1)
    expect(await labs.draft()).toBeDefined()
  })
})

describe('the draft', () => {
  test('there is only one, it is read as it was saved, is not synced and is discarded', async () => {
    await labs.saveDraft({ source: 'manual', day: '2026-12-20', results: [{ id: 'a' }] })
    await labs.saveDraft({ source: 'manual', results: [{ id: 'b', valueText: '1' }] })
    expect(await labs.draft()).toEqual({ report: 'new', draft: { source: 'manual', results: [{ id: 'b', valueText: '1' }] } })
    expect(await notes()).toEqual([])
    await labs.discardDraft()
    expect(await labs.draft()).toBeUndefined()
  })

  test("an edit's draft says whether the lab report is still the same or changed, and cannot be saved for a deleted one", async () => {
    const saved = await labs.save(labData())
    const draft = { reportId: saved.id, baseUpdatedAt: saved.updatedAt, source: 'manual' as const, results: [] }
    await labs.saveDraft(draft)
    expect((await labs.draft())!.report).toBe('same')
    await db.labReports.update(saved.id, { updatedAt: '2030-01-01T00:00:00.000Z' })
    expect((await labs.draft())!.report).toBe('changed')
    await db.labReports.delete(saved.id)
    expect((await labs.draft())!.report).toBe('gone')
    await labs.discardDraft()
    await expect(labs.saveDraft(draft)).rejects.toBeInstanceOf(LabGoneError)
    expect(await labs.draft()).toBeUndefined()
  })

  test('saving discards the draft of what was saved, not that of something else', async () => {
    const saved = await labs.save(labData())
    await labs.saveDraft({ reportId: saved.id, baseUpdatedAt: saved.updatedAt, source: 'manual', results: [] })
    await labs.save(labData())
    expect(await labs.draft()).toBeDefined()
    await labs.update(saved.id, labData(), saved.updatedAt)
    expect(await labs.draft()).toBeUndefined()
    await labs.saveDraft({ source: 'manual', results: [] })
    await labs.save(labData())
    expect(await labs.draft()).toBeUndefined()
  })
})

test('says which ones the server rejected', async () => {
  const saved = await labs.save(labData())
  await labs.save(labData())
  expect(await labs.blockedIds()).toEqual([])
  await db.outbox.update(`labReports:${saved.id}`, { blocked: 'campo inválido: results' })
  expect(await labs.blockedIds()).toEqual([saved.id])
})
