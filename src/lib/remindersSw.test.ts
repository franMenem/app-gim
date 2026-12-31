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

test('solo escucha push y notificationclick: el cartel de actualizar queda igual', () => {
  expect(Object.keys(handlers).sort()).toEqual(['notificationclick', 'push'])
})

describe('al llegar', () => {
  test('muestra lo que trae el mensaje', async () => {
    await emit('push', { data: data(message(`${ORIGIN}/avisos?aviso=a1&dia=2026-12-28`)) })
    expect(show).toHaveBeenCalledWith('Creatina 5 g', expect.objectContaining({
      body: 'Tocá para marcarlo.', data: { url: `${ORIGIN}/avisos?aviso=a1&dia=2026-12-28` },
    }))
  })

  test('la hora del aviso viaja en la dirección', async () => {
    const url = `${ORIGIN}/avisos?aviso=a1&dia=2026-12-28&hora=21:00`
    await emit('push', { data: data(message(url)) })
    expect(show.mock.calls[0][1].data.url).toBe(url)
  })

  test.each([
    ['roto', data('{no')], ['vacío', null], ['sin notificación', data('{}')], ['nulo', data('null')],
    ['con tipos raros', data('{"notification":{"title":7,"navigate":{}}}')],
  ])('con el mensaje %s igual muestra una', async (_name, payload) => {
    await emit('push', { data: payload })
    expect(show).toHaveBeenCalledTimes(1)
    expect(show.mock.calls[0][0]).toBe('Gimnasio')
    expect(show.mock.calls[0][1].data.url).toBe(`${ORIGIN}/avisos`)
  })

  test.each(['https://otro.example/avisos', 'javascript:alert(1)', '//otro.example/x'])(
    'una dirección de otro origen (%s) no se guarda', async url => {
      await emit('push', { data: data(message(url)) })
      expect(show.mock.calls[0][1].data.url).toBe(`${ORIGIN}/avisos`)
    })
})

describe('al tocarla', () => {
  const click = (url: unknown) => ({ notification: { close: vi.fn(), data: { url } } })
  const client = () => ({ focus: vi.fn(async () => undefined), postMessage: vi.fn() })

  test('con la app abierta la enfoca y le manda a dónde ir, sin recargar', async () => {
    windows = [client()]
    const event = click(`${ORIGIN}/avisos?aviso=a1`)
    await emit('notificationclick', event)
    expect(event.notification.close).toHaveBeenCalled()
    expect(windows[0].focus).toHaveBeenCalled()
    expect(windows[0].postMessage).toHaveBeenCalledWith({ type: 'AVISOS_NAVEGAR', url: `${ORIGIN}/avisos?aviso=a1` })
    expect(openWindow).not.toHaveBeenCalled()
  })

  test('si no se puede enfocar, igual le avisa', async () => {
    windows = [client()]
    windows[0].focus.mockRejectedValue(new Error('no'))
    await emit('notificationclick', click(`${ORIGIN}/avisos`))
    expect(windows[0].postMessage).toHaveBeenCalled()
  })

  test('sin ventana abre la dirección', async () => {
    await emit('notificationclick', click(`${ORIGIN}/avisos?aviso=a1`))
    expect(openWindow).toHaveBeenCalledWith(`${ORIGIN}/avisos?aviso=a1`)
  })

  test.each(['https://otro.example/x', undefined])('con %s abre Avisos de este origen', async url => {
    await emit('notificationclick', click(url))
    expect(openWindow).toHaveBeenCalledWith(`${ORIGIN}/avisos`)
  })
})

test('la configuración sigue en prompt y suma el archivo al service worker', () => {
  expect(viteConfig).toMatch(/registerType: 'prompt'/)
  expect(viteConfig).toMatch(/importScripts: \['avisos-sw\.js'\]/)
})
