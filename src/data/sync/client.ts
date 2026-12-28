/** La sincronización contra `/api`. El pedido en sí está en `http.ts`. */
import type { Post } from './http'
import type { SyncOutcome, SyncRequest, SyncResponse } from './protocol'

export interface SyncApi {
  sync(r: SyncRequest): Promise<SyncResponse>
  /** `login` y `logout` son provisorios, mientras queden `connectCloud` y `CloudPanel`. */
  login(code: string): Promise<boolean>
  logout(): Promise<void>
}

export class ApiError extends Error {
  constructor(readonly kind: Exclude<SyncOutcome, 'ok' | 'not_connected'>) {
    super(kind)
    this.name = 'ApiError'
  }
}

const errorFor = (status: number): ApiError =>
  new ApiError(status === 401 ? 'no_access' : status === 409 ? 'update_required' : 'server_error')

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const isRow = (v: unknown) => isObject(v) && typeof v.id === 'string' && typeof v.updatedAt === 'string'
const isChange = (v: unknown) =>
  isObject(v) && typeof v.table === 'string' && (v.op === 'put' ? isRow(v.row) : v.op === 'delete' && isRow(v))

/** Lo que llega se escribe en la base: si no tiene la forma del protocolo, no se usa nada. */
function parseResponse(text: string): SyncResponse {
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    throw new ApiError('server_error')
  }
  if (
    !isObject(body) || typeof body.serverId !== 'string' || typeof body.cursor !== 'number' || typeof body.hasMore !== 'boolean'
    || !Array.isArray(body.changes) || !body.changes.every(isChange) || !Array.isArray(body.rejected) || !body.rejected.every(isObject)
  ) throw new ApiError('server_error')
  return body as SyncResponse
}

export function createSyncApi(post: Post): SyncApi {
  return {
    async sync(request) {
      const { status, text } = await post('/api/sync', request)
      if (status !== 200) throw errorFor(status)
      return parseResponse(text)
    },
    async login(code) {
      const { status } = await post('/api/login', { code })
      if (status === 204) return true
      if (status === 401) return false
      throw new ApiError('server_error')
    },
    async logout() {
      const { status } = await post('/api/logout')
      // sin cookie válida ya estaba afuera
      if (status !== 204 && status !== 401) throw errorFor(status)
    },
  }
}
