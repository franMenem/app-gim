/**
 * Anotación de los cambios locales, para sincronizarlos después.
 *
 * Todas estas funciones leen y escriben `outbox` y `meta`, así que se llaman DENTRO de la transacción que escribe
 * el dato: si algo falla, no queda ni el dato ni la anotación. Las fechas que salen de acá son solo para `updatedAt`
 * y las anotaciones; las horas de los hechos (`startedAt`, `finishedAt`, etc.) usan el reloj real, porque
 * `nextStamp` puede ir adelantado.
 */
import type { Transaction } from 'dexie'
import type { GymDb } from '../db'
import { newId } from '../../lib/id'

export const SYNCED_TABLES = [
  'routines', 'routineDays', 'routineItems', 'sessions', 'setLogs', 'exerciseMaxes', 'reminders', 'reminderLogs',
  'foodEntries', 'customFoods', 'calorieGoals', 'exerciseAliases',
  'reminderPlans', 'stockEvents',
  'waterLogs', 'waterGoals',
  'injuries', 'bodyWeights', 'bodyweightExercises',
  'dietDays', 'dietNotes', 'foodMarks',
  'runs',
  'labReports',
] as const
export type SyncedTable = (typeof SYNCED_TABLES)[number]

export type OutboxRow = {
  key: string /* `${table}:${id}` */; table: SyncedTable; id: string; op: 'put' | 'delete'
  updatedAt: string; queuedAt: string /* hora real; se conserva al anotar de nuevo */; token: string /* newId() en cada anotación */; blocked?: string
}
export type SnapshotRow = { id: string; createdAt: string; json: string }

/** Con esto empiezan las claves de todos los cursores, también los de versiones anteriores de la app. */
export const CURSOR_PREFIX = 'syncCursor'
/**
 * Dónde se guarda hasta dónde se bajó. La clave lleva las tablas que se sincronizan: una app que conocía menos ignora
 * las filas del resto pero avanza su cursor, y puede seguir escribiéndolo (una página vieja abierta) después de
 * actualizar. Así ese cursor no se usa nunca y, al sumar una tabla, se vuelve a bajar todo una vez.
 */
const VERSION_SUFFIX = [...SYNCED_TABLES].sort().join()
export const CURSOR_KEY = `${CURSOR_PREFIX}:${VERSION_SUFFIX}`

/**
 * Con esto empiezan las marcas de servidor. Sola es la que compartían las versiones anteriores: ya no se escribe,
 * y solo la lee la consulta de cursores viejos (`showOldCursors`).
 */
export const SERVER_PREFIX = 'serverId'
/**
 * El servidor contra el que vale `CURSOR_KEY`: lleva las mismas tablas. Si falta (primera corrida de esta versión) no
 * se sabe qué tiene el servidor y se vuelve a subir y bajar todo; sumar una tabla no pide nada más.
 */
export const SERVER_KEY = `${SERVER_PREFIX}:${VERSION_SUFFIX}`

/** Claves de `meta` que pertenecen a la sincronización. */
export const CLOUD_META_KEYS = ['cloudConnectedAt', CURSOR_KEY, 'lastSyncAt', 'syncProblem', 'lastStamp', SERVER_PREFIX, SERVER_KEY] as const

/** Traspaso entre bases (ver `accounts/transfer.ts`): la reserva de cada cuenta en el origen, y el origen en el destino. */
export const TRANSFER_PREFIX = 'transfer:'
export const TRANSFER_FROM = 'transferFrom'

/** Claves de `meta` que restaurar un respaldo no toca: las de la nube y las de un traspaso a medias. */
export const isKeptMetaKey = (key: string): boolean =>
  (CLOUD_META_KEYS as readonly string[]).includes(key) || key === TRANSFER_FROM || key.startsWith(TRANSFER_PREFIX)

const LAST_STAMP = 'lastStamp'
const STEP_MS = 2

type Stamped = { id: string; updatedAt: string }

async function lastStampMs(db: GymDb): Promise<number> {
  const stored = await db.meta.get(LAST_STAMP)
  const ms = stored === undefined ? NaN : Date.parse(stored.value)
  return Number.isNaN(ms) ? 0 : ms
}

