/**
 * The reads of `outbox`. In WebKit a record was seen left with its key and no value: it reads as `undefined`, and it
 * stayed that way on reload. The change is still not uploaded and the key says table and id, so it is rebuilt from the
 * row. The record is not touched: the row's next change replaces it and it is deleted when it uploads.
 */
import type { GymDb } from '../db'
import { SYNCED_TABLES, type OutboxRow, type SyncedTable } from './track'

/** `tableName:id`; the id may carry more `:`. */
const tableOf = (key: string) => key.slice(0, key.indexOf(':')) as SyncedTable
const exists = async (db: GymDb, table: string, key: string) => (await db.table(table).where(':id').equals(key).count()) > 0

/**
 * `undefined` if nothing can be built from that key: it is not of a synced table, or the row also has no
 * value (sending it as a deletion would lose it).
 */
async function rebuild(db: GymDb, key: string): Promise<OutboxRow | undefined> {
  const table = tableOf(key)
  if (!SYNCED_TABLES.includes(table)) return undefined
  const id = key.slice(table.length + 1)
  const row = await db.table<{ updatedAt: string }, string>(table).get(id)
  if (!row && (await exists(db, table, id))) return undefined
  // without a row it is a deletion; the date it had was lost and the newest one this device saw counts
  const updatedAt = row?.updatedAt ?? (await db.meta.get('lastStamp'))?.value ?? new Date().toISOString()
  // the `token` comes from the data: two reads in a row have to give the same one
  return { key, table, id, op: row ? 'put' : 'delete', updatedAt, queuedAt: updatedAt, token: `rearmada:${row?.updatedAt ?? 'borrada'}` }
}

/** A key's record, if any. */
export async function readNote(db: GymDb, key: string): Promise<OutboxRow | undefined> {
  const note = await db.outbox.get(key)
  return note ?? ((await exists(db, 'outbox', key)) ? rebuild(db, key) : undefined)
}

/**
 * Everything pending; with `tables`, only that of those (inside a transaction they have to be included, and `meta`).
 */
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
