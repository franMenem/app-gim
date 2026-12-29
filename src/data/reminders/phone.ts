/**
 * Los avisos en este teléfono: prender, mantener, apagar y el estado que muestran las pantallas. Que acá están
 * prendidos se anota en `localStorage`, por cuenta (no en `meta`: restaurar un respaldo lo borraría).
 */
import {
  askPermission, currentSubscription, permission, pushSupport, sameKey, subscribe, subscriptionKeys, timezone,
} from '../../lib/push'
import { RemindersError, type RemindersApi } from './client'

export type PhoneStatus =
  | 'loading' | 'install' | 'unsupported' | 'off' | 'on' | 'blocked'
  | 'stopped' // dejó de recibir: se arregla con `enable`, desde un toque
  | 'expired' // venció el acceso: se arregla poniendo la contraseña
  | 'unavailable' // el servidor no tiene la clave
/** De la última acción. `wait`: la prueba se puede mandar cada unos segundos. */
export type PhoneError = 'offline' | 'failed' | 'wait'

export type PhoneState = {
  status: PhoneStatus
  error?: PhoneError
  busy: boolean
  /** El servidor contestó su clave: hasta entonces Hoy no dice que los avisos están apagados. */
  hasKey: boolean
  /** En Hoy se cerró el cartel de avisos apagados. */
  noticeHidden: boolean
  /** Acá se prendieron y no se apagaron, aunque ya no lleguen: sin esto, estar bloqueado es lo que se eligió. */
  wasOn: boolean
}

export interface PhoneReminders {
  subscribe(listener: () => void): () => void
  getState(): PhoneState
  /** Trae la clave pública: hay que tenerla antes del toque que prende. Al abrir Avisos, o la app con avisos activos. */
  loadKey(): Promise<void>
  /** Comprueba ahora y cada vez que se vuelve a la app. Devuelve cómo dejar de hacerlo. */
  start(): () => void
  check(): Promise<void>
  /** Llamar directo desde el toque. */
  enable(): Promise<void>
  disable(): Promise<void>
  /** `true` si salió. */
  sendTest(): Promise<boolean>
  hideNotice(): void
  /** Apaga antes de salir de la cuenta. No falla y no tarda más de `LEAVE_MS`. */
  leave(): Promise<void>
  /** Se cambió o se volvió a poner la contraseña: el teléfono se manda de nuevo. */
  accessRenewed(): void
  /** La sincronización dio 401: se comprueba ya, sin esperar la hora. */
  accessDenied(): Promise<void>
}

type Sent = { at: number; endpoint: string; timezone: string }
type Saved = { on?: true; sent?: Sent; expired?: true; hidden?: true }

const EVERY_MS = 60 * 60 * 1000
const LEAVE_MS = 3000

const codeOf = (error: unknown): string => (error instanceof RemindersError ? error.code : 'failed')
const errorFor = (code: string): PhoneError => (code === 'offline' ? 'offline' : code === 'too_many' ? 'wait' : 'failed')

