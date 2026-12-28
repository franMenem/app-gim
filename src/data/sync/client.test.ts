import { describe, expect, test } from 'vitest'
import { createSyncApi } from './client'
import { createPost } from './http'

type Call = { url: string; init: RequestInit }

function fake(status: number, body: string | null = null) {
  const calls: Call[] = []
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return new Response(body, { status })
  }) as unknown as typeof fetch
  return { calls, api: createSyncApi(createPost(undefined, fetchFn)) }
}

describe('createSyncApi', () => {
  test('manda el pedido como JSON, con la cookie del mismo origen', async () => {
    const { calls, api } = fake(200, '{"serverId":"s","cursor":0,"changes":[],"hasMore":false,"rejected":[]}')
    await api.sync({ schema: 1, cursor: 0, changes: [] })
    expect(calls[0].url).toBe('/api/sync')
    expect(calls[0].init).toMatchObject({ method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' } })
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ schema: 1, cursor: 0, changes: [] })
  })

  test('entrar: 204 es que sí, 401 es código incorrecto y otra cosa es un error', async () => {
    const ok = fake(204)
    expect(await ok.api.login('abc')).toBe(true)
    expect(ok.calls[0].url).toBe('/api/login')
    expect(JSON.parse(ok.calls[0].init.body as string)).toEqual({ code: 'abc' })
    expect(await fake(401, '{"code":"bad_code","message":""}').api.login('abc')).toBe(false)
    await expect(fake(500).api.login('abc')).rejects.toMatchObject({ kind: 'server_error' })
    // una página cualquiera (un portal de wifi) no es haber entrado
    await expect(fake(200, '<html>').api.login('abc')).rejects.toMatchObject({ kind: 'server_error' })
  })

  test('con cuenta, el pedido dice para cuál es', async () => {
    const calls: RequestInit[] = []
    const fetchFn = (async (_url: string, init: RequestInit) => {
      calls.push(init)
      return new Response('{"serverId":"s","cursor":0,"changes":[],"hasMore":false,"rejected":[]}', { status: 200 })
    }) as unknown as typeof fetch
    await createSyncApi(createPost('a1', fetchFn)).sync({ schema: 1, cursor: 0, changes: [] })
    expect(calls[0].headers).toEqual({ 'Content-Type': 'application/json', 'X-Account': 'a1' })
  })

  test('salir pide /api/logout', async () => {
    const { calls, api } = fake(204)
    await api.logout()
    expect(calls[0].url).toBe('/api/logout')
  })
})
