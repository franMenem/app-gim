/** Una corrida de sincronización: sube lo pendiente, baja las novedades y las aplica de una vez. */
import { readNotes } from './outbox'
import { checkForUpdate } from '../../lib/pwa'
import type { GymDb } from '../db'
import { applyRemote, changeKey, type Sent } from './apply'
import { ApiError, type SyncApi } from './client'
import { inLine, syncTurn } from './lock'
import type { Change, Row, SyncOutcome } from './protocol'
import {
  CURSOR_KEY, CURSOR_PREFIX, SERVER_KEY, SERVER_PREFIX, SYNCED_TABLES, trackPut, trackUntracked, type OutboxRow, type SyncedTable,
} from './track'

export type { SyncOutcome } from './protocol'

const BATCH_SIZE = 200

type Pending = { key: string; token: string; change: Change }

/**
 * Un envío partido puede cortarse por la mitad, así que el orden cuida que el servidor nunca quede con algo a medias:
 * - primero los borrados de series: ningún dispositivo ve borrada una sesión antes que sus series;
 * - después los de rutinas: nadie ve una rutina sin sus días y se pone a recuperarlos;
 * - en las altas, los hijos antes que la rutina (nunca llega una rutina sin días) y la sesión antes que sus series.
 */
const PUT_ORDER: Record<SyncedTable, number> = {
  // la equivalencia sube antes que los ejercicios: nadie ve el nombre nuevo sin su historial
  exerciseAliases: 2.5, routineItems: 3, routineDays: 4, routines: 5, sessions: 6, setLogs: 7, exerciseMaxes: 8, reminderPlans: 8.5, reminders: 9, stockEvents: 9.5, reminderLogs: 10,
  foodEntries: 11, customFoods: 12, calorieGoals: 13,
  waterLogs: 14, waterGoals: 15, dietDays: 16, dietNotes: 17, foodMarks: 18,
  runs: 19,
  labReports: 20,
  // la lesión antes que la sesión que la responde; el peso y la marca antes que el RM que cuenta el cuerpo
  injuries: 5.5, bodyWeights: 7.3, bodyweightExercises: 7.6,
}
const rank = (o: OutboxRow) => (o.op === 'put' ? PUT_ORDER[o.table] : o.table === 'setLogs' ? 0 : o.table === 'routines' ? 1 : 2)

/** Lo anotado que todavía no viajó en esta corrida (ni está apartado), armado con la fila como está ahora. */
async function nextBatch(db: GymDb, sent: Sent, size: number): Promise<Pending[]> {
  return db.transaction('r', [...SYNCED_TABLES.map(t => db.table(t)), db.outbox, db.meta], async () => {
    const waiting = (await readNotes(db))
      .filter(o => o.blocked === undefined && sent.get(o.key)?.token !== o.token)
      .sort((a, b) => rank(a) - rank(b) || a.queuedAt.localeCompare(b.queuedAt))
      .slice(0, size)
    return Promise.all(waiting.map(async o => {
      const row = await db.table<Row, string>(o.table).get(o.id)
      const change: Change = row ? { table: o.table, op: 'put', row } : { table: o.table, op: 'delete', id: o.id, updatedAt: o.updatedAt }
      return { key: o.key, token: o.token, change }
    }))
  })
}

/**
 * La base del servidor es otra o volvió atrás: cursor en 0 y todo lo que hay acá anotado para subir, con sus fechas
 * (gana lo más nuevo). Queda guardado enseguida: si la corrida se corta, la próxima vuelve a mandar todo lo anotado desde el
 * principio y no se aplica nada hasta que una llegue al final (no hay avance parcial).
 */
async function startOver(db: GymDb, connectedAt: string, serverId: string): Promise<void> {
  await db.transaction('rw', [...SYNCED_TABLES.map(t => db.table(t)), db.outbox, db.meta], async () => {
    if ((await db.meta.get('cloudConnectedAt'))?.value !== connectedAt) return
    for (const table of SYNCED_TABLES) await trackPut(db, table, await db.table<Row, string>(table).toArray())
    // sin una bajada completa todavía no hay cursor y no se crea: `useDietSync` lo toma como "la dieta ya llegó"
    if (await db.meta.get(CURSOR_KEY)) await db.meta.put({ key: CURSOR_KEY, value: '0' })
    await db.meta.put({ key: SERVER_KEY, value: serverId })
  })
}

