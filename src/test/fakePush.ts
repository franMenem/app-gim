/**
 * A phone that knows about notifications (jsdom has none of this): the permission, the `PushManager` of a ready
 * service worker and the subscription. `gesture: false` acts as an iPhone that does not allow subscribing without a
 * tap.
 */
import { vi } from 'vitest'

export const KEY = 'BPublica_A-1'
export const OTHER_KEY = 'BOtraClave_2-b'

const bytes = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))

export function fakePush({ permission = 'default' as NotificationPermission } = {}) {
  let made = 0
  const state = {
    permission,
    /** What the person answers when asked. */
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
    /** Already subscribed from before, with that key. */
    subscribed: (key = KEY) => (state.subscription = subscription(key)),
    stop() {
      vi.unstubAllGlobals()
      Reflect.deleteProperty(navigator, 'serviceWorker')
    },
  }
}

export type FakePush = ReturnType<typeof fakePush>
