import { db } from './db'
import { createMetaRepo } from './dexie/meta'
import type { BackupV1 } from '../domain/backup'

const meta = createMetaRepo(db)
const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/** Lee todas las tablas de la app en una sola transacción de lectura (una foto consistente). */
export async function exportBackup(): Promise<BackupV1> {
  return db.transaction('r', [db.routines, db.routineDays, db.routineItems, db.sessions, db.setLogs], async () => ({
    app: 'app-gimnasio' as const,
    version: 1 as const,
    exportedAt: new Date().toISOString(),
    routines: await db.routines.toArray(),
    routineDays: await db.routineDays.toArray(),
    routineItems: await db.routineItems.toArray(),
    sessions: await db.sessions.toArray(),
    setLogs: await db.setLogs.toArray(),
  }))
}

/**
 * Reemplaza TODOS los datos (también `meta`) por los del respaldo, en una sola transacción: si algo falla,
 * no queda nada a medias. Después de importar, el último respaldo pasa a ser el momento de la importación.
 * Espera un respaldo ya validado con `validateBackup`.
 */
export async function importBackup(b: BackupV1): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    for (const table of db.tables) await table.clear()
    await db.routines.bulkAdd(b.routines)
    await db.routineDays.bulkAdd(b.routineDays)
    await db.routineItems.bulkAdd(b.routineItems)
    await db.sessions.bulkAdd(b.sessions)
    await db.setLogs.bulkAdd(b.setLogs)
    await db.meta.put({ key: 'lastBackupAt', value: new Date().toISOString() })
  })
}

export async function markBackupDone(now: Date): Promise<void> {
  await meta.set('lastBackupAt', now.toISOString())
}

/** Hay que recordarlo si pasaron 7 días desde el último respaldo (o nunca hubo uno) y hubo sesiones terminadas después. */
export async function backupReminderDue(now: Date): Promise<boolean> {
  const lastBackupAt = await meta.get('lastBackupAt')
  const last = lastBackupAt === undefined ? undefined : new Date(lastBackupAt)
  if (last !== undefined && now.getTime() - last.getTime() < WEEK_MS) return false
  // las sesiones terminadas sin ninguna serie no cuentan: no hay nada que respaldar
  const withSets = new Set((await db.setLogs.orderBy('sessionId').uniqueKeys()) as string[])
  const finished = await db.sessions.where('finishedAt').aboveOrEqual('').toArray()
  return finished.some(s => withSets.has(s.id) && (last === undefined || new Date(s.finishedAt!) > last))
}

/** Cuántas rutinas, sesiones y series hay hoy en el teléfono (para avisar qué reemplazaría una restauración). */
export async function countData(): Promise<{ routines: number; sessions: number; sets: number }> {
  return db.transaction('r', [db.routines, db.sessions, db.setLogs], async () => ({
    routines: await db.routines.count(),
    sessions: await db.sessions.count(),
    sets: await db.setLogs.count(),
  }))
}
