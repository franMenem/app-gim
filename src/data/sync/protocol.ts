/**
 * El intercambio con `POST /api/sync`. El servidor respeta exactamente esto (ver `server/sync/`).
 * Los campos van en camelCase y los opcionales vacíos se omiten: nunca viajan como `null`.
 */
import type { SyncedTable } from './track'

/** `figures` todavía no existe en este dispositivo: sus novedades se ignoran hasta que se agregue la tabla. */
export type TableName = SyncedTable | 'figures'
export type Row = { id: string; updatedAt: string }
export type Change =
  | { table: TableName; op: 'put'; row: Row }
  | { table: TableName; op: 'delete'; id: string; updatedAt: string }
export type SyncRequest = {
  schema: 1
  cursor: number
  changes: Change[] // hasta 200 cambios
  /** El identificador del servidor que este dispositivo conoce; sin él la primera vez. */
  serverId?: string
}
export type SyncResponse = {
  serverId: string
  /**
   * La base del servidor no es la que el dispositivo conocía (o volvió atrás): no se aplicó nada. Hay que poner el
   * cursor en 0 y volver a subir todo.
   */
  reset?: boolean
  cursor: number
  changes: Change[] // hasta 500 novedades, más las versiones del servidor de lo que llegó viejo
  hasMore: boolean
  rejected: Array<{ table: TableName; id: string; reason: string }>
}

export type SyncOutcome = 'ok' | 'offline' | 'no_access' | 'update_required' | 'server_error' | 'not_connected'