export function createPhoneReminders({ accountId, api, onNoAccess = () => undefined }: {
  accountId?: string; api: RemindersApi; onNoAccess?: () => void
}): PhoneReminders {
  const storageKey = accountId ? `avisos:${accountId}` : undefined
  const listeners = new Set<() => void>()

  // `localStorage` puede tirar: entonces vale lo de esta página
  let memory: Saved = {}
  let unsaved = false

  let publicKey: string | undefined
  let keyWanted = false
  let keyProblem: string | undefined
  let keyRequest: Promise<void> | undefined
  let unavailable = false
  /** Lo que se vio del teléfono con los avisos prendidos. */
  let seen: 'loading' | 'on' | 'stopped' = 'loading'
  let error: PhoneError | undefined
  let busy = false
  let enabling = false
  /** Prender, apagar y salir dejan sin efecto lo que esté en curso. */
  let epoch = 0
  let renewals = 0
  let running: Promise<void> | undefined
  let again = false
  /** La baja local en curso: prender la espera, o se quedaría con la suscripción que se está yendo. */
  let dropping: Promise<unknown> = Promise.resolve()
  let state: PhoneState | undefined

  function read(): Saved {
    if (!storageKey || unsaved) return memory
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
      memory = typeof saved === 'object' && saved !== null ? saved : {}
    } catch {
      // queda lo último que se supo
    }
    return memory
  }

  function write(next: Saved): void {
    memory = JSON.parse(JSON.stringify(next)) as Saved // sin los campos en `undefined`
    if (!storageKey) return
    try {
      if (Object.keys(memory).length === 0) localStorage.removeItem(storageKey)
      else localStorage.setItem(storageKey, JSON.stringify(memory))
      unsaved = false
    } catch {
      unsaved = true
    }
  }

  const change = (patch: Saved) => write({ ...read(), ...patch })

  function status(): PhoneStatus {
    if (!accountId) return 'off'
    const support = pushSupport()
    if (support !== 'ok') return support
    if (unavailable) return 'unavailable'
    if (permission() === 'denied') return 'blocked'
    const saved = read()
    if (saved.expired) return 'expired'
    return saved.on ? seen : 'off'
  }

  function snapshot(): PhoneState {
    return {
      status: status(), busy, hasKey: publicKey !== undefined, noticeHidden: read().hidden === true,
      wasOn: read().on === true,
      ...(error ? { error } : {}),
    }
  }

  function publish(): void {
    const next = snapshot()
    const previous = state
    if (previous && (['status', 'error', 'busy', 'hasKey', 'noticeHidden', 'wasOn'] as const).every(k => previous[k] === next[k])) return
    state = next
    listeners.forEach(listener => listener())
  }

  /** El servidor no deja seguir: lo que quede anotado hace que el próximo intento no espere. */
  function refused(code: string): void {
    if (code === 'no_access') {
      change({ expired: true, sent: undefined })
      onNoAccess()
    } else if (code === 'reminders_off') {
      unavailable = true
    }
  }

  function loadKey(): Promise<void> {
    if (!accountId) return Promise.resolve()
    keyWanted = true
    keyRequest ??= api.publicKey().then(
      key => {
        publicKey = key
        keyProblem = undefined
        unavailable = false
        if (read().expired) change({ expired: undefined })
      },
      (failure: unknown) => {
        const code = codeOf(failure)
        keyProblem = code
        // apagado no hay nada que avisar: se dice recién al querer prender
        if (code === 'reminders_off' || (code === 'no_access' && read().on)) refused(code)
      },
    ).finally(() => {
      keyRequest = undefined
      publish()
    })
    return keyRequest
  }

  async function drop(subscription: PushSubscription): Promise<void> {
    try {
      await subscription.unsubscribe()
    } catch {
      // el próximo envío del servidor la da de baja
    }
  }

  /** Anota el envío solo si mientras salía nadie apagó ni cambió la contraseña. */
  async function register(subscription: PushSubscription, mine: number): Promise<void> {
    const device = { ...subscriptionKeys(subscription), timezone: timezone() }
    const before = renewals
    await api.register(device)
    if (mine !== epoch) return
    const sent = before === renewals ? { at: Date.now(), endpoint: device.endpoint, timezone: device.timezone } : undefined
    change({ on: true, sent, expired: undefined })
  }

  /** Sin un toque, iOS puede no dejar: entonces no devuelve nada. */
  async function resubscribe(old: PushSubscription | null, mine: number): Promise<PushSubscription | undefined> {
    if (!publicKey) return undefined
    try {
      if (old) await old.unsubscribe()
      if (mine !== epoch) return undefined
      const subscription = await subscribe(publicKey)
      if (mine !== epoch) {
        // si se está prendiendo, es la misma que va a usar
        if (!enabling) await drop(subscription)
        return undefined
      }
      change({ sent: undefined })
      return subscription
    } catch {
      return undefined
    }
  }

  async function send(subscription: PushSubscription, mine: number, retry: boolean): Promise<void> {
    const { sent, expired } = read()
    if (sent) {
      const same = sent.endpoint === subscription.endpoint && sent.timezone === timezone()
      const age = Date.now() - sent.at
      if (same && !expired && age >= 0 && age < EVERY_MS) return
      // cambió algo: el tope no vuelve hasta que un envío salga bien
      if (!same) change({ sent: undefined })
    }
    try {
      await register(subscription, mine)
    } catch (failure) {
      if (mine !== epoch) return
      const code = codeOf(failure)
      if (code !== 'subscription_gone') return refused(code)
      change({ sent: undefined })
      if (retry) {
        const fresh = await resubscribe(subscription, mine)
        if (fresh) return send(fresh, mine, false)
      } else {
        await drop(subscription)
      }
      if (mine === epoch) seen = 'stopped'
    }
  }

  /** La tabla "Mantenerlo vivo" del diseño. */
  async function keepAlive(): Promise<void> {
    if (!accountId) return
    if (keyWanted && !publicKey) await loadKey()
    const mine = epoch
    if (enabling || !read().on || pushSupport() !== 'ok') return
    const granted = permission()
    if (granted !== 'granted') {
      seen = 'stopped' // con el permiso denegado `status` dice que está bloqueado
      return
    }
    if (!publicKey) await loadKey()
    if (mine !== epoch || unavailable || keyProblem === 'no_access') return
    let subscription: PushSubscription | null
    try {
      subscription = await currentSubscription()
    } catch {
      if (seen === 'loading') seen = 'stopped'
      return
    }
    if (mine !== epoch) return
    if (!subscription || (publicKey && !sameKey(subscription, publicKey))) {
      const fresh = await resubscribe(subscription, mine)
      if (mine !== epoch) return
      if (!fresh) {
        seen = 'stopped'
        return
      }
      subscription = fresh
    }
    seen = 'on'
    publish()
    await send(subscription, mine, true)
  }

  function check(): Promise<void> {
    running ??= (async () => {
      do {
        again = false
        try {
          await keepAlive()
        } catch {
          // queda para la próxima vez que se abra
        }
        publish()
      } while (again)
      running = undefined
    })()
    return running
  }

  /** Una corrida que empiece después de ahora, aunque haya una en curso. */
  function recheck(): Promise<void> {
    if (running) again = true
    return check()
  }

  async function turnOn(asked: Promise<NotificationPermission>, key: string): Promise<void> {
    const mine = ++epoch
    enabling = true
    let subscription: PushSubscription | null = null
    try {
      if ((await asked) !== 'granted') return
      await dropping
      subscription = await currentSubscription()
      if (subscription && !sameKey(subscription, key)) {
        await subscription.unsubscribe()
        subscription = null
      }
      subscription ??= await subscribe(key)
      if (mine !== epoch) return await drop(subscription)
      try {
        await register(subscription, mine)
      } catch (failure) {
        if (codeOf(failure) !== 'subscription_gone') throw failure
        await drop(subscription)
        subscription = await subscribe(key)
        await register(subscription, mine)
      }
      if (mine !== epoch) return await drop(subscription)
      seen = 'on'
    } catch (failure) {
      if (subscription) await drop(subscription)
      if (mine !== epoch) return
      change({ on: undefined, sent: undefined })
      const code = codeOf(failure)
      if (code === 'no_access' || code === 'reminders_off') refused(code)
      else error = errorFor(code)
    } finally {
      enabling = false
      busy = false
      publish()
    }
  }

  function enable(): Promise<void> {
    if (!accountId || busy) return Promise.resolve()
    error = undefined
    if (pushSupport() !== 'ok' || unavailable) {
      publish()
      return Promise.resolve()
    }
    if (!publicKey) {
      if (keyProblem === 'no_access') refused(keyProblem)
      else error = errorFor(keyProblem ?? 'offline')
      publish()
      void loadKey() // para el toque que sigue
      return Promise.resolve()
    }
    const asked = askPermission()
    busy = true
    publish()
    return turnOn(asked, publicKey)
  }

  /** Devuelve la dirección que tenía. No falla. */
  async function dropCurrent(): Promise<string | undefined> {
    try {
      const subscription = pushSupport() === 'ok' ? await currentSubscription() : null
      if (subscription) await drop(subscription)
      return subscription?.endpoint
    } catch {
      return undefined // sin service worker queda el aviso al servidor
    }
  }

  /** La baja local y la del servidor. No falla: sin señal alcanza con la local, el próximo envío da 410. */
  async function turnOff(known: string | undefined): Promise<void> {
    const dropped = dropCurrent()
    dropping = dropped
    const endpoint = (await dropped) ?? known
    try {
      if (endpoint) await api.forget(endpoint)
    } catch {
      // sin señal
    }
  }

  async function disable(): Promise<void> {
    if (!accountId) return
    epoch++
    error = undefined
    const { sent, hidden } = read()
    write({ hidden })
    publish()
    await turnOff(sent?.endpoint)
  }

  async function leave(): Promise<void> {
    if (!accountId) return
    epoch++
    const known = read().sent?.endpoint
    write({})
    publish()
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([turnOff(known), new Promise<void>(resolve => { timer = setTimeout(resolve, LEAVE_MS) })])
    clearTimeout(timer)
  }

  async function sendTest(): Promise<boolean> {
    if (busy || status() !== 'on') return false
    busy = true
    error = undefined
    publish()
    try {
      const subscription = await currentSubscription()
      if (!subscription) {
        await recheck()
        error = 'failed'
        return false
      }
      try {
        await api.test(subscription.endpoint)
        return true
      } catch (failure) {
        const code = codeOf(failure)
        if (code === 'no_access' || code === 'reminders_off') refused(code)
        else if (code === 'subscription_gone' || code === 'not_found') {
          change({ sent: undefined })
          if (code === 'subscription_gone') await drop(subscription)
          await recheck()
          error = 'failed'
        } else error = errorFor(code)
        return false
      }
    } catch {
      error = 'failed'
      return false
    } finally {
      busy = false
      // si dejó de recibir o venció el acceso, alcanza con el estado
      if (status() !== 'on') error = undefined
      publish()
    }
  }

  return {
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    getState: () => (state ??= snapshot()),
    loadKey,
    start() {
      const onVisibility = () => {
        if (document.visibilityState === 'visible') void check()
      }
      document.addEventListener('visibilitychange', onVisibility)
      void check()
      return () => document.removeEventListener('visibilitychange', onVisibility)
    },
    check,
    enable,
    disable,
    sendTest,
    hideNotice() {
      change({ hidden: true })
      publish()
    },
    leave,
    accessRenewed() {
      if (!accountId) return
      renewals++
      if (keyProblem === 'no_access') keyProblem = undefined
      change({ sent: undefined, expired: undefined })
      publish()
      void recheck()
    },
    accessDenied() {
      const { on, expired } = read()
      if (!on || expired) return Promise.resolve()
      change({ sent: undefined })
      return recheck()
    },
  }
}
