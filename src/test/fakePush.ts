/**
 * Un teléfono que sabe de notificaciones (jsdom no trae nada de esto): el permiso, el `PushManager` de un service
 * worker listo y la suscripción. `gesture: false` hace de iPhone que no deja suscribirse sin un toque.
 */
import { vi } from 'vitest'

export const KEY = 'BPublica_A-1'
export const OTHER_KEY = 'BOtraClave_2-b'

const bytes = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))

export function fakePush({ permission = 'default' as NotificationPermission } = {}) {
  let made = 0
  const state = {
    permission,
    /** Lo que contesta la persona cuando se le pregunta. */
    answer: 'granted' as NotificationPermission,
    gesture: true,
    subscription: null as ReturnType<typeof subscription> | null,
  }

  function subscription(key: string) {
    const endpoint = `https://web.push.apple.com/sub-${++made}`
    const sub = {
      endpoint,
      options: { userVisibleOnly: true, applicationServerKey: bytes(key).buffer },
      toJSON: () => ({ endpoint, keys: { p256dh: `p256dh-${made}`, auth: `auth-${made}` } }),
      unsubscribe: vi.fn(async () => {
        if (state.subscription === sub) state.subscription = null
        return true
      }),
    }
    return sub
  }

  const manager = {
    getSubscription: vi.fn(async () => state.subscription),
    subscribe: vi.fn(async (options: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }) => {
      if (!state.gesture) throw new DOMException('sin toque', 'NotAllowedError')
      const key = btoa(String.fromCharCode(...options.applicationServerKey))
      return (state.subscription ??= subscription(key))
    }),
  }
  const requestPermission = vi.fn(() => {
    if (state.permission === 'default') state.permission = state.answer
    return Promise.resolve(state.permission)
  })

  const container = Object.assign(new EventTarget(), { ready: Promise.resolve({ pushManager: manager }) })
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: container })
  vi.stubGlobal('PushManager', class {})
  vi.stubGlobal('Notification', { get permission() { return state.permission }, requestPermission })

  return {
    state,
    manager,
    requestPermission,
    /** Ya suscripto de antes, con esa clave. */
    subscribed: (key = KEY) => (state.subscription = subscription(key)),
    stop() {
      vi.unstubAllGlobals()
      Reflect.deleteProperty(navigator, 'serviceWorker')
    },
  }
}

export type FakePush = ReturnType<typeof fakePush>
