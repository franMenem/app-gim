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
  test('sends the request as JSON, with the same-origin cookie', async () => {
    const { calls, api } = fake(200, '{"serverId":"s","cursor":0,"changes":[],"hasMore":false,"rejected":[]}')
    await api.sync({ schema: 1, cursor: 0, changes: [] })
    expect(calls[0].url).toBe('/api/sync')
    expect(calls[0].init).toMatchObject({ method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' } })
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ schema: 1, cursor: 0, changes: [] })
  })

  test('with an account, the request says which one it is for', async () => {
    const calls: RequestInit[] = []
    const fetchFn = (async (_url: string, init: RequestInit) => {
      calls.push(init)
      return new Response('{"serverId":"s","cursor":0,"changes":[],"hasMore":false,"rejected":[]}', { status: 200 })
    }) as unknown as typeof fetch
    await createSyncApi(createPost('a1', fetchFn)).sync({ schema: 1, cursor: 0, changes: [] })
    expect(calls[0].headers).toEqual({ 'Content-Type': 'application/json', 'X-Account': 'a1' })
  })

})
