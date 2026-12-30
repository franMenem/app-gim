/** Aplica en la base local lo que mandó el servidor y ordena los conflictos entre dispositivos. */
import { findOpenSession, type GymDb } from '../db'
import { readRoutineWeek } from '../dexie/week'
import { forgetRemoteLabDeletes } from '../labs/local'
import type { Routine, RoutineDay, RoutineItem, Session, SetLog } from '../../domain/types'
import { readNote } from './outbox'
import type { Change, Row } from './protocol'
import { CURSOR_KEY, sawStamp, SERVER_KEY, SYNCED_TABLES, trackPut, type SyncedTable } from './track'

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

/**
 * Las filas de rutinas que este lote borró de acá, como estaban y con `updatedAt` = la fecha del borrado: por si
 * alguna sigue en uso.
 */
type Removed = { routines: Map<string, Routine>; routineDays: Map<string, RoutineDay>; routineItems: Map<string, RoutineItem> }

const isRoutineTable = (table: SyncedTable): table is keyof Removed =>
  table === 'routines' || table === 'routineDays' || table === 'routineItems'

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
  const tables = [...SYNCED_TABLES.map(t => db.table(t)), db.outbox, db.meta, db.snapshots]
  await db.transaction('rw', tables, async () => {
    if (options.connectedAt !== undefined && (await db.meta.get('cloudConnectedAt'))?.value !== options.connectedAt) return

    const openBefore = await openSessionIds(db)
    const known = changes.filter((c): c is Known => (SYNCED_TABLES as readonly string[]).includes(c.table))
    const deletedSessions = new Map<string, Session>()
    const removed: Removed = { routines: new Map(), routineDays: new Map(), routineItems: new Map() }

    let newest = ''
    for (const change of known) if (time(changeStamp(change)) > time(newest)) newest = changeStamp(change)
    if (newest !== '') await sawStamp(db, newest)

    for (const change of known) {
      const key = changeKey(change)
      const annotation = await readNote(db, key)
      if (annotation) {
        const flight = sent.get(key)
        // si ya viajó y el servidor contestó después de recibirla, ya no hay nada local que defender
        const answered = flight !== undefined && flight.token === annotation.token && flight.seen === true && flight.rejected === undefined
        // con la misma fecha, un alta propia le gana a un borrado ajeno (como en el servidor)
        const ahead = time(annotation.updatedAt) - time(changeStamp(change))
        if (!answered && (ahead > 0 || (ahead === 0 && annotation.op === 'put' && change.op === 'delete'))) continue
        await db.outbox.delete(key)
      }
      const table = db.table<Row, string>(change.table)
      if (change.table === 'sessions') {
        if (change.op === 'delete') {
          const local = await db.sessions.get(change.id)
          if (local) deletedSessions.set(change.id, { ...local, updatedAt: change.updatedAt })
        } else deletedSessions.delete(change.row.id)
      } else if (isRoutineTable(change.table) && change.op === 'delete') {
        const local = await table.get(change.id)
        if (local) (removed[change.table] as Map<string, Row>).set(change.id, { ...local, updatedAt: change.updatedAt })
      }
      if (change.op === 'put') await table.put(change.row)
      else await table.delete(change.id)
    }

    await forgetRemoteLabDeletes(db, known)

    // lo que viajó y no cambió mientras tanto deja de estar pendiente; lo rechazado queda apartado
    for (const [key, flight] of sent) {
      const annotation = await readNote(db, key)
      if (annotation?.token !== flight.token) continue
      if (flight.rejected === undefined) await db.outbox.delete(key)
      else await db.outbox.put({ ...annotation, blocked: flight.rejected })
    }

    await reviveSessionsWithSets(db, deletedSessions)
    await keepOneOpenSession(db)
    await keepRoutinesInUse(db, removed)
    await keepOneActiveRoutine(db) // al final: una rutina recién recuperada puede venir activa

    if ((await openSessionIds(db)) !== openBefore) await db.meta.bulkDelete(['restEndAt', 'restFor'])
    await db.meta.put({ key: CURSOR_KEY, value: String(cursor) })
    if (options.serverId !== undefined) await db.meta.put({ key: SERVER_KEY, value: options.serverId })
  })
}

/**
 * Una sola sesión abierta y una sola rutina activa, también después de un traspaso entre bases. Va dentro de una
 * transacción con `routines`, `routineDays`, `routineItems`, `sessions`, `setLogs`, `outbox` y `meta`.
 */
export async function settleConflicts(db: GymDb): Promise<void> {
  await keepOneOpenSession(db)
  await keepOneActiveRoutine(db)
}

async function openSessionIds(db: GymDb): Promise<string> {
  return (await db.sessions.filter(s => !s.finishedAt).primaryKeys()).sort().join()
}

