/** Sync against `/api`. The request itself is in `http.ts`. */
import type { Post } from './http'
import type { SyncOutcome, SyncRequest, SyncResponse } from './protocol'

export interface SyncApi {
  sync(r: SyncRequest): Promise<SyncResponse>
}

export class ApiError extends Error {
  constructor(readonly kind: Exclude<SyncOutcome, 'ok' | 'not_connected'>) {
    super(kind)
    this.name = 'ApiError'
  }
}

const errorFor = (status: number): ApiError =>
  new ApiError(status === 401 ? 'no_access' : status === 409 ? 'update_required' : 'server_error')

export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const isRow = (v: unknown) => isObject(v) && typeof v.id === 'string' && typeof v.updatedAt === 'string'
const isChange = (v: unknown) =>
  isObject(v) && typeof v.table === 'string' && (v.op === 'put' ? isRow(v.row) : v.op === 'delete' && isRow(v))

/** What arrives is written to the database: if it does not have the protocol's shape, nothing is used. */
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
  }
}
