/** What the browser knows about notifications. The state of reminders on this phone is in `data/reminders/phone.ts`. */
import { isSafariNotInstalled } from '../components/InstallNotice'

/** With no service worker registered `ready` never resolves. */
const READY_MS = 10_000

export type PushSupport = 'ok' | 'install' | 'unsupported'

export function pushSupport(): PushSupport {
  // on iPhone, Safari without installing does not even have `PushManager`: the person is asked to install
  if (isSafariNotInstalled()) return 'install'
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window ? 'ok' : 'unsupported'
}

export const permission = (): NotificationPermission => Notification.permission

/** iOS only accepts it when called straight from a tap: no waiting before it. */
export function askPermission(): Promise<NotificationPermission> {
  try {
    return Promise.resolve(Notification.requestPermission())
  } catch (error) {
    return Promise.reject(error)
  }
}

async function pushManager(): Promise<PushManager> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('el service worker no está listo')), READY_MS)
  })
  try {
    return (await Promise.race([navigator.serviceWorker.ready, late])).pushManager
  } finally {
    clearTimeout(timer)
  }
}

const decode = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))

export const currentSubscription = async (): Promise<PushSubscription | null> => (await pushManager()).getSubscription()

export const subscribe = async (publicKey: string): Promise<PushSubscription> =>
  (await pushManager()).subscribe({ userVisibleOnly: true, applicationServerKey: decode(publicKey) })

/** If the browser does not say which key it subscribed with, it is taken as good. */
export function sameKey(subscription: PushSubscription, publicKey: string): boolean {
  const used = subscription.options?.applicationServerKey
  if (!used) return true
  const expected = decode(publicKey)
  const actual = new Uint8Array(used)
  return actual.length === expected.length && actual.every((byte, i) => byte === expected[i])
}

export function subscriptionKeys(subscription: PushSubscription): { endpoint: string; p256dh: string; auth: string } {
  const { endpoint, keys } = subscription.toJSON()
  if (!endpoint || !keys?.p256dh || !keys.auth) throw new Error('la suscripción vino incompleta')
  return { endpoint, p256dh: keys.p256dh, auth: keys.auth }
}

export const timezone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone
