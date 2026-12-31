/** The reminder requests (see `server/reminders/routes.py`). */
import { ApiError, isObject } from '../sync/client'
import type { Post } from '../sync/http'

export type DeviceSubscription = { endpoint: string; p256dh: string; auth: string; timezone: string }

/** `code` is the server's, `offline` with no connection or `server_error` if the response cannot be understood. */
export class RemindersError extends Error {
  constructor(readonly code: string) {
    super(code)
    this.name = 'RemindersError'
  }
}

export interface RemindersApi {
  publicKey(): Promise<string>
  register(subscription: DeviceSubscription): Promise<void>
  forget(endpoint: string): Promise<void>
  test(endpoint: string): Promise<void>
}

const DEVICE = '/api/avisos/dispositivo'

function parse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function errorFor(text: string): RemindersError {
  const body = parse(text)
  return new RemindersError(isObject(body) && typeof body.code === 'string' ? body.code : 'server_error')
}

export function createRemindersApi(post: Post): RemindersApi {
  async function send(expected: number, ...args: Parameters<Post>): Promise<string> {
    let response: Awaited<ReturnType<Post>>
    try {
      response = await post(...args)
    } catch (error) {
      if (error instanceof ApiError && error.kind === 'offline') throw new RemindersError('offline')
      throw error
    }
    if (response.status !== expected) throw errorFor(response.text)
    return response.text
  }

  const run = async (...args: Parameters<Post>) => void (await send(204, ...args))

  return {
    async publicKey() {
      const body = parse(await send(200, '/api/avisos/clave', undefined, { method: 'GET' }))
      if (!isObject(body) || typeof body.publicKey !== 'string' || !/^[A-Za-z0-9_-]+$/.test(body.publicKey)) {
        throw new RemindersError('server_error')
      }
      return body.publicKey
    },
    register: subscription => run(DEVICE, subscription, { method: 'PUT' }),
    forget: endpoint => run(DEVICE, { endpoint }, { method: 'DELETE' }),
    test: endpoint => run('/api/avisos/prueba', { endpoint }),
  }
}
