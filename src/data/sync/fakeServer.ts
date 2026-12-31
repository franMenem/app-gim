/**
 * El servidor de sincronización en memoria, para las pruebas. Imita `server/sync/service.py` regla por regla y puede
 * fallar antes de guardar, después de guardar sin responder, o en cualquier página.
 */
import { validateBackup } from '../../domain/backup'
import { ApiError, type SyncApi } from './client'
import type { Change, Row, SyncRequest, SyncResponse, TableName } from './protocol'
import { SYNCED_TABLES, type SyncedTable } from './track'

const BATCH_LIMIT = 200

export type Fault = 'before' | 'after'
type Stored = { table: SyncedTable; row: Row; updatedAt: number; rev: number; deleted: boolean }

export type FakeApi = SyncApi & {
  /** Con `false`, `sync` falla con `no_access`: la sesión ya no vale. */
  access: boolean
  /** Los próximos pedidos fallan así, en orden. `undefined` deja pasar ese pedido. */
  faults: Array<Fault | undefined>
  /** Para meter cambios mientras el pedido está en camino: antes de llegar al servidor y antes de volver. */
  beforeServer?: (request: SyncRequest) => unknown
  afterServer?: (request: SyncRequest, response: SyncResponse) => unknown
  /** Los pedidos hechos, en orden. */
  requests: SyncRequest[]
}

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

/** Las mismas comprobaciones de forma que un respaldo, fila por fila; `null` nunca vale. */
function invalid(table: SyncedTable, row: Row): boolean {
  if (typeof row.id !== 'string' || row.id === '' || row.id.length > 500) return true
  if (Object.values(row).some(v => v === null)) return true
  const empty = { app: 'app-gimnasio', version: 1, exportedAt: new Date().toISOString(), routines: [], routineDays: [], routineItems: [], sessions: [], setLogs: [] }
  // una sesión sola y abierta haría fallar la comprobación del respaldo completo, que acá no corresponde
  const lonely = table === 'sessions' ? { finishedAt: (row as { finishedAt?: string }).finishedAt ?? row.updatedAt } : {}
  return !validateBackup({ ...empty, [table]: [{ ...row, ...lonely }] }).ok
}

