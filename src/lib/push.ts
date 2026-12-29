/** Lo que el navegador sabe de notificaciones. El estado de los avisos en este teléfono está en `data/reminders/phone.ts`. */
import { isSafariNotInstalled } from '../components/InstallNotice'

/** Sin service worker registrado `ready` no se resuelve nunca. */
const READY_MS = 10_000

export type PushSupport = 'ok' | 'install' | 'unsupported'

export function pushSupport(): PushSupport {
  // en iPhone, Safari sin instalar ni siquiera tiene `PushManager`: se pide instalar
  if (isSafariNotInstalled()) return 'install'
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window ? 'ok' : 'unsupported'
}

export const permission = (): NotificationPermission => Notification.permission

/** iOS solo lo acepta llamado directo desde un toque: nada de esperas antes. */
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

/** Si el navegador no dice con qué clave se suscribió, se da por buena. */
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
