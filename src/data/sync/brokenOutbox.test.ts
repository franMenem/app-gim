/**
 * En WebKit se vio que una anotación de `outbox` queda con su clave y sin valor: se lee `undefined`. El cambio sigue sin
 * subir y la clave dice tabla e id, así que se arma de nuevo desde la fila.
 */
import type { DBCore, DBCoreCursor } from 'dexie'
import { beforeEach, describe, expect, test } from 'vitest'
import { backupReminderDue, exportBackup, importBackup } from '../backupService'
import { applyRemote } from './apply'
import { syncNow } from './engine'
import { createFakeServer } from './fakeServer'
import { readNotes } from './outbox'
import { clearDevice, connect, createDevice, disconnect, startWorkout, type Device } from './testDevices'
import { retryAfterUpdate } from './cloud'
import { SYNCED_TABLES, trackDelete, trackPut } from './track'

let broken = new Set<string>()
let server: ReturnType<typeof createFakeServer>
let phone: Device
let other: Device

/** Hace que esas claves de `outbox` se lean sin valor, como en WebKit: por clave, en lista y con cursor. */
function breakOutbox(device: Device) {
  device.db.close()
  device.db.use({
    stack: 'dbcore',
    name: 'sin-valor',
    create: (core: DBCore): DBCore => ({
      ...core,
      table(name) {
        const table = core.table(name)
        if (name !== 'outbox') return table
        const hide = <T extends { key?: string }>(value: T) => (value && broken.has(value.key!) ? undefined : value)
        return {
          ...table,
          get: async (req) => hide(await table.get(req)),
          getMany: async (req) => (await table.getMany(req)).map(hide),
          query: async (req) => {
            const found = await table.query(req)
            return req.values ? { ...found, result: found.result.map(hide) } : found
          },
          openCursor: async (req) => {
            const cursor = await table.openCursor(req)
            if (!cursor || !req.values) return cursor
            return Object.create(cursor, { value: { get: () => (broken.has(cursor.primaryKey as string) ? undefined : cursor.value) } }) as DBCoreCursor
          },
          // una escritura encima repara la fila
          mutate: (req) => {
            if (req.type === 'put' || req.type === 'add') for (const value of req.values) broken.delete((value as { key: string }).key)
            return table.mutate(req)
          },
        }
      },
    }),
  })
}

beforeEach(async () => {
  broken = new Set()
  server = createFakeServer()
  phone = createDevice('roto', server)
  other = createDevice('sano', server)
  for (const device of [phone, other]) {
    await clearDevice(device)
    await connect(device)
  }
  breakOutbox(phone)
  await phone.db.open()
})

/** Una sesión terminada sin subir, con su anotación rota. */
async function brokenSession() {
  const { session } = await startWorkout(phone)
  await phone.sessions.finish(session.id, { notes: 'sin subir' })
  broken.add(`sessions:${session.id}`)
  return session
}

describe('una anotación sin valor', () => {
  test('se lee como pendiente, armada desde la fila', async () => {
    const session = await brokenSession()
    const notes = await readNotes(phone.db)
    expect(notes.every(Boolean)).toBe(true)
    expect(notes.find((n) => n.key === `sessions:${session.id}`)).toMatchObject({ table: 'sessions', id: session.id, op: 'put' })
  })

  test('el cambio sube igual y la anotación se va', async () => {
    const session = await brokenSession()
    expect(await syncNow(phone.db, phone.api)).toBe('ok')
    expect(await phone.db.outbox.count()).toBe(0)
    expect(await syncNow(other.db, other.api)).toBe('ok')
    expect(await other.db.sessions.get(session.id)).toMatchObject({ notes: 'sin subir' })
  })

  test('algo del servidor más viejo no le pisa el cambio local', async () => {
    const session = await brokenSession()
    const local = (await phone.db.sessions.get(session.id))!
    const older = { ...local, notes: 'del otro', updatedAt: '2020-01-01T00:00:00.000Z' }
    await applyRemote(phone.db, [{ table: 'sessions', op: 'put', row: older }], 7)
    expect((await phone.db.sessions.get(session.id))!.notes).toBe('sin subir')
    expect(await readNotes(phone.db)).toContainEqual(expect.objectContaining({ key: `sessions:${session.id}` }))
  })

  test('un borrado roto sigue siendo un borrado', async () => {
    const { session } = await startWorkout(phone)
    await syncNow(phone.db, phone.api)
    await phone.sessions.discard(session.id)
    broken.add(`sessions:${session.id}`)
    await syncNow(phone.db, phone.api)
    await syncNow(other.db, other.api)
    expect(await other.db.sessions.get(session.id)).toBeUndefined()
  })

  test('el recordatorio, el respaldo y volver a conectar no fallan', async () => {
    await disconnect(phone)
    await brokenSession()
    await expect(backupReminderDue(new Date(), phone.db)).resolves.toBeTypeOf('boolean')
    await expect(retryAfterUpdate(phone.db, '2')).resolves.toBeUndefined()
    await expect(importBackup(await exportBackup(phone.db), phone.db)).resolves.toEqual({ draftDiscarded: false, labsSkipped: 0 })
    expect((await readNotes(phone.db)).every(Boolean)).toBe(true)
  })
})

test('rearma la anotación de cualquier tabla que se sincronice, guardada o borrada', async () => {
  const updatedAt = '2026-12-01T12:00:00.000Z'
  await phone.db.outbox.clear()
  for (const table of SYNCED_TABLES) {
    await phone.db.table(table).put({ id: 'fila:1', updatedAt })
    await trackPut(phone.db, table, [{ id: 'fila:1', updatedAt }])
    await trackDelete(phone.db, table, [{ id: 'otra', updatedAt }])
    broken.add(`${table}:fila:1`).add(`${table}:otra`)
  }

  const notes = await readNotes(phone.db)

  expect(notes.map((n) => `${n.key} ${n.op}`).sort())
    .toEqual(SYNCED_TABLES.flatMap((t) => [`${t}:fila:1 put`, `${t}:otra delete`]).sort())
})
