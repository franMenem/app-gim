import { db as appDb, type GymDb } from './db'
import { createMetaRepo } from './dexie/meta'
import type { BackupV1 } from '../domain/backup'
import { CLOUD_META_KEYS, nextStamp, sawStamp, SYNCED_TABLES, trackDelete, trackPut } from './sync/track'

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/** Lee todas las tablas de la app en una sola transacción de lectura (una foto consistente). */
export async function exportBackup(db: GymDb = appDb): Promise<BackupV1> {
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
 * Reemplaza todos los datos (y `meta`, menos las claves de la nube) por los del respaldo, en una sola transacción:
 * si algo falla, no queda nada a medias. Restaurar cuenta como un cambio nuevo: lo que entra lleva una fecha nueva y
 * lo que desaparece se anota como borrado, así llega a los demás dispositivos. Lo pendiente de subir y las copias de
 * seguridad no se vacían. Después de importar, el último respaldo pasa a ser el momento de la importación.
 * Espera un respaldo ya validado con `validateBackup`.
 */
export async function importBackup(b: BackupV1, db: GymDb = appDb): Promise<void> {
  const cloudKeys: readonly string[] = CLOUD_META_KEYS
  await db.transaction('rw', db.tables, async () => {
    const metaKeys = (await db.meta.toCollection().primaryKeys()) as string[]
    await db.meta.bulkDelete(metaKeys.filter(key => !cloudKeys.includes(key)))
    // las fechas del archivo también son fechas vistas: la nueva tiene que quedar por encima
    for (const table of SYNCED_TABLES) for (const row of b[table]) await sawStamp(db, row.updatedAt)
    const stamp = await nextStamp(db)
    for (const table of SYNCED_TABLES) {
      const store = db.table<{ id: string; updatedAt: string }, string>(table)
      const rows = b[table].map(row => ({ ...row, updatedAt: stamp }))
      const kept = new Set(rows.map(row => row.id))
      const gone = (await store.toCollection().primaryKeys()).filter(id => !kept.has(id))
      await store.clear()
      await store.bulkAdd(rows)
      await trackDelete(db, table, gone.map(id => ({ id, updatedAt: stamp })))
      await trackPut(db, table, rows)
    }
    await db.meta.put({ key: 'lastBackupAt', value: new Date().toISOString() })
  })
}

export async function markBackupDone(now: Date, db: GymDb = appDb): Promise<void> {
  await createMetaRepo(db).set('lastBackupAt', now.toISOString())
}

/** Hay que recordarlo si pasaron 7 días desde el último respaldo (o nunca hubo uno) y hubo sesiones terminadas después. */
export async function backupReminderDue(now: Date, db: GymDb = appDb): Promise<boolean> {
  const lastBackupAt = await createMetaRepo(db).get('lastBackupAt')
  const last = lastBackupAt === undefined ? undefined : new Date(lastBackupAt)
  if (last !== undefined && now.getTime() - last.getTime() < WEEK_MS) return false
  // las sesiones terminadas sin ninguna serie no cuentan: no hay nada que respaldar
  const withSets = new Set((await db.setLogs.orderBy('sessionId').uniqueKeys()) as string[])
  const finished = await db.sessions.where('finishedAt').aboveOrEqual('').toArray()
  return finished.some(s => withSets.has(s.id) && (last === undefined || new Date(s.finishedAt!) > last))
}

/** Cuántas rutinas, sesiones y series hay hoy en el teléfono (para avisar qué reemplazaría una restauración). */
export async function countData(db: GymDb = appDb): Promise<{ routines: number; sessions: number; sets: number }> {
  return db.transaction('r', [db.routines, db.sessions, db.setLogs], async () => ({
    routines: await db.routines.count(),
    sessions: await db.sessions.count(),
    sets: await db.setLogs.count(),
  }))
}
