/**
 * The exchange with `POST /api/sync`. The server respects exactly this (see `server/sync/`).
 * The fields are in camelCase and empty optional ones are omitted: they never travel as `null`.
 */
import type { SyncedTable } from './track'

/** `figures` does not exist on this device yet: its changes are ignored until the table is added. */
export type TableName = SyncedTable | 'figures'
export type Row = { id: string; updatedAt: string }
export type Change =
  | { table: TableName; op: 'put'; row: Row }
  | { table: TableName; op: 'delete'; id: string; updatedAt: string }
export type SyncRequest = {
  schema: 1
  cursor: number
  changes: Change[] // up to 200 changes
  /** The server identifier this device knows; without it the first time. */
  serverId?: string
}
export type SyncResponse = {
  serverId: string
  /**
   * The server database is not the one the device knew (or went back): nothing was applied. The cursor has to be
   * set to 0 and everything uploaded again.
   */
  reset?: boolean
  cursor: number
  changes: Change[] // up to 500 updates, plus the server's versions of what arrived stale
  hasMore: boolean
  rejected: Array<{ table: TableName; id: string; reason: string }>
}

export type SyncOutcome = 'ok' | 'offline' | 'no_access' | 'update_required' | 'server_error' | 'not_connected'
