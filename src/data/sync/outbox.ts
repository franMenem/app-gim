/**
 * Las lecturas de `outbox`. En WebKit se vio que una anotación queda con su clave y sin valor: se lee `undefined`, y
 * seguía así al recargar. El cambio sigue sin subir y la clave dice tabla e id, así que se arma de nuevo desde la fila.
 * La anotación no se toca: la reemplaza el próximo cambio de la fila y se borra cuando sube.
 */
import type { GymDb } from '../db'
import { SYNCED_TABLES, type OutboxRow, type SyncedTable } from './track'

/** `tableName:id`; el id puede traer más `:`. */
const tableOf = (key: string) => key.slice(0, key.indexOf(':')) as SyncedTable
const exists = async (db: GymDb, table: string, key: string) => (await db.table(table).where(':id').equals(key).count()) > 0

/**
 * `undefined` si de esa clave no se puede armar nada: no es de una tabla que se sincronice, o la fila también está sin
 * valor (mandarla como borrado la perdería).
 */
async function rebuild(db: GymDb, key: string): Promise<OutboxRow | undefined> {
  const table = tableOf(key)
  if (!SYNCED_TABLES.includes(table)) return undefined
  const id = key.slice(table.length + 1)
  const row = await db.table<{ updatedAt: string }, string>(table).get(id)
  if (!row && (await exists(db, table, id))) return undefined
  // sin fila es un borrado; la fecha que tenía se perdió y vale la más nueva que este dispositivo vio
  const updatedAt = row?.updatedAt ?? (await db.meta.get('lastStamp'))?.value ?? new Date().toISOString()
  // el `token` sale de los datos: dos lecturas seguidas tienen que dar el mismo
  return { key, table, id, op: row ? 'put' : 'delete', updatedAt, queuedAt: updatedAt, token: `rearmada:${row?.updatedAt ?? 'borrada'}` }
}

/** La anotación de una clave, si hay. */
export async function readNote(db: GymDb, key: string): Promise<OutboxRow | undefined> {
  const note = await db.outbox.get(key)
  return note ?? ((await exists(db, 'outbox', key)) ? rebuild(db, key) : undefined)
}

/** Todo lo pendiente; con `tables`, solo lo de esas (dentro de una transacción tienen que estar incluidas, y `meta`). */
export async function readNotes(db: GymDb, tables?: readonly SyncedTable[]): Promise<OutboxRow[]> {
  const wanted = (key: string) => !tables || tables.includes(tableOf(key))
  const all: Array<OutboxRow | undefined> = await db.outbox.toArray()
  if (all.every((note) => note !== undefined)) return (all as OutboxRow[]).filter((note) => wanted(note.key))
  const keys = ((await db.outbox.toCollection().primaryKeys()) as string[]).filter(wanted)
  const notes = await db.outbox.bulkGet(keys)
  const found: OutboxRow[] = []
  for (const [i, key] of keys.entries()) {
    const note = notes[i] ?? (await rebuild(db, key))
    if (note) found.push(note)
  }
  return found
}