/**
 * Anota para subir las filas que no tengan anotación. No reescribe las que ya la tienen: un `token` nuevo es un cambio
 * para `scheduler.ts`, que volvería a sincronizar sin esperar, y mientras fallara la corrida no terminaría nunca.
 */
async function queueUntracked(db: GymDb, connectedAt: string): Promise<void> {
  await db.transaction('rw', [...SYNCED_TABLES.map(t => db.table(t)), db.outbox, db.meta], async () => {
    if ((await db.meta.get('cloudConnectedAt'))?.value !== connectedAt) return
    for (const table of SYNCED_TABLES) await trackUntracked(db, table)
  })
}

/**
 * Bajar desde 0 no deja ver que este dispositivo había recibido más de lo que el servidor tiene, y eso es lo único que
 * delata una base restaurada con el mismo identificador. Por eso, antes, cada cursor guardado se le muestra junto con el
 * servidor que lo entregó; de la respuesta no se usa nada. Como va el identificador, repetir la consulta (respuesta
 * perdida, corrida cortada) no lo vuelve a cambiar: ya no coincide.
 */
async function showOldCursors(db: GymDb, api: SyncApi, connectedAt: string): Promise<void> {
  for (const { key, value } of await db.meta.where('key').startsWith(CURSOR_PREFIX).toArray()) {
    // la marca de la misma versión que el cursor; las versiones anteriores a las marcas propias usaban la común
    const mark = (await db.meta.get(SERVER_PREFIX + key.slice(CURSOR_PREFIX.length))) ?? (await db.meta.get(SERVER_PREFIX))
    const cursor = Number(value) || 0
    if (mark === undefined || cursor === 0) continue
    if ((await db.meta.get('cloudConnectedAt'))?.value !== connectedAt) return
    await api.sync({ schema: 1, cursor, changes: [], serverId: mark.value })
  }
}

/**
 * Las anotaciones no se borran hasta aplicar las novedades: si algo se corta antes, la próxima corrida las manda de
 * nuevo (repetir no duplica nada) y así vuelve a recibir la versión del servidor de lo que había llegado viejo.
 */
async function exchange(db: GymDb, api: SyncApi, connectedAt: string, batchSize: number): Promise<void> {
  let serverId = (await db.meta.get(SERVER_KEY))?.value
  // sin marca de esta versión no se sabe qué tiene el servidor (ver `SERVER_KEY`): hasta que una corrida termine bien,
  // todo lo de acá queda anotado y se baja desde 0, sin mirar el cursor guardado
  const unmarked = serverId === undefined
  if (unmarked) {
    await queueUntracked(db, connectedAt)
    await showOldCursors(db, api, connectedAt)
  }
  let cursor = unmarked ? 0 : Number((await db.meta.get(CURSOR_KEY))?.value) || 0
  let restarted = false
  const sent: Sent = new Map()
  const news = new Map<string, Change>() // la última versión recibida de cada fila
  let hasMore: boolean
  do {
    // si se desconectó en medio no sale nada más (lo pendiente queda para cuando vuelva a conectar)
    if ((await db.meta.get('cloudConnectedAt'))?.value !== connectedAt) return
    const batch = await nextBatch(db, sent, batchSize)
    const response = await api.sync({ schema: 1, cursor, changes: batch.map(p => p.change), ...(serverId === undefined ? {} : { serverId }) })
    serverId = response.serverId
    if (response.reset) {
      // una sola vez por corrida: un servidor que insiste no la deja dando vueltas
      if (restarted) throw new ApiError('server_error')
      restarted = true
      await startOver(db, connectedAt, serverId)
      cursor = 0
      sent.clear()
      news.clear()
      hasMore = true
      continue
    }
    for (const { key, token } of batch) sent.set(key, { token })
    for (const { table, id, reason } of response.rejected) {
      const flight = sent.get(`${table}:${id}`)
      if (flight) flight.rejected = reason
    }
    for (const change of response.changes) {
      const key = changeKey(change)
      news.set(key, change)
      const flight = sent.get(key)
      if (flight) flight.seen = true
    }
    cursor = response.cursor
    hasMore = response.hasMore
  } while (hasMore || (await nextBatch(db, sent, 1)).length > 0)
  await applyRemote(db, [...news.values()], cursor, { sent, connectedAt, serverId })
}

