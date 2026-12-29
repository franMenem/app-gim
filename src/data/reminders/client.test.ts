import { describe, expect, test } from 'vitest'
import { createPost } from '../sync/http'
import { createRemindersApi, RemindersError } from './client'

type Call = { url: string; init: RequestInit }

function fake(status: number, body: unknown = null) {
  const calls: Call[] = []
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return new Response(body === null ? null : typeof body === 'string' ? body : JSON.stringify(body), { status })
  }) as unknown as typeof fetch
  return { calls, api: createRemindersApi(createPost('yo', fetchFn)) }
}

const sentTo = ({ url, init }: Call) => ({
  url, method: init.method, account: (init.headers as Record<string, string>)['X-Account'],
  body: init.body === undefined ? undefined : JSON.parse(init.body as string),
})
const codeOf = (run: Promise<unknown>) => run.then(() => 'ok', error => (error as RemindersError).code)

const subscription = { endpoint: 'https://web.push.apple.com/x', p256dh: 'p', auth: 'a', timezone: 'America/Montevideo' }

describe('pedidos de avisos', () => {
  test('la clave pública', async () => {
    const { calls, api } = fake(200, { publicKey: 'BClave' })
    expect(await api.publicKey()).toBe('BClave')
    expect(sentTo(calls[0])).toEqual({ url: '/api/avisos/clave', method: 'GET', account: 'yo', body: undefined })
  })

  test('registrar, dar de baja y probar', async () => {
    const { calls, api } = fake(204)
    await api.register(subscription)
    await api.forget(subscription.endpoint)
    await api.test(subscription.endpoint)
    expect(calls.map(sentTo)).toEqual([
      { url: '/api/avisos/dispositivo', method: 'PUT', account: 'yo', body: subscription },
      { url: '/api/avisos/dispositivo', method: 'DELETE', account: 'yo', body: { endpoint: subscription.endpoint } },
      { url: '/api/avisos/prueba', method: 'POST', account: 'yo', body: { endpoint: subscription.endpoint } },
    ])
  })

  test.each([
    [503, 'reminders_off'], [410, 'subscription_gone'], [403, 'bad_origin'], [401, 'no_access'],
    [429, 'too_many'], [502, 'push_failed'],
  ])('un %i con el código %s llega con ese código', async (status, code) => {
    const { api } = fake(status, { code, message: 'algo' })
    expect(await codeOf(api.test('https://x'))).toBe(code)
  })

  test('sin señal, y lo que no se entiende', async () => {
    const offline = createRemindersApi(createPost('yo', (() => Promise.reject(new TypeError())) as typeof fetch))
    expect(await codeOf(offline.publicKey())).toBe('offline')
    expect(await codeOf(fake(200, '<html>wifi</html>').api.publicKey())).toBe('server_error')
    expect(await codeOf(fake(500, 'boom').api.register(subscription))).toBe('server_error')
    expect(await codeOf(fake(200, {}).api.register(subscription))).toBe('server_error')
  })
})
