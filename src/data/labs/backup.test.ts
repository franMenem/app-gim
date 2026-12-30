import { beforeEach, describe, expect, test } from 'vitest'
import { validateBackup } from '../../domain/backup'
import { backupReminderDue, countData, exportBackup, importBackup, markBackupDone } from '../backupService'
import { db } from '../db'
import { createLabRepo } from '../dexie/labs'
import { labData } from './testLabs'

const labs = createLabRepo(db)
const OWNER = { isOwner: true }

beforeEach(async () => {
  await db.delete()
  await db.open()
})

const ids = async () => (await db.labReports.toArray()).map(r => r.id).sort()

describe('el respaldo y los análisis', () => {
  test('van en el archivo, se cuentan y vuelven al restaurar', async () => {
    const saved = await labs.save(labData({ lab: 'Ficticio' }))
    const backup = await exportBackup(db)
    expect(backup.labReports).toEqual([saved])
    expect(validateBackup(JSON.parse(JSON.stringify(backup))).ok).toBe(true)
    expect((await countData(db)).labs).toBe(1)
    await db.labReports.clear()
    expect((await countData(db)).labs).toBeUndefined()
    await importBackup(backup, db, OWNER)
    expect(await ids()).toEqual([saved.id])
  })

  test('uno anterior a los análisis no los toca, ni a su borrador anotado para subir', async () => {
    const saved = await labs.save(labData())
    const { labReports: _l, ...old } = await exportBackup(db)
    await db.meta.put({ key: 'cloudConnectedAt', value: '2026-12-01T00:00:00.000Z' })
    await importBackup(old, db, OWNER)
    expect(await ids()).toEqual([saved.id])
    expect((await db.outbox.toArray()).map(o => [o.key, o.op])).toEqual([[`labReports:${saved.id}`, 'put']])
  })

  test('restaurar reemplaza: lo cargado después se borra, también de las copias internas', async () => {
    const first = await labs.save(labData())
    const backup = await exportBackup(db)
    const later = await labs.save(labData())
    await db.snapshots.put({ id: 'copia', createdAt: first.createdAt, json: JSON.stringify({ labReports: [first, later] }) })
    await db.meta.put({ key: 'cloudConnectedAt', value: '2026-12-01T00:00:00.000Z' })
    await importBackup(backup, db, OWNER)
    expect(await ids()).toEqual([first.id])
    expect((await db.outbox.get(`labReports:${later.id}`))?.op).toBe('delete')
    expect(JSON.parse((await db.snapshots.get('copia'))!.json).labReports).toEqual([first])
  })

  test('en una cuenta que no es la dueña se saltean, se avisa y no se borra lo que hay', async () => {
    await labs.save(labData())
    const backup = await exportBackup(db)
    await db.labReports.clear()
    await db.outbox.clear()
    const here = await labs.save(labData())
    for (const options of [undefined, { isOwner: false }]) {
      expect(await importBackup(backup, db, options)).toEqual({ draftDiscarded: false, labsSkipped: 1 })
      expect(await ids()).toEqual([here.id])
    }
  })

  test('restaurar descarta el borrador y lo dice', async () => {
    const backup = await exportBackup(db)
    await labs.saveDraft({ source: 'manual', results: [] })
    expect(await importBackup(backup, db, OWNER)).toEqual({ draftDiscarded: true, labsSkipped: 0 })
    expect(await labs.draft()).toBeUndefined()
  })

  test('un análisis nuevo o cambiado pide respaldo', async () => {
    await markBackupDone(new Date('2020-01-01T00:00:00.000Z'), db)
    expect(await backupReminderDue(new Date(), db)).toBe(false)
    await labs.save(labData())
    expect(await backupReminderDue(new Date(), db)).toBe(true)
  })

  test.each([
    { results: [{ id: 'r', name: 'x', sample: 'saliva', valueText: '1' }] },
    { results: [{ id: 'r', name: 'x', sample: 'sangre' }] },
    { results: 'x' },
    { source: 'foto' },
    { day: '2026-02-30' },
    { lab: 3 },
    { results: [{ id: 'r', name: 'x', sample: 'sangre', valueText: '1', labAlert: 'sí' }] },
  ])('un análisis mal formado deja el respaldo sin usar: %j', async fields => {
    await labs.save(labData())
    const backup = await exportBackup(db)
    const damaged = { ...backup, labReports: [{ ...backup.labReports![0], ...fields }] }
    expect(validateBackup(damaged).ok).toBe(false)
  })
})