export function createFakeServer({ pageSize = 500 }: { pageSize?: number } = {}) {
  const rows = new Map<string, Stored>()
  let rev = 0
  let instances = 0
  const newServerId = () => `servidor-${++instances}`
  const server = {
    rows,
    id: newServerId(),
    /** La base se rehizo: otro identificador y nada guardado. */
    wipe(): void {
      rows.clear()
      rev = 0
      server.id = newServerId()
    },
    /** Para volver la base a este punto (conservando el identificador, como al restaurar una copia). */
    checkpoint: () => ({ rows: copy([...rows]), rev, id: server.id }),
    rollback(point: { rows: Array<[string, Stored]>; rev: number; id: string }): void {
      rows.clear()
      for (const [key, stored] of copy(point.rows)) rows.set(key, stored)
      rev = point.rev
      server.id = point.id
    },
    /** Para que el servidor rechace una fila que acá sería válida. */
    rejects: undefined as ((table: SyncedTable, row: Row) => string | undefined) | undefined,

    /** Las filas vivas de una tabla, ordenadas por id. */
    live(table: SyncedTable): Row[] {
      return [...rows.values()].filter(s => s.table === table && !s.deleted).map(s => copy(s.row)).sort((a, b) => (a.id < b.id ? -1 : 1))
    },

    handle(request: SyncRequest): SyncResponse {
      if (request.schema !== 1) throw new ApiError('update_required')
      if (request.changes.length > BATCH_LIMIT) throw new ApiError('server_error')
      const unknown = request.serverId !== undefined && request.serverId !== server.id
      if (unknown || request.cursor > rev) {
        if (!unknown) server.id = newServerId()
        return { serverId: server.id, reset: true, cursor: 0, changes: [], hasMore: false, rejected: [] }
      }
      const rejected: SyncResponse['rejected'] = []
      /** Lo que un arreglo automático recupera: con la fecha del borrado + 1 ms. */
      const revive = (s: Stored) => {
        const updatedAt = s.updatedAt + 1
        Object.assign(s, { deleted: false, updatedAt, rev: ++rev, row: { ...s.row, updatedAt: new Date(updatedAt).toISOString() } })
      }
      const changed = new Set<string>() // conserva el orden del último cambio
      const stale = new Set<string>()

      for (const change of request.changes) {
        const id = change.op === 'put' ? change.row.id : change.id
        const reject = (reason: string) => rejected.push({ table: change.table, id, reason })
        if (!(SYNCED_TABLES as readonly string[]).includes(change.table)) { reject('tabla desconocida'); continue }
        const table = change.table as SyncedTable
        if (change.op === 'put') {
          const reason = server.rejects?.(table, change.row) ?? (invalid(table, change.row) ? 'campo inválido' : undefined)
          if (reason !== undefined) { reject(reason); continue }
        }
        const key = `${table}:${id}`
        const updatedAt = Date.parse(change.op === 'put' ? change.row.updatedAt : change.updatedAt)
        const current = rows.get(key)
        if (!current) {
          if (change.op === 'delete') continue // borrar algo desconocido no deja marca
        } else {
          if (updatedAt < current.updatedAt) stale.add(key)
          // con la misma fecha gana el primero, salvo un alta sobre un borrado
          const revives = change.op === 'put' && current.deleted
          if (updatedAt < current.updatedAt || (updatedAt === current.updatedAt && !revives)) continue
        }
        if (change.op === 'put') rows.set(key, { table, row: copy(change.row), updatedAt, rev: 0, deleted: false })
        else rows.set(key, { ...current!, row: { ...current!.row, updatedAt: change.updatedAt }, updatedAt, deleted: true })
        changed.delete(key)
        changed.add(key)
      }
      for (const key of changed) rows.get(key)!.rev = ++rev
      // ninguna serie viva queda sin sesión: se mira con el pedido ya mezclado entero
      if (changed.size > 0) {
        const used = new Set([...rows.values()].filter(s => s.table === 'setLogs' && !s.deleted).map(s => (s.row as Row & { sessionId: string }).sessionId))
        for (const s of rows.values()) {
          if (s.table !== 'sessions' || !s.deleted || !used.has(s.row.id)) continue
          revive(s)
        }
      }
      // ninguna rutina viva queda sin sus días (FUN-34): vuelven, con los ejercicios borrados junto a ellos (su día
      // quedó a 1 ms). Se mira en todos los pedidos, también en los que no traen cambios
      type Child = Row & { routineId: string; dayId: string }
      const routineAlive = (day: Stored) => rows.get(`routines:${(day.row as Child).routineId}`)?.deleted === false
      for (const s of rows.values()) if (s.table === 'routineDays' && s.deleted && routineAlive(s)) revive(s)
      for (const s of rows.values()) {
        if (s.table !== 'routineItems' || !s.deleted) continue
        const day = rows.get(`routineDays:${(s.row as Child).dayId}`)
        if (day && !day.deleted && day.updatedAt === s.updatedAt + 1 && routineAlive(day)) revive(s)
      }

      const found = [...rows.entries()].filter(([, s]) => s.rev > request.cursor).sort((a, b) => a[1].rev - b[1].rev)
      const page = found.slice(0, pageSize)
      const listed = new Set(page.map(([key]) => key))
      const toChange = (s: Stored): Change =>
        s.deleted
          ? { table: s.table, op: 'delete', id: s.row.id, updatedAt: new Date(s.updatedAt).toISOString() }
          : { table: s.table, op: 'put', row: copy(s.row) }
      const changes = page.map(([, s]) => toChange(s))
      // quien mandó algo viejo recibe la versión del servidor, aunque su cursor ya la haya pasado
      for (const key of stale) if (!listed.has(key)) changes.push(toChange(rows.get(key)!))
      return { serverId: server.id, cursor: page.length ? page[page.length - 1][1].rev : request.cursor, changes, hasMore: found.length > pageSize, rejected }
    },

    /** La conexión de un dispositivo con este servidor. */
    api(): FakeApi {
      const api: FakeApi = {
        access: true,
        faults: [],
        requests: [],
        async sync(request) {
          const sent = copy(request) // lo que viaja es una foto: lo que cambie después no va
          api.requests.push(sent)
          const fault = api.faults.shift()
          const { access } = api // el de cuando salió: si después se desconecta, el pedido en camino llega igual
          await api.beforeServer?.(sent)
          if (fault === 'before') throw new ApiError('offline')
          if (!access) throw new ApiError('no_access')
          const response = server.handle(sent)
          await api.afterServer?.(sent, response)
          if (fault === 'after') throw new ApiError('offline')
          return copy(response)
        },
      }
      return api
    },
  }
  return server
}

export type FakeServer = ReturnType<typeof createFakeServer>
export type { TableName }
