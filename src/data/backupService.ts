import { db as appDb, findOpenSession, type GymDb } from './db'
import { readNotes } from './sync/outbox'
import { createMetaRepo } from './dexie/meta'
import type { BackupV1 } from '../domain/backup'
import { dietWritten } from '../domain/food/diet'
import { forgetLabReports, LAB_DRAFT_KEY } from './labs/local'
import { isKeptMetaKey, nextStamp, sawStamp, SYNCED_TABLES, trackDelete, trackPut, type SyncedTable } from './sync/track'

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/** El formato del archivo de respaldo, con las filas que se le pasen. */
export function backupOf(tables: Pick<BackupV1, SyncedTable>): BackupV1 {
  return { app: 'app-gimnasio', version: 1, exportedAt: new Date().toISOString(), ...tables }
}

/** Lee todas las tablas de la app en una sola transacción de lectura (una foto consistente). */
export async function exportBackup(db: GymDb = appDb): Promise<BackupV1> {
  return db.transaction('r', SYNCED_TABLES.map(t => db.table(t)), async () => backupOf({
    routines: await db.routines.toArray(),
    routineDays: await db.routineDays.toArray(),
    routineItems: await db.routineItems.toArray(),
    sessions: await db.sessions.toArray(),
    setLogs: await db.setLogs.toArray(),
    exerciseMaxes: await db.exerciseMaxes.toArray(),
    reminders: await db.reminders.toArray(),
    reminderLogs: await db.reminderLogs.toArray(),
    foodEntries: await db.foodEntries.toArray(),
    customFoods: await db.customFoods.toArray(),
    calorieGoals: await db.calorieGoals.toArray(),
    exerciseAliases: await db.exerciseAliases.toArray(),
    reminderPlans: await db.reminderPlans.toArray(),
    stockEvents: await db.stockEvents.toArray(),
    waterLogs: await db.waterLogs.toArray(),
    waterGoals: await db.waterGoals.toArray(),
    dietDays: await db.dietDays.toArray(),
    dietNotes: await db.dietNotes.toArray(),
    foodMarks: await db.foodMarks.toArray(),
    runs: await db.runs.toArray(),
    injuries: await db.injuries.toArray(),
    bodyWeights: await db.bodyWeights.toArray(),
    bodyweightExercises: await db.bodyweightExercises.toArray(),
    labReports: await db.labReports.toArray(),
  }))
}

/** No se puede restaurar con una sesión en curso: se perdería. */
export class OpenSessionError extends Error {
  constructor() {
    super('Hay una sesión abierta')
    this.name = 'OpenSessionError'
  }
}

/** Lo que hay que avisar de una restauración: si descartó una carga de análisis y cuántos análisis salteó. */
export type RestoreResult = { draftDiscarded: boolean; labsSkipped: number }

/**
 * Reemplaza todos los datos (y `meta`, menos las claves de la cuenta y las de un traspaso a medias) por los del respaldo,
 * en una sola transacción: si algo falla, no queda nada a medias. Las copias de seguridad no se vacían. Después de
 * importar, el último respaldo pasa a ser el momento de la importación. Espera un respaldo ya validado con
 * `validateBackup`.
 *
 * Una tabla que el respaldo no trae (es de antes de que existiera) no se toca: ni sus filas ni sus anotaciones.
 *
 * Con cuenta, restaurar cuenta como un cambio nuevo: lo que entra lleva una fecha nueva y lo que desaparece
 * se anota como borrado, así llega a los demás dispositivos.
 *
 * Sin cuenta solo cambia este dispositivo: cada fila conserva la fecha del archivo y nada se anota como borrado. Al
 * entrar se mezcla con lo de la cuenta (gana lo más nuevo y lo que falta vuelve): un respaldo viejo nunca pisa ni borra.
 *
 * Los análisis solo los guarda la cuenta dueña: sin `isOwner` los del archivo se saltean y los de acá quedan. Restaurar
 * siempre descarta la carga de análisis sin terminar.
 */
export async function importBackup(b: BackupV1, db: GymDb = appDb, { isOwner = false } = {}): Promise<RestoreResult> {
  return db.transaction('rw', db.tables, async () => {
    // se comprueba acá adentro: la sincronización pudo traer una mientras se confirmaba
    if (await findOpenSession(db)) throw new OpenSessionError()
    const connected = (await db.meta.get('cloudConnectedAt')) !== undefined
    const metaKeys = (await db.meta.toCollection().primaryKeys()) as string[]
    const draftDiscarded = metaKeys.includes(LAB_DRAFT_KEY)
    const labsSkipped = isOwner ? 0 : (b.labReports?.length ?? 0)
    await db.meta.bulkDelete(metaKeys.filter(key => !isKeptMetaKey(key)))
    // las fechas del archivo también son fechas vistas: los cambios siguientes tienen que quedar por encima
    const brought = SYNCED_TABLES.filter(table => b[table] !== undefined && (isOwner || table !== 'labReports'))
    for (const table of brought) for (const row of b[table]!) await sawStamp(db, row.updatedAt)
    const stamp = connected ? await nextStamp(db) : undefined
    const restored = new Set<string>()
    for (const table of brought) {
      const store = db.table<{ id: string; updatedAt: string }, string>(table)
      const found: Array<{ id: string; updatedAt: string }> = b[table]!
      const rows = stamp === undefined ? found : found.map(row => ({ ...row, updatedAt: stamp }))
      const kept = new Set(rows.map(row => row.id))
      const gone = (await store.toCollection().primaryKeys()).filter(id => !kept.has(id))
      await store.clear()
      await store.bulkAdd(rows)
      if (stamp !== undefined) await trackDelete(db, table, gone.map(id => ({ id, updatedAt: stamp })))
      await trackPut(db, table, rows)
      if (table === 'labReports') await forgetLabReports(db, new Set(gone))
      for (const id of kept) restored.add(`${table}:${id}`)
    }
    // sin cuenta, lo anotado de una fila que ya no está viajaría como borrado: se descarta
    if (!connected) {
      const gone = (await readNotes(db, brought)).filter(o => !restored.has(o.key)).map(o => o.key)
      await db.outbox.bulkDelete(gone)
    }
    await db.meta.put({ key: 'lastBackupAt', value: new Date().toISOString() })
    return { draftDiscarded, labsSkipped }
  })
}

