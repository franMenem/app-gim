import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import viteConfig from '../../vite.config.ts?raw'

const source = readFileSync(resolve(process.cwd(), 'public/avisos-sw.js'), 'utf8')
const ORIGIN = 'https://gim.example'

type Handler = (event: unknown) => void

let handlers: Record<string, Handler>
let windows: Array<{ focus: ReturnType<typeof vi.fn>; postMessage: ReturnType<typeof vi.fn> }>
const show = vi.fn(async (_title: string, _options: { body: string; data: { url: string } }) => undefined)
const openWindow = vi.fn(async (_url: string) => undefined)

beforeEach(() => {
  handlers = {}
  windows = []
  show.mockClear()
  openWindow.mockClear()
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, handler: Handler) => { handlers[type] = handler },
    registration: { showNotification: show },
    clients: { matchAll: vi.fn(async () => windows), openWindow },
  }
  new Function('self', source)(self)
})

async function emit(type: string, event: object) {
  const waits: unknown[] = []
  handlers[type]({ ...event, waitUntil: (promise: unknown) => waits.push(promise) })
  expect(waits).toHaveLength(1)
  await waits[0]
}

const data = (raw: string) => ({ json: () => JSON.parse(raw) })
const message = (navigate: string) =>
  JSON.stringify({ web_push: 8030, notification: { title: 'Creatina 5 g', body: 'Tocá para marcarlo.', navigate } })

test('listens only to push and notificationclick: the update banner stays the same', () => {
  expect(Object.keys(handlers).sort()).toEqual(['notificationclick', 'push'])
})

describe('on arrival', () => {
  test('shows what the message carries', async () => {
    await emit('push', { data: data(message(`${ORIGIN}/avisos?aviso=a1&dia=2026-12-28`)) })
    expect(show).toHaveBeenCalledWith('Creatina 5 g', expect.objectContaining({
      body: 'Tocá para marcarlo.', data: { url: `${ORIGIN}/avisos?aviso=a1&dia=2026-12-28` },
    }))
  })

  test('the reminder time travels in the address', async () => {
    const url = `${ORIGIN}/avisos?aviso=a1&dia=2026-12-28&hora=21:00`
    await emit('push', { data: data(message(url)) })
    expect(show.mock.calls[0][1].data.url).toBe(url)
  })

  test.each([
    ['broken', data('{no')], ['empty', null], ['without a notification', data('{}')], ['null', data('null')],
    ['with odd types', data('{"notification":{"title":7,"navigate":{}}}')],
  ])('with the message %s it still shows one notification', async (_name, payload) => {
    await emit('push', { data: payload })
    expect(show).toHaveBeenCalledTimes(1)
    expect(show.mock.calls[0][0]).toBe('Gimnasio')
    expect(show.mock.calls[0][1].data.url).toBe(`${ORIGIN}/avisos`)
  })

  test.each(['https://otro.example/avisos', 'javascript:alert(1)', '//otro.example/x'])(
    'an address from another origin (%s) is not stored', async url => {
      await emit('push', { data: data(message(url)) })
      expect(show.mock.calls[0][1].data.url).toBe(`${ORIGIN}/avisos`)
    })
})

describe('on tap', () => {
  const click = (url: unknown) => ({ notification: { close: vi.fn(), data: { url } } })
  const client = () => ({ focus: vi.fn(async () => undefined), postMessage: vi.fn() })

  test('with the app open it focuses it and tells it where to go, without reloading', async () => {
    windows = [client()]
    const event = click(`${ORIGIN}/avisos?aviso=a1`)
    await emit('notificationclick', event)
    expect(event.notification.close).toHaveBeenCalled()
    expect(windows[0].focus).toHaveBeenCalled()
    expect(windows[0].postMessage).toHaveBeenCalledWith({ type: 'AVISOS_NAVEGAR', url: `${ORIGIN}/avisos?aviso=a1` })
    expect(openWindow).not.toHaveBeenCalled()
  })

  test('if it cannot be focused, it still messages it', async () => {
    windows = [client()]
    windows[0].focus.mockRejectedValue(new Error('no'))
    await emit('notificationclick', click(`${ORIGIN}/avisos`))
    expect(windows[0].postMessage).toHaveBeenCalled()
  })

  test('without a window it opens the address', async () => {
    await emit('notificationclick', click(`${ORIGIN}/avisos?aviso=a1`))
    expect(openWindow).toHaveBeenCalledWith(`${ORIGIN}/avisos?aviso=a1`)
  })

  test.each(['https://otro.example/x', undefined])('with %s it opens Reminders on this origin', async url => {
    await emit('notificationclick', click(url))
    expect(openWindow).toHaveBeenCalledWith(`${ORIGIN}/avisos`)
  })
})

test('the config stays on prompt and adds the file to the service worker', () => {
  expect(viteConfig).toMatch(/registerType: 'prompt'/)
  expect(viteConfig).toMatch(/importScripts: \['avisos-sw\.js'\]/)
})
