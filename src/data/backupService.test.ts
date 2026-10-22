import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { db } from './db'
import { createRepos } from './createRepos'
import { sampleDraft } from './testFixtures'
import { validateBackup, type BackupV1 } from '../domain/backup'
import { backupReminderDue, exportBackup, importBackup, markBackupDone } from './backupService'

const { routines, sessions, meta } = createRepos()
const DAY = 24 * 60 * 60 * 1000
const at = (iso: string) => new Date(iso)

beforeEach(async () => {
  await db.delete()
  await db.open()
})
afterEach(() => vi.useRealTimers())

function freezeAt(iso: string) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(iso))
}

/** Rutina con dos sesiones (una terminada con cambios y una abierta) y series de todos los tipos. */
async function seed() {
  freezeAt('2026-10-20T10:00:00.000Z')
  const routine = await routines.importDraft(sampleDraft(), 'Rutina 5 días', 6)
  const tree = (await routines.getTree(routine.id))!
  const [squat, jump] = tree.days[0].items
  const s1 = await sessions.start(routine.id, tree.days[0].id)
  await sessions.setOverrides(s1.id, { swaps: { [squat.id]: 'Front Squat' }, joins: [[jump.id, tree.days[0].items[2].id]] })
  await sessions.logSet({ sessionId: s1.id, itemId: squat.id, exerciseName: 'Front Squat', setNumber: 1, weightKg: 72.5, reps: 5, doneAt: '2026-10-20T10:05:00.000Z' })
  await sessions.logSet({ sessionId: s1.id, itemId: jump.id, exerciseName: 'Box Jump', setNumber: 1, reps: 3, doneAt: '2026-10-20T10:08:00.000Z' })
  freezeAt('2026-10-20T11:00:00.000Z')
  await sessions.finish(s1.id, { heelPain: 3, kneePain: 1, notes: 'Bien' })
  freezeAt('2026-10-22T10:00:00.000Z')
  const s2 = await sessions.start(routine.id, tree.days[1].id)
  await sessions.logSet({ sessionId: s2.id, exerciseName: 'Plancha', setNumber: 1, durationSeconds: 30, doneAt: '2026-10-22T10:05:00.000Z' })
  return { routine, tree, s1, s2 }
}

const withoutDate = ({ exportedAt: _ignored, ...rest }: BackupV1) => rest

describe('exportBackup / importBackup', () => {
  test('exportar e importar devuelve exactamente los mismos datos', async () => {
    await seed()
    freezeAt('2026-10-23T09:00:00.000Z')
    const exported = await exportBackup()
    expect(exported).toMatchObject({ app: 'app-gimnasio', version: 1, exportedAt: '2026-10-23T09:00:00.000Z' })
    expect(exported.routines).toHaveLength(1)
    expect(exported.routineDays).toHaveLength(2)
    expect(exported.routineItems).toHaveLength(5)
    expect(exported.sessions).toHaveLength(2)
    expect(exported.setLogs).toHaveLength(3)

    // pasa por el archivo real: JSON y validación
    const validated = validateBackup(JSON.parse(JSON.stringify(exported)))
    if (!validated.ok) throw new Error(validated.message)
    expect(validated.counts).toEqual({ routines: 1, sessions: 2, sets: 3 })

    await db.delete()
    await db.open()
    await importBackup(validated.backup)

    const again = await exportBackup()
    expect(withoutDate(again)).toEqual(withoutDate(exported))
    expect(await routines.getActiveTree()).toBeDefined()
    expect((await sessions.getOpen())?.dayId).toBe(exported.routineDays.find(d => d.name === 'Martes')!.id)
  })

  test('importar reemplaza: lo que había y no está en el respaldo desaparece', async () => {
    const { routine } = await seed()
    const snapshot = await exportBackup()

    // después del respaldo se agrega otra rutina con una sesión, una serie y un valor de meta
    const extra = await routines.importDraft(sampleDraft(), 'Rutina nueva')
    await sessions.finish((await sessions.getOpen())!.id, {})
    const extraTree = (await routines.getTree(extra.id))!
    const s3 = await sessions.start(extra.id, extraTree.days[0].id)
    await sessions.logSet({ sessionId: s3.id, exerciseName: 'Remo', setNumber: 1, reps: 10, doneAt: '2026-10-23T10:00:00.000Z' })
    await meta.set('restEndAt', '2026-10-23T10:03:00.000Z')

    await importBackup(snapshot)

    expect((await routines.list()).map(r => r.id)).toEqual([routine.id])
    expect(await db.routineDays.count()).toBe(2)
    expect(await db.routineItems.count()).toBe(5)
    expect(await db.sessions.get(s3.id)).toBeUndefined()
    expect(await db.sessions.count()).toBe(2)
    expect(await db.setLogs.count()).toBe(3)
    expect(await meta.get('restEndAt')).toBeUndefined()
  })

  test('importar graba lastBackupAt con la hora de la importación', async () => {
    await seed()
    const snapshot = await exportBackup()
    await meta.set('lastBackupAt', '2026-01-01T00:00:00.000Z')
    await meta.set('pendingUpdate', '1')
    freezeAt('2026-10-25T12:00:00.000Z')

    await importBackup(snapshot)

    expect(await meta.get('lastBackupAt')).toBe('2026-10-25T12:00:00.000Z')
    expect(await meta.get('pendingUpdate')).toBeUndefined()
    expect(await db.meta.count()).toBe(1)
  })

  test('si algo falla en medio de la importación, la transacción no deja datos a medias', async () => {
    const { routine } = await seed()
    await meta.set('lastBackupAt', '2026-10-21T00:00:00.000Z')
    const before = await exportBackup()

    // respaldo con una serie repetida: falla al cargar las últimas tablas, cuando ya se borró todo y se cargó casi todo
    const broken = structuredClone(before)
    broken.routines = [{ ...broken.routines[0], name: 'No debería quedar' }]
    broken.setLogs = [broken.setLogs[0], broken.setLogs[0]]

    await expect(importBackup(broken)).rejects.toThrow()

    expect(withoutDate(await exportBackup())).toEqual(withoutDate(before))
    expect((await routines.getTree(routine.id))?.routine.name).toBe('Rutina 5 días')
    expect(await meta.get('lastBackupAt')).toBe('2026-10-21T00:00:00.000Z')
  })

  test('un respaldo inválido no toca los datos actuales', async () => {
    await seed()
    const before = await exportBackup()
    const broken = JSON.parse(JSON.stringify(before))
    delete broken.sessions[0].id

    const result = validateBackup(broken)
    expect(result.ok).toBe(false)
    if (result.ok) await importBackup(result.backup) // el flujo de las pantallas no llega acá

    expect(withoutDate(await exportBackup())).toEqual(withoutDate(before))
  })
})

