/** El pedido a `/api`, para la sincronización y las cuentas. */
import { ApiError } from './client'

const TIMEOUT_MS = 30_000

export type Post = (
  path: string, body?: unknown, options?: { account?: string; method?: 'GET' | 'POST' | 'PUT' | 'DELETE' },
) => Promise<{ status: number; text: string }>

/**
 * `accountId` es la cuenta de la base que usa la página: va en `X-Account` y el servidor no atiende si la cookie es de
 * otra. Cualquier corte, y la espera agotada, cuentan como falta de señal.
 */
export function createPost(accountId: string | undefined, fetchFn: typeof fetch = (input, init) => fetch(input, init)): Post {
  return async (path, body, { account = accountId, method = 'POST' } = {}) => {
    const headers = {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(account ? { 'X-Account': account } : {}),
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
    try {
      const response = await fetchFn(path, {
        method,
        credentials: 'same-origin',
        signal: controller.signal,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      return { status: response.status, text: await response.text() }
    } catch {
      throw new ApiError('offline')
    } finally {
      clearTimeout(timer)
    }
  }
}