/** Una sesión que llegó borrada pero con series acá vuelve: nunca quedan series sin sesión. */
async function reviveSessionsWithSets(db: GymDb, deleted: Map<string, Session>): Promise<void> {
  for (const session of deleted.values()) {
    if ((await db.setLogs.where('sessionId').equals(session.id).count()) === 0) continue
    await restore(db, 'sessions', [session])
  }
}

/**
 * Un borrado de rutina no la deja a medias ni deja sin ella a una sesión en curso:
 * - si la rutina sigue acá (tenía un cambio más nuevo que el borrado, propio o de otro) y el lote le borró días, esos
 *   días y sus ejercicios se quedan;
 * - la rutina de la sesión abierta se queda entera, aunque haya llegado borrada.
 * Lo que se queda se anota apenas después de su borrado, así reaparece en los demás. Los días solo se borran junto con su rutina;
 * de los ejercicios vuelven los borrados en la misma operación (misma fecha): el que se había borrado suelto antes
 * sigue borrado.
 */
async function keepRoutinesInUse(db: GymDb, removed: Removed): Promise<void> {
  const inUse = new Set<string>()
  const days = [...removed.routineDays.values()]
  for (const day of days) if (await db.routines.get(day.routineId)) inUse.add(day.routineId)
  const open = await findOpenSession(db)
  if (open && (removed.routines.has(open.routineId) || days.some(d => d.routineId === open.routineId))) inUse.add(open.routineId)

  for (const routineId of inUse) {
    const routine = removed.routines.get(routineId)
    if (routine) await restore(db, 'routines', [routine])
    if (!(await db.routines.get(routineId))) continue
    await restore(db, 'routineDays', days.filter(d => d.routineId === routineId))
    const dayIds = new Set((await db.routineDays.where('routineId').equals(routineId).primaryKeys()) as string[])
    // borrar una rutina (o restaurar) borra todo con la misma fecha
    const together = new Set([...(routine ? [routine] : []), ...days.filter(d => d.routineId === routineId)].map(r => r.updatedAt))
    await restore(db, 'routineItems', [...removed.routineItems.values()].filter(i => dayIds.has(i.dayId) && together.has(i.updatedAt)))
  }
}

/*
 * Todo lo que sigue son arreglos automáticos: su fecha es apenas posterior a la de la fila (o del borrado) que
 * corrigen, así cualquier cambio real hecho en otro dispositivo (y todavía sin subir) les gana.
 */

/** `updatedAt` de cada fila es la fecha del borrado que se deshace. */
async function restore(db: GymDb, table: SyncedTable, rows: Row[]): Promise<void> {
  for (const row of rows) await fix(db, table, row, {})
}

async function fix<T extends Row>(db: GymDb, table: SyncedTable, row: T, changes: Partial<T>): Promise<void> {
  const fixed = { ...row, ...changes, updatedAt: new Date(time(row.updatedAt) + 1).toISOString() }
  await db.table<T, string>(table).put(fixed)
  await sawStamp(db, fixed.updatedAt)
  await trackPut(db, table, [fixed])
}

/** Queda activa la última que se activó. `activatedAt` no se toca: de él salen este orden y, sin semana elegida, la semana que se propone. */
async function keepOneActiveRoutine(db: GymDb): Promise<void> {
  const routines = (await db.routines.toArray()).sort(newestFirst<Routine>(r => r.activatedAt))
  if (routines.length === 0) return
  const [, ...extra] = routines.filter(r => r.isActive)
  for (const routine of extra) await fix(db, 'routines', routine, { isActive: false })
  if (!routines.some(r => r.isActive)) await fix(db, 'routines', routines[0], { isActive: true })
}

/**
 * Queda abierta la sesión empezada más tarde; las otras terminan con la hora de su última serie y con la semana que se
 * está viendo de su rutina.
 */
async function keepOneOpenSession(db: GymDb): Promise<void> {
  const open = await db.sessions.filter(s => !s.finishedAt).toArray()
  const [, ...older] = open.sort(newestFirst<Session>(s => s.startedAt))
  // antes de cerrar ninguna: la propuesta depende de si ya había sesiones hechas
  const weeks = new Map<string, number | undefined>()
  for (const { routineId } of older) weeks.set(routineId, (await readRoutineWeek(db, routineId))?.week)
  for (const session of older) {
    const logs: SetLog[] = await db.setLogs.where('sessionId').equals(session.id).toArray()
    const last = logs.reduce<string | undefined>((max, l) => (max === undefined || time(l.doneAt) > time(max) ? l.doneAt : max), undefined)
    const week = weeks.get(session.routineId)
    await fix(db, 'sessions', session, { finishedAt: last ?? session.startedAt, ...(week !== undefined ? { week } : {}) })
  }
}
