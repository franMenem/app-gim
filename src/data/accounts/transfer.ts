/**
 * Traspaso de los datos de una base del dispositivo (el espacio sin cuenta, o la base de una cuenta que se creó de
 * nuevo) a la base de una cuenta. No decide cuándo correr. Los pasos van en este orden: `reserve` en el origen,
 * `copyInto` al destino, activar la cuenta y `finishTransfer`. Si `copyInto` falla, va
 * `restoreReserve` con lo que devolvió `reserve`.
 *
 * Origen y destino son bases distintas, sin transacción común: la app se puede cerrar entre dos pasos. Por eso el
 * origen anota qué filas son de quién (`transfer:<cuenta>`) y el destino de dónde vinieron (`transferFrom`). Se puede
 * repetir cualquier paso.
 */
import { readNotes } from '../sync/outbox'
import { backupOf, OpenSessionError } from '../backupService'
import { findOpenSession, type GymDb } from '../db'
import type { BackupV1 } from '../../domain/backup'
import { dietWritten } from '../../domain/food/diet'
import type { DietDay, DietNote } from '../../domain/types'
import { forgetLabReports } from '../labs/local'
import { settleConflicts } from '../sync/apply'
import type { Row } from '../sync/protocol'
import { nextStamp, sawStamp, SYNCED_TABLES, TRANSFER_FROM, TRANSFER_PREFIX, trackPut, type SyncedTable } from '../sync/track'

/** `diet`: hay una dieta o pautas; `marks`: anotados sin calorías; `runs`: carreras; `profile`: lesiones, pesos y marcas; `labs`: análisis. Faltan si no hay. */
type Counts = { routines: number; sessions: number; sets: number; diet?: boolean; marks?: number; runs?: number; profile?: number; labs?: number }
/** `reserved`: hay un traspaso a medias para esta cuenta. `free`: lo que no reservó nadie. */
export type Offer = { reserved: boolean; free: Counts | null }
/** `at` identifica esta versión de la lista: cambia con ella. */
export type Reserve = { at: string; rows: Array<[SyncedTable, string, string]> } // tabla, id, updatedAt

type From = { name: string; at: string }
type Rows = Record<SyncedTable, Row[]>

const reserveKey = (accountId: string) => `${TRANSFER_PREFIX}${accountId}`
const rowKey = (table: SyncedTable, id: string) => `${table}:${id}`
const synced = (db: GymDb) => SYNCED_TABLES.map(t => db.table<Row, string>(t))

async function readReserve(db: GymDb, accountId: string): Promise<Reserve | undefined> {
  const stored = await db.meta.get(reserveKey(accountId))
  return stored && (JSON.parse(stored.value) as Reserve)
}

/** De qué fila cuelga cada una: va de la rutina hacia abajo, así la cadena se resuelve de una pasada. */
const HANGS_FROM = [
  ['routineDays', 'routines', 'routineId'],
  ['routineItems', 'routineDays', 'dayId'],
  ['setLogs', 'sessions', 'sessionId'],
  ['reminderLogs', 'reminders', 'reminderId'],
  ['reminderPlans', 'reminders', 'id'],
  ['stockEvents', 'reminders', 'reminderId'],
] as const

/**
 * De qué cuenta es cada fila tomada: la que figura en una reserva es de esa, y la que no figura pero cuelga de una
 * tomada (cargada después) es de la misma. Una sesión no cuelga de su rutina. Va dentro de una transacción.
 */
async function takenRows(db: GymDb): Promise<Map<string, string>> {
  const owners = new Map<string, string>()
  for (const { key, value } of await db.meta.where('key').startsWith(TRANSFER_PREFIX).toArray()) {
    const accountId = key.slice(TRANSFER_PREFIX.length)
    for (const [table, id] of (JSON.parse(value) as Reserve).rows) owners.set(rowKey(table, id), accountId)
  }
  for (const [table, parent, field] of HANGS_FROM) {
    for (const row of await db.table<Row & Record<string, unknown>, string>(table).toArray()) {
      const owner = owners.get(rowKey(parent, row[field] as string))
      if (owner !== undefined && !owners.has(rowKey(table, row.id))) owners.set(rowKey(table, row.id), owner)
    }
  }
  return owners
}