/** Anota cómo salió la corrida, salvo que en el medio se haya desconectado. */
async function record(db: GymDb, connectedAt: string, outcome: SyncOutcome): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    if ((await db.meta.get('cloudConnectedAt'))?.value !== connectedAt) return
    if (outcome !== 'ok') {
      // sin respuesta del servidor el acceso sigue vencido: si se pisara, Cuenta dejaría de avisarlo al salir
      const unanswered = outcome === 'offline' || outcome === 'server_error'
      if (unanswered && (await db.meta.get('syncProblem'))?.value === 'no_access') return
      await db.meta.put({ key: 'syncProblem', value: outcome })
    } else {
      await db.meta.delete('syncProblem')
      await db.meta.put({ key: 'lastSyncAt', value: new Date().toISOString() })
    }
  })
}

async function syncOnce(db: GymDb, api: SyncApi, batchSize: number): Promise<SyncOutcome> {
  const connectedAt = (await db.meta.get('cloudConnectedAt'))?.value
  if (connectedAt === undefined) return 'not_connected'
  let outcome: SyncOutcome = 'ok'
  try {
    await exchange(db, api, connectedAt, batchSize)
  } catch (error) {
    outcome = error instanceof ApiError ? error.kind : 'server_error'
  }
  await record(db, connectedAt, outcome)
  return outcome
}

/** Entre pestañas, una por vez (donde el navegador lo permite; si no, dentro de esta página). */
const locked = <T>(db: GymDb, run: () => Promise<T>, gaveUp: () => T): Promise<T> => inLine(syncTurn(db.name), run, gaveUp)

/** Espera la corrida en curso y toma su turno: mientras corre `run` no empieza otra. */
export function whileIdle<T>(db: GymDb, run: () => Promise<T>): Promise<T> {
  return locked(db, run, () => {
    throw new Error('la sincronización no terminó a tiempo')
  })
}

const running = new Map<GymDb, { again: boolean; done: Promise<SyncOutcome> }>()
const listeners = new Set<() => void>()
const notify = () => listeners.forEach(listener => listener())

export const isSyncing = (db: GymDb): boolean => running.has(db)

/** Avisa cuando empieza o termina una corrida. */
export function subscribeSyncing(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/**
 * Una sola corrida a la vez: un pedido durante una corrida la hace repetir al terminar.
 * `batchSize` lo achican las pruebas para partir los envíos; el servidor no acepta más de 200.
 */
export function syncNow(db: GymDb, api: SyncApi, { batchSize = BATCH_SIZE }: { batchSize?: number } = {}): Promise<SyncOutcome> {
  const current = running.get(db)
  if (current) {
    current.again = true
    return current.done
  }
  const run = { again: false } as { again: boolean; done: Promise<SyncOutcome> }
  running.set(db, run)
  run.done = (async () => {
    try {
      let outcome: SyncOutcome
      do {
        run.again = false
        // sin turno a tiempo cuenta como falta de señal
        outcome = await locked<SyncOutcome>(db, () => syncOnce(db, api, batchSize), () => 'offline')
      } while (run.again)
      // acá pasan todas las sincronizaciones: la automática, la del botón y la de restaurar un respaldo
      if (outcome === 'update_required') void checkForUpdate()
      return outcome
    } finally {
      running.delete(db)
      notify()
    }
  })()
  notify()
  return run.done
}
