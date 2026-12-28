import { describe, expect, test, vi } from 'vitest'
import { createPost } from '../sync/http'
import { AccountError, createAccountsApi } from './client'

type Call = { url: string; init: RequestInit }

function fake(status: number, body: unknown = null, accountId: string | undefined = 'yo') {
  const calls: Call[] = []
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return new Response(body === null ? null : typeof body === 'string' ? body : JSON.stringify(body), { status })
  }) as unknown as typeof fetch
  return { calls, api: createAccountsApi(createPost(accountId, fetchFn)) }
}

const sentTo = (call: Call) => ({
  url: call.url,
  method: call.init.method,
  account: (call.init.headers as Record<string, string> | undefined)?.['X-Account'],
  body: call.init.body === undefined ? undefined : JSON.parse(call.init.body as string),
})

const account = { id: 'a1', username: 'ana', isOwner: false }
const link = { token: 't', expiresAt: '2027-01-04T00:00:00.000Z' }

describe('pedidos y respuestas', () => {
  test('entrar devuelve la cuenta', async () => {
    const { calls, api } = fake(200, { account })
    expect(await api.login('ana', 'una contraseña')).toEqual(account)
    expect(sentTo(calls[0])).toMatchObject({ url: '/api/login', method: 'POST', body: { username: 'ana', password: 'una contraseña' } })
    expect(calls[0].init.credentials).toBe('same-origin')
  })

  test('sin cuenta activa no va X-Account', async () => {
    const { calls, api } = fake(200, { account }, '')
    await api.login('ana', 'x')
    expect(sentTo(calls[0]).account).toBeUndefined()
  })

  test('todos los pedidos privados llevan X-Account; el de logout lleva el de la cuenta que sale', async () => {
    const empty = fake(204)
    await empty.api.changePassword('vieja', 'nueva')
    await empty.api.cancelInvites()
    await empty.api.setAccess('b/2', false)
    await empty.api.logout('otra')
    expect(empty.calls.map(sentTo)).toEqual([
      { url: '/api/password', method: 'POST', account: 'yo', body: { current: 'vieja', next: 'nueva' } },
      { url: '/api/people/cancel-invites', method: 'POST', account: 'yo', body: undefined },
      { url: '/api/people/b%2F2/access', method: 'POST', account: 'yo', body: { enabled: false } },
      { url: '/api/logout', method: 'POST', account: 'otra', body: undefined },
    ])

    const people = { people: [{ ...account, disabled: true }], pendingInvites: 2 }
    const listing = fake(200, people)
    expect(await listing.api.people()).toEqual(people)
    expect(sentTo(listing.calls[0])).toEqual({ url: '/api/people', method: 'GET', account: 'yo', body: undefined })

    const links = fake(200, link)
    expect(await links.api.invite()).toEqual(link)
    expect(await links.api.resetLink('b2')).toEqual(link)
    expect(links.calls.map(sentTo)).toEqual([
      { url: '/api/people/invite', method: 'POST', account: 'yo', body: undefined },
      { url: '/api/people/b2/reset', method: 'POST', account: 'yo', body: undefined },
    ])
  })

  test('mirar y usar un link', async () => {
    const invite = fake(200, { kind: 'invite' })
    expect(await invite.api.checkLink('t')).toEqual({ kind: 'invite' })
    expect(sentTo(invite.calls[0])).toMatchObject({ url: '/api/links/check', body: { token: 't' } })
    expect(await fake(200, { kind: 'reset', username: 'ana' }).api.checkLink('t')).toEqual({ kind: 'reset', username: 'ana' })
    const used = fake(204)
    await used.api.useLink('t', { username: 'ana', password: 'p' })
    expect(sentTo(used.calls[0])).toMatchObject({ url: '/api/links/use', body: { token: 't', username: 'ana', password: 'p' } })
  })

  test('salir termina bien con 204 y con 401', async () => {
    await expect(fake(204).api.logout('a1')).resolves.toBeUndefined()
    await expect(fake(401, { code: 'no_access', message: 'x' }).api.logout('a1')).resolves.toBeUndefined()
    await expect(fake(200, '<html>').api.logout('a1')).rejects.toMatchObject({ code: 'server_error' })
  })
})

describe('errores', () => {
  const offline = 'Sin conexión. Entrá cuando tengas señal.'
  const down = 'El servidor no respondió. Probá de nuevo.'

  test('los errores muestran el texto del servidor; sin señal y 5xx, el de la app', async () => {
    const refused = fake(429, { code: 'too_many', message: 'Demasiados intentos.' }).api.login('a', 'b')
    await expect(refused).rejects.toBeInstanceOf(AccountError)
    await expect(refused).rejects.toMatchObject({ code: 'too_many', text: 'Demasiados intentos.' })
    await expect(fake(500, { code: 'server_error', message: 'Algo falló.' }).api.people())
      .rejects.toMatchObject({ code: 'server_error', text: down })
    await expect(fake(502, '<html>').api.invite()).rejects.toMatchObject({ code: 'server_error', text: down })
    await expect(fake(403, '<html>').api.invite()).rejects.toMatchObject({ code: 'server_error', text: down })
    const cut = createAccountsApi(createPost('yo', async () => { throw new TypeError('Load failed') }))
    await expect(cut.login('a', 'b')).rejects.toMatchObject({ code: 'offline', text: offline })
    await expect(cut.logout('a1')).rejects.toMatchObject({ code: 'offline', text: offline })
  })

  test('a los 30 s sin respuesta cuenta como sin señal', async () => {
    vi.useFakeTimers()
    const hangs: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(new DOMException('abort', 'AbortError'))))
    const pending = expect(createAccountsApi(createPost('yo', hangs)).people()).rejects.toMatchObject({ code: 'offline' })
    await vi.advanceTimersByTimeAsync(30_000)
    await pending
    vi.useRealTimers()
  })

  test.each([
    ['login', 200, '<html>', (api: ReturnType<typeof createAccountsApi>) => api.login('a', 'b')],
    ['login sin id', 200, { account: { username: 'ana', isOwner: false } }, api => api.login('a', 'b')],
    ['checkLink', 200, { kind: 'otro' }, api => api.checkLink('t')],
    ['people', 200, { people: [account], pendingInvites: 0 }, api => api.people()],
    ['invite', 200, { token: 't' }, api => api.invite()],
    ['useLink', 200, '<html>', api => api.useLink('t', { password: 'p' })],
    ['changePassword', 200, {}, api => api.changePassword('a', 'b')],
  ] as Array<[string, number, unknown, (api: ReturnType<typeof createAccountsApi>) => Promise<unknown>]>)(
    'una respuesta 200 con otra forma da server_error (%s)',
    async (_name, status, body, call) => {
      await expect(call(fake(status, body).api)).rejects.toMatchObject({ code: 'server_error', text: down })
    },
  )
})