export async function offerFor(source: GymDb, accountId: string, isOwner = false): Promise<Offer> {
  return source.transaction('r', [...synced(source), source.meta], async () => {
    const taken = await takenRows(source)
    const count = async (table: SyncedTable) =>
      ((await source.table(table).toCollection().primaryKeys()) as string[]).filter(id => !taken.has(rowKey(table, id))).length
    const loose = async <T extends { id: string }>(table: 'dietDays' | 'dietNotes') =>
      ((await source.table(table).toArray()) as T[]).filter(row => !taken.has(rowKey(table, row.id)))
    const diet = dietWritten(await loose<DietDay>('dietDays'), await loose<DietNote>('dietNotes'))
    const marks = await count('foodMarks')
    const runs = await count('runs')
    const profile = await count('injuries') + await count('bodyWeights') + await count('bodyweightExercises')
    // los análisis solo pasan a la cuenta dueña
    const labs = isOwner ? await count('labReports') : 0
    const free: Counts = {
      routines: await count('routines'), sessions: await count('sessions'), sets: await count('setLogs'),
      ...(diet > 0 && { diet: true as const }), ...(marks > 0 && { marks }), ...(runs > 0 && { runs }), ...(profile > 0 && { profile }), ...(labs > 0 && { labs }),
    }
    return {
      reserved: (await source.meta.get(reserveKey(accountId))) !== undefined,
      free: free.routines + free.sessions + free.sets + diet + marks + runs + profile + labs > 0 ? free : null,
    }
  })
}

/**
 * Paso 1. La reserva solo crece: se queda con todo lo que ya tenía (con las fechas de ahora), le suma lo que cuelga de
 * eso y, con `own+free`, lo que no tomó nadie. Devuelve la anterior. Los análisis solo entran en la de la cuenta dueña:
 * a otra no se llevan, no se copian ni se borran del origen.
 */
export async function reserve(source: GymDb, accountId: string, what: 'own' | 'own+free', isOwner = false): Promise<Reserve | undefined> {
  return source.transaction('rw', [...synced(source), source.meta], async () => {
    // acá adentro: la sesión se pudo haber abierto mientras se preguntaba
    if (await findOpenSession(source)) throw new OpenSessionError()
    const previous = await readReserve(source, accountId)
    const rows: Reserve['rows'] = [...(previous?.rows ?? [])]
    for (const table of SYNCED_TABLES) {
      const own = rows.flatMap((row, i) => (row[0] === table ? [i] : []))
      const found = await source.table<Row, string>(table).bulkGet(own.map(i => rows[i][1]))
      // la que ya no está conserva su lugar y su fecha: puede volver al restaurar un respaldo
      own.forEach((i, n) => {
        const now = found[n]
        if (now) rows[i] = [table, now.id, now.updatedAt]
      })
    }
    const taken = await takenRows(source)
    const listed = new Set(rows.map(([table, id]) => rowKey(table, id)))
    for (const table of SYNCED_TABLES) {
      if (table === 'labReports' && !isOwner) continue
      for (const row of await source.table<Row, string>(table).toArray()) {
        const key = rowKey(table, row.id)
        const owner = taken.get(key)
        const joins = owner === accountId || (owner === undefined && what === 'own+free')
        if (joins && !listed.has(key)) rows.push([table, row.id, row.updatedAt])
      }
    }
    if (rows.length > 0 && JSON.stringify(rows) !== JSON.stringify(previous?.rows)) {
      // `nextStamp` no repite nunca, ni en el mismo milisegundo ni después de borrar una reserva
      const next: Reserve = { at: await nextStamp(source), rows }
      await source.meta.put({ key: reserveKey(accountId), value: JSON.stringify(next) })
    }
    return previous
  })
}

/** Las filas reservadas que hoy existen en el origen. */
async function reservedRows(source: GymDb, reserved: Reserve): Promise<Rows> {
  const entries = []
  for (const table of SYNCED_TABLES) {
    const ids = reserved.rows.filter(([t]) => t === table).map(([, id]) => id)
    const found = await source.table<Row, string>(table).bulkGet(ids)
    entries.push([table, found.filter(row => row !== undefined)] as const)
  }
  return Object.fromEntries(entries) as Rows
}

/** Escribe y anota las filas que le ganan a lo que hay en el destino; a igualdad queda lo del destino. */
async function merge(target: GymDb, table: SyncedTable, rows: Row[]): Promise<void> {
  const store = target.table<Row, string>(table)
  const local = await store.bulkGet(rows.map(r => r.id))
  const notes = new Map((await readNotes(target, [table])).map(note => [note.id, note]))
  const wins = rows.filter((row, i) => {
    const note = notes.get(row.id)
    const kept = local[i]?.updatedAt ?? (note?.op === 'delete' ? note.updatedAt : undefined)
    return kept === undefined || Date.parse(row.updatedAt) > Date.parse(kept)
  })
  await store.bulkPut(wins)
  await trackPut(target, table, wins)
}

