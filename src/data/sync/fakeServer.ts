/**
 * The in-memory sync server, for the tests. It imitates `server/sync/service.py` rule by rule and can
 * fail before saving, after saving without responding, or on any page.
 */
import { validateBackup } from '../../domain/backup'
import { ApiError, type SyncApi } from './client'
import type { Change, Row, SyncRequest, SyncResponse, TableName } from './protocol'
import { SYNCED_TABLES, type SyncedTable } from './track'

const BATCH_LIMIT = 200

export type Fault = 'before' | 'after'
type Stored = { table: SyncedTable; row: Row; updatedAt: number; rev: number; deleted: boolean }

export type FakeApi = SyncApi & {
  /** With `false`, `sync` fails with `no_access`: the session is no longer valid. */
  access: boolean
  /** The next requests fail like this, in order. `undefined` lets that request through. */
  faults: Array<Fault | undefined>
  /** To slip changes in while the request is in flight: before it reaches the server and before it returns. */
  beforeServer?: (request: SyncRequest) => unknown
  afterServer?: (request: SyncRequest, response: SyncResponse) => unknown
  /** The requests made, in order. */
  requests: SyncRequest[]
}

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

/** The same shape checks as a backup, row by row; `null` is never valid. */
function invalid(table: SyncedTable, row: Row): boolean {
  if (typeof row.id !== 'string' || row.id === '' || row.id.length > 500) return true
  if (Object.values(row).some(v => v === null)) return true
  const empty = { app: 'app-gimnasio', version: 1, exportedAt: new Date().toISOString(), routines: [], routineDays: [], routineItems: [], sessions: [], setLogs: [] }
  // a lone open session would make the full backup check fail, which does not apply here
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
    /** The database was remade: another identifier and nothing saved. */
    wipe(): void {
      rows.clear()
      rev = 0
      server.id = newServerId()
    },
    /** To put the database back at this point (keeping the identifier, as on restoring a copy). */
    checkpoint: () => ({ rows: copy([...rows]), rev, id: server.id }),
    rollback(point: { rows: Array<[string, Stored]>; rev: number; id: string }): void {
      rows.clear()
      for (const [key, stored] of copy(point.rows)) rows.set(key, stored)
      rev = point.rev
      server.id = point.id
    },
    /** So that the server rejects a row that would be valid here. */
    rejects: undefined as ((table: SyncedTable, row: Row) => string | undefined) | undefined,

    /** The live rows of a table, sorted by id. */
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
      /** What an automatic fix recovers: with the deletion date + 1 ms. */
      const revive = (s: Stored) => {
        const updatedAt = s.updatedAt + 1
        Object.assign(s, { deleted: false, updatedAt, rev: ++rev, row: { ...s.row, updatedAt: new Date(updatedAt).toISOString() } })
      }
      const changed = new Set<string>() // keeps the order of the last change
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
          if (change.op === 'delete') continue // deleting something unknown leaves no tombstone
        } else {
          if (updatedAt < current.updatedAt) stale.add(key)
          // with the same date the first wins, except a creation over a deletion
          const revives = change.op === 'put' && current.deleted
          if (updatedAt < current.updatedAt || (updatedAt === current.updatedAt && !revives)) continue
        }
        if (change.op === 'put') rows.set(key, { table, row: copy(change.row), updatedAt, rev: 0, deleted: false })
        else rows.set(key, { ...current!, row: { ...current!.row, updatedAt: change.updatedAt }, updatedAt, deleted: true })
        changed.delete(key)
        changed.add(key)
      }
      for (const key of changed) rows.get(key)!.rev = ++rev
      // no live set is left without a session: it is checked with the whole request already merged
      if (changed.size > 0) {
        const used = new Set([...rows.values()].filter(s => s.table === 'setLogs' && !s.deleted).map(s => (s.row as Row & { sessionId: string }).sessionId))
        for (const s of rows.values()) {
          if (s.table !== 'sessions' || !s.deleted || !used.has(s.row.id)) continue
          revive(s)
        }
      }
      // no live routine is left without its days: they come back, with the exercises deleted along with them (their
      // day was left 1 ms later). Checked on every request, also on those that bring no changes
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
      // whoever sent something stale receives the server's version, even if their cursor already passed it
      for (const key of stale) if (!listed.has(key)) changes.push(toChange(rows.get(key)!))
      return { serverId: server.id, cursor: page.length ? page[page.length - 1][1].rev : request.cursor, changes, hasMore: found.length > pageSize, rejected }
    },

    /** A device's connection to this server. */
    api(): FakeApi {
      const api: FakeApi = {
        access: true,
        faults: [],
        requests: [],
        async sync(request) {
          const sent = copy(request) // what travels is a snapshot: what changes afterwards does not go
          api.requests.push(sent)
          const fault = api.faults.shift()
          const { access } = api // the one from when it went out: if it disconnects afterwards, the in-flight request arrives anyway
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