describe('recordatorio de respaldo', () => {
  async function finishedSessionAt(finishedAtIso: string) {
    freezeAt(finishedAtIso)
    const routine = (await routines.getActiveTree())?.routine ?? (await routines.importDraft(sampleDraft(), 'R'))
    const tree = (await routines.getTree(routine.id))!
    const s = await sessions.start(routine.id, tree.days[0].id)
    await sessions.logSet({ sessionId: s.id, exerciseName: 'Back Squat', setNumber: 1, reps: 5, doneAt: finishedAtIso })
    await sessions.finish(s.id, {})
  }

  test('nunca hecho y con sesiones terminadas → true', async () => {
    await finishedSessionAt('2026-10-20T11:00:00.000Z')
    expect(await backupReminderDue(at('2026-10-21T08:00:00.000Z'))).toBe(true)
  })

  test('nunca hecho y sin sesiones → false', async () => {
    expect(await backupReminderDue(at('2026-10-21T08:00:00.000Z'))).toBe(false)
  })

  test('nunca hecho y solo una sesión abierta → false', async () => {
    const routine = await routines.importDraft(sampleDraft(), 'R')
    await sessions.start(routine.id, (await routines.getTree(routine.id))!.days[0].id)
    expect(await backupReminderDue(at('2026-10-21T08:00:00.000Z'))).toBe(false)
  })

  test('hecho hace 3 días → false, aunque haya sesiones nuevas', async () => {
    await finishedSessionAt('2026-10-18T11:00:00.000Z')
    const now = at('2026-10-21T12:00:00.000Z')
    await markBackupDone(new Date(now.getTime() - 3 * DAY))
    await finishedSessionAt('2026-10-20T11:00:00.000Z')
    expect(await backupReminderDue(now)).toBe(false)
  })

  test('hecho hace 8 días sin sesiones nuevas → false', async () => {
    await finishedSessionAt('2026-10-10T11:00:00.000Z')
    const now = at('2026-10-21T12:00:00.000Z')
    await markBackupDone(new Date(now.getTime() - 8 * DAY))
    expect(await backupReminderDue(now)).toBe(false)
  })

  test('hecho hace 8 días y con una sesión terminada después → true', async () => {
    await finishedSessionAt('2026-10-10T11:00:00.000Z')
    const now = at('2026-10-21T12:00:00.000Z')
    await markBackupDone(new Date(now.getTime() - 8 * DAY))
    await finishedSessionAt('2026-10-19T11:00:00.000Z')
    expect(await backupReminderDue(now)).toBe(true)
  })

  test('el umbral es exactamente 7 días', async () => {
    await finishedSessionAt('2026-10-10T11:00:00.000Z')
    const now = at('2026-10-21T12:00:00.000Z')
    await markBackupDone(new Date(now.getTime() - 7 * DAY + 1000))
    await finishedSessionAt('2026-10-19T11:00:00.000Z')
    expect(await backupReminderDue(now)).toBe(false)
    expect(await backupReminderDue(new Date(now.getTime() + 1000))).toBe(true)
  })

  test('una sesión terminada sin ninguna serie no cuenta como sesión nueva', async () => {
    const routine = await routines.importDraft(sampleDraft(), 'R')
    const s = await sessions.start(routine.id, (await routines.getTree(routine.id))!.days[0].id)
    await sessions.finish(s.id, {})
    expect(await backupReminderDue(new Date(Date.now() + DAY))).toBe(false)
  })

  test('markBackupDone guarda lastBackupAt', async () => {
    await markBackupDone(at('2026-10-21T12:00:00.000Z'))
    expect(await meta.get('lastBackupAt')).toBe('2026-10-21T12:00:00.000Z')
  })
})
