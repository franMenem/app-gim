/** Aplica en la base local lo que mandó el servidor y ordena los conflictos entre dispositivos. */
import type { GymDb } from '../db'
import type { Routine, Session, SetLog } from '../../domain/types'
import type { Change, Row } from './protocol'
import { nextStamp, sawStamp, SYNCED_TABLES, trackPut, type SyncedTable } from './track'

/** Una anotación que viajó en esta corrida. */
export type Flight = {
  /** El `token` con el que salió: si cambió, hubo una edición durante el envío. */
  token: string
  /** La respuesta a ese envío (o una posterior) trajo esta fila: eso es lo que quedó en el servidor. */
  seen?: boolean
  rejected?: string
}
export type Sent = Map<string, Flight> // por `${table}:${id}`

export type ApplyOptions = {
  sent?: Sent
  /** Si al aplicar ya no es esta la conexión (se desconectó en medio), no se toca nada. */
  connectedAt?: string
  /** El del servidor que respondió; se guarda junto con el cursor. */
  serverId?: string
}

type Known = Change & { table: SyncedTable }

export const changeId = (change: Change): string => (change.op === 'put' ? change.row.id : change.id)
export const changeKey = (change: Change): string => `${change.table}:${changeId(change)}`
const changeStamp = (change: Change): string => (change.op === 'put' ? change.row.updatedAt : change.updatedAt)

const time = (stamp: string | undefined): number => (stamp === undefined ? 0 : Date.parse(stamp) || 0)
/** Más nuevo primero según `field`; a igualdad, el `id` mayor. */
const newestFirst = <T extends { id: string }>(field: (row: T) => string | undefined) => (a: T, b: T) =>
  time(field(b)) - time(field(a)) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)

/**
 * Todo en una sola transacción, junto con el cursor: o queda aplicado entero o no queda nada y se vuelve a pedir.
 * Lo que se aplica no se anota; los arreglos de conflictos, sí.
 */
export async function applyRemote(db: GymDb, changes: Change[], cursor: number, options: ApplyOptions = {}): Promise<void> {
  const sent: Sent = options.sent ?? new Map()
  const tables = [...SYNCED_TABLES.map(t => db.table(t)), db.outbox, db.meta]
  await db.transaction('rw', tables, async () => {
    if (options.connectedAt !== undefined && (await db.meta.get('cloudConnectedAt'))?.value !== options.connectedAt) return

    const openBefore = await openSessionIds(db)
    const known = changes.filter((c): c is Known => (SYNCED_TABLES as readonly string[]).includes(c.table))
    const deletedSessions = new Map<string, Session>()

    let newest = ''
    for (const change of known) if (time(changeStamp(change)) > time(newest)) newest = changeStamp(change)
    if (newest !== '') await sawStamp(db, newest)

    for (const change of known) {
      const key = changeKey(change)
      const annotation = await db.outbox.get(key)
      if (annotation) {
        const flight = sent.get(key)
        // si ya viajó y el servidor contestó después de recibirla, ya no hay nada local que defender
        const answered = flight !== undefined && flight.token === annotation.token && flight.seen === true && flight.rejected === undefined
        if (!answered && time(annotation.updatedAt) > time(changeStamp(change))) continue
        await db.outbox.delete(key)
      }
      const table = db.table<Row, string>(change.table)
      if (change.table === 'sessions') {
        if (change.op === 'delete') {
          const local = await db.sessions.get(change.id)
          if (local) deletedSessions.set(change.id, local)
        } else deletedSessions.delete(change.row.id)
      }
      if (change.op === 'put') await table.put(change.row)
      else await table.delete(change.id)
    }

    // lo que viajó y no cambió mientras tanto deja de estar pendiente; lo rechazado queda apartado
    for (const [key, flight] of sent) {
      const annotation = await db.outbox.get(key)
      if (annotation?.token !== flight.token) continue
      if (flight.rejected === undefined) await db.outbox.delete(key)
      else await db.outbox.put({ ...annotation, blocked: flight.rejected })
    }

    await reviveSessionsWithSets(db, deletedSessions)
    await keepOneActiveRoutine(db)
    await keepOneOpenSession(db)

    if ((await openSessionIds(db)) !== openBefore) await db.meta.bulkDelete(['restEndAt', 'restFor'])
    await db.meta.put({ key: 'syncCursor', value: String(cursor) })
    if (options.serverId !== undefined) await db.meta.put({ key: 'serverId', value: options.serverId })
  })
}

async function openSessionIds(db: GymDb): Promise<string> {
  return (await db.sessions.filter(s => !s.finishedAt).primaryKeys()).sort().join()
}

/** Una sesión que llegó borrada pero con series acá vuelve: nunca quedan series sin sesión. */
async function reviveSessionsWithSets(db: GymDb, deleted: Map<string, Session>): Promise<void> {
  for (const session of deleted.values()) {
    if ((await db.setLogs.where('sessionId').equals(session.id).count()) === 0) continue
    const revived = { ...session, updatedAt: await nextStamp(db) }
    await db.sessions.put(revived)
    await trackPut(db, 'sessions', [revived])
  }
}

/*
 * Los dos arreglos que siguen son automáticos: su fecha es apenas posterior a la de la fila que corrigen, así
 * cualquier cambio real hecho en otro dispositivo (y todavía sin subir) les gana.
 */
async function fix<T extends Routine | Session>(db: GymDb, table: 'routines' | 'sessions', row: T, changes: Partial<T>): Promise<void> {
  const fixed = { ...row, ...changes, updatedAt: new Date(time(row.updatedAt) + 1).toISOString() }
  await db.table<T, string>(table).put(fixed)
  await sawStamp(db, fixed.updatedAt)
  await trackPut(db, table, [fixed])
}

/** Queda activa la última que se activó. `activatedAt` no se toca: de él salen la semana del plan y este orden. */
async function keepOneActiveRoutine(db: GymDb): Promise<void> {
  const routines = (await db.routines.toArray()).sort(newestFirst<Routine>(r => r.activatedAt))
  if (routines.length === 0) return
  const [, ...extra] = routines.filter(r => r.isActive)
  for (const routine of extra) await fix(db, 'routines', routine, { isActive: false })
  if (!routines.some(r => r.isActive)) await fix(db, 'routines', routines[0], { isActive: true })
}

/** Queda abierta la sesión empezada más tarde; las otras terminan con la hora de su última serie. */
async function keepOneOpenSession(db: GymDb): Promise<void> {
  const open = await db.sessions.filter(s => !s.finishedAt).toArray()
  const [, ...older] = open.sort(newestFirst<Session>(s => s.startedAt))
  for (const session of older) {
    const logs: SetLog[] = await db.setLogs.where('sessionId').equals(session.id).toArray()
    const last = logs.reduce<string | undefined>((max, l) => (max === undefined || time(l.doneAt) > time(max) ? l.doneAt : max), undefined)
    await fix(db, 'sessions', session, { finishedAt: last ?? session.startedAt })
  }
}