/**
 * Una fecha posterior a toda fecha que este dispositivo haya visto, aunque su reloj atrase. El margen es de 2 ms y no
 * de 1 porque los arreglos automáticos de `apply.ts` usan la fecha de la fila + 1 ms: un cambio real tiene que
 * ganarles, y con la misma fecha el servidor se queda con el primero que llega.
 */
export async function nextStamp(db: GymDb): Promise<string> {
  const stamp = new Date(Math.max(Date.now(), (await lastStampMs(db)) + STEP_MS)).toISOString()
  await db.meta.put({ key: LAST_STAMP, value: stamp })
  return stamp
}

/** Registra una fecha recibida, para que los cambios siguientes queden por encima. */
export async function sawStamp(db: GymDb, updatedAt: string): Promise<void> {
  const seen = Date.parse(updatedAt)
  if (seen > (await lastStampMs(db))) await db.meta.put({ key: LAST_STAMP, value: new Date(seen).toISOString() })
}

const keyOf = (table: SyncedTable, id: string) => `${table}:${id}`

const entry = (table: SyncedTable, row: Stamped, op: OutboxRow['op'], queuedAt: string): OutboxRow =>
  ({ key: keyOf(table, row.id), table, id: row.id, op, updatedAt: row.updatedAt, queuedAt, token: newId() })

/** Una sola anotación por fila: la nueva pisa la anterior (y con eso destraba una rechazada). */
async function annotate(db: GymDb, table: SyncedTable, rows: Stamped[], op: OutboxRow['op']): Promise<void> {
  if (rows.length === 0) return
  const existing = await db.outbox.bulkGet(rows.map(r => keyOf(table, r.id)))
  const now = new Date().toISOString()
  await db.outbox.bulkPut(rows.map((row, i) => entry(table, row, op, existing[i]?.queuedAt ?? now)))
}

export function trackPut(db: GymDb, table: SyncedTable, rows: Stamped[]): Promise<void> {
  return annotate(db, table, rows, 'put')
}

/** `updatedAt` de cada fila es la fecha del borrado, no la que tenía guardada. */
export function trackDelete(db: GymDb, table: SyncedTable, rows: Stamped[]): Promise<void> {
  return annotate(db, table, rows, 'delete')
}

/** Anota como `put` las filas de `table` sin anotación. Las pendientes, borradas o apartadas quedan como están. */
export async function trackUntracked(db: GymDb, table: SyncedTable): Promise<void> {
  const queued = new Set(await db.outbox.where('key').startsWith(`${table}:`).primaryKeys())
  const store = db.table<Stamped, string>(table)
  const missing = (await store.toCollection().primaryKeys()).filter(id => !queued.has(keyOf(table, id)))
  if (missing.length > 0) await trackPut(db, table, (await store.bulkGet(missing)) as Stamped[])
}

/** El identificador de una serie sale de lo que es: tildarla en dos dispositivos da un solo registro. */
export function setLogId(sessionId: string, itemId: string, setNumber: number): string {
  return `${sessionId}:${itemId}:${setNumber}`
}

/** Las que existen en la versión 2: las que se sumaron después todavía no están cuando corre su actualización. */
const V2_TABLES = ['routines', 'routineDays', 'routineItems', 'sessions', 'setLogs'] as const

/**
 * Actualización a la versión 2: anota como `put` todo lo que ya estaba guardado y deja `lastStamp` en la fecha más
 * alta. Corre dentro de la transacción de actualización: si falla, la base queda como estaba en la versión 1.
 */
export async function annotateExisting(tx: Transaction): Promise<void> {
  const now = new Date().toISOString()
  let newest = 0
  for (const table of V2_TABLES) {
    const rows: Stamped[] = await tx.table(table).toArray()
    for (const row of rows) newest = Math.max(newest, Date.parse(row.updatedAt) || 0)
    await tx.table('outbox').bulkPut(rows.map(row => entry(table, row, 'put', now)))
  }
  if (newest > 0) await tx.table('meta').put({ key: LAST_STAMP, value: new Date(newest).toISOString() })
}