export async function markBackupDone(now: Date, db: GymDb = appDb): Promise<void> {
  await createMetaRepo(db).set('lastBackupAt', now.toISOString())
}

/**
 * Hay que recordarlo si pasaron 7 días desde el último respaldo (o nunca hubo uno) y después hubo sesiones terminadas,
 * comida anotada (con o sin cantidad), agua anotada, carreras o cambios en las lesiones, el peso corporal o los análisis.
 * Con cuenta y sincronizado en la última semana, los datos ya están a salvo y no se recuerda.
 */
export async function backupReminderDue(now: Date, db: GymDb = appDb): Promise<boolean> {
  const meta = createMetaRepo(db)
  const lastSyncAt = await meta.get('lastSyncAt')
  if ((await meta.get('cloudConnectedAt')) !== undefined && lastSyncAt !== undefined && now.getTime() - Date.parse(lastSyncAt) < WEEK_MS) return false
  const lastBackupAt = await meta.get('lastBackupAt')
  const last = lastBackupAt === undefined ? undefined : new Date(lastBackupAt)
  if (last !== undefined && now.getTime() - last.getTime() < WEEK_MS) return false
  // las sesiones terminadas sin ninguna serie no cuentan: no hay nada que respaldar
  const withSets = new Set((await db.setLogs.orderBy('sessionId').uniqueKeys()) as string[])
  const finished = await db.sessions.where('finishedAt').aboveOrEqual('').toArray()
  if (finished.some(s => withSets.has(s.id) && (last === undefined || new Date(s.finishedAt!) > last))) return true
  // por cuándo se anotó, no por el día: se puede anotar en días anteriores
  if ((await db.runs.filter(r => last === undefined || new Date(r.createdAt) > last).limit(1).count()) > 0) return true
  if ((await db.foodEntries.filter(e => last === undefined || new Date(e.createdAt) > last).limit(1).count()) > 0) return true
  if ((await db.foodMarks.filter(m => last === undefined || new Date(m.createdAt) > last).limit(1).count()) > 0) return true
  if ((await db.waterLogs.filter(l => last === undefined || new Date(l.createdAt) > last).limit(1).count()) > 0) return true
  const changed = (row: { updatedAt: string }) => last === undefined || new Date(row.updatedAt) > last
  if ((await db.labReports.filter(changed).limit(1).count()) > 0) return true
  return (await db.injuries.filter(changed).limit(1).count()) > 0 || (await db.bodyWeights.filter(changed).limit(1).count()) > 0
}

export type DataCounts = { routines: number; sessions: number; sets: number; entries: number; /** Avisos y tomas. */ reminders: number; /** Vasos, botellas, objetivos y tamaños. */ water: number; injuries: number; weights: number; /** Dieta, pautas y anotados sin cantidad; falta si no hay. */ diet?: number; /** Falta si no hay. */ runs?: number; /** Análisis; falta si no hay. */ labs?: number }

/** Cuánto hay hoy en el teléfono (lo que reemplazaría una restauración). */
export async function countData(db: GymDb = appDb): Promise<DataCounts> {
  return db.transaction('r', [db.routines, db.sessions, db.setLogs, db.foodEntries, db.reminders, db.reminderLogs, db.waterLogs, db.waterGoals, db.dietDays, db.dietNotes, db.foodMarks, db.runs, db.injuries, db.bodyWeights, db.labReports], async () => {
    const diet = dietWritten(await db.dietDays.toArray(), await db.dietNotes.toArray()) + (await db.foodMarks.count())
    const runs = await db.runs.count()
    const labs = await db.labReports.count()
    return {
      routines: await db.routines.count(),
      sessions: await db.sessions.count(),
      sets: await db.setLogs.count(),
      entries: await db.foodEntries.count(),
      reminders: (await db.reminders.count()) + (await db.reminderLogs.count()),
      water: (await db.waterLogs.count()) + (await db.waterGoals.count()),
      injuries: await db.injuries.count(),
      weights: await db.bodyWeights.count(),
      ...(diet > 0 && { diet }),
      ...(runs > 0 && { runs }),
      ...(labs > 0 && { labs }),
    }
  })
}