/** Paso 2. Todo en una sola transacción del destino: o queda entero o no queda nada. */
export async function copyInto(source: GymDb, target: GymDb, accountId: string): Promise<void> {
  // el origen se lee antes: adentro de la transacción del destino no se puede esperar a otra base
  const read = await source.transaction('r', [...synced(source), source.meta], async () => {
    const reserved = await readReserve(source, accountId)
    return reserved && { at: reserved.at, rows: await reservedRows(source, reserved) }
  })
  if (!read) return
  const { at, rows } = read
  const backup = backupOf(rows as unknown as Pick<BackupV1, SyncedTable>) // en la base `Row` son las filas enteras
  // con la tabla vacía, restaurar la copia borraría los análisis que haya en ese momento
  if (backup.labReports?.length === 0) delete backup.labReports
  const snapshot = { id: `traspaso:${at}`, createdAt: backup.exportedAt, json: JSON.stringify(backup) }
  const from: From = { name: source.name, at }
  const newest = SYNCED_TABLES.flatMap(t => rows[t]).reduce((max, r) => Math.max(max, Date.parse(r.updatedAt)), 0)

  await target.transaction('rw', [...synced(target), target.outbox, target.meta, target.snapshots], async () => {
    if (!(await target.snapshots.get(snapshot.id))) await target.snapshots.add(snapshot)
    for (const table of SYNCED_TABLES) await merge(target, table, rows[table])
    await sawStamp(target, new Date(newest).toISOString())
    await settleConflicts(target)
    await target.meta.put({ key: TRANSFER_FROM, value: JSON.stringify(from) })
  })
}

/** Si falló el paso 2: la reserva vuelve a ser la de antes (nunca suelta lo que ya pudo haber llegado a la cuenta). */
export async function restoreReserve(source: GymDb, accountId: string, previous: Reserve | undefined): Promise<void> {
  if (previous) await source.meta.put({ key: reserveKey(accountId), value: JSON.stringify(previous) })
  else await source.meta.delete(reserveKey(accountId))
}

/** Borra las filas reservadas que no cambiaron y la reserva. Con `onlyAt`, solo si la reserva es esa. */
async function clearReserved(source: GymDb, accountId: string, onlyAt?: string): Promise<void> {
  await source.transaction('rw', [...synced(source), source.outbox, source.meta, source.snapshots], async () => {
    const reserved = await readReserve(source, accountId)
    if (!reserved || (onlyAt !== undefined && reserved.at !== onlyAt)) return
    const stamps = new Map(reserved.rows.map(([table, id, updatedAt]) => [rowKey(table, id), updatedAt]))
    const rows = await reservedRows(source, reserved)
    for (const table of SYNCED_TABLES) {
      const gone = rows[table].filter(r => r.updatedAt === stamps.get(rowKey(table, r.id))).map(r => r.id)
      const store = source.table<Row, string>(table)
      // lo normal es que se vaya la tabla entera: vaciarla de una es mucho más rápido que fila por fila con índices
      if (gone.length === (await store.count())) await store.clear()
      else await store.bulkDelete(gone)
      await source.outbox.bulkDelete(gone.map(id => rowKey(table, id)))
      // en una copia del origen quedarían donde borrar el análisis ya no llega
      if (table === 'labReports') await forgetLabReports(source, new Set(gone))
    }
    await source.meta.delete(reserveKey(accountId))
  })
}

/**
 * Paso 4, al activar la cuenta y al arrancar en su base: si quedó sin vaciar el origen, se vacía. Si la reserva cambió después de la
 * copia tiene filas que no llegaron, así que no se toca: se copian al volver a entrar.
 */
export async function finishTransfer(db: GymDb, accountId: string, openDb: (name: string) => GymDb): Promise<void> {
  const stored = await db.meta.get(TRANSFER_FROM)
  if (!stored) return
  const { name, at } = JSON.parse(stored.value) as From
  const source = openDb(name)
  try {
    await clearReserved(source, accountId, at)
  } finally {
    source.close()
  }
  await db.meta.delete(TRANSFER_FROM)
}
