/**
 * Reminders on this phone: turn on, keep alive, turn off and the state the screens show. That they are on here
 * is recorded in `localStorage`, per account (not in `meta`: restoring a backup would erase it).
 */
import {
  askPermission, currentSubscription, permission, pushSupport, sameKey, subscribe, subscriptionKeys, timezone,
} from '../../lib/push'
import { RemindersError, type RemindersApi } from './client'

export type PhoneStatus =
  | 'loading' | 'install' | 'unsupported' | 'off' | 'on' | 'blocked'
  | 'stopped' // stopped receiving: fixed with `enable`, from a tap
  | 'expired' // access expired: fixed by entering the password
  | 'unavailable' // the server does not have the key
/** From the last action. `wait`: the test notification can be sent every few seconds. */
export type PhoneError = 'offline' | 'failed' | 'wait'

export type PhoneState = {
  status: PhoneStatus
  error?: PhoneError
  busy: boolean
  /** The server answered with its key: until then "Hoy" does not say that reminders are off. */
  hasKey: boolean
  /** The reminders-off notice was closed on "Hoy". */
  noticeHidden: boolean
  /**
   * They were turned on here and not turned off, even if they no longer arrive. Without this, a blocked state means
   * the person chose it.
   */
  wasOn: boolean
}

export interface PhoneReminders {
  subscribe(listener: () => void): () => void
  getState(): PhoneState
  /**
   * Fetches the public key: it has to be there before the tap that turns on. On opening "Avisos", or the app with
   * active reminders.
   */
  loadKey(): Promise<void>
  /** Checks now and every time the app is returned to. Returns how to stop doing it. */
  start(): () => void
  check(): Promise<void>
  /** Call directly from the tap. */
  enable(): Promise<void>
  disable(): Promise<void>
  /** `true` if it went out. */
  sendTest(): Promise<boolean>
  hideNotice(): void
  /** Turns off before signing out of the account. Does not fail and takes no more than `LEAVE_MS`. */
  leave(): Promise<void>
  /** The password was changed or entered again: the phone is sent again. */
  accessRenewed(): void
  /** Sync gave 401: checked right away, without waiting for the interval. */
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

  // `localStorage` can throw: then this page's value counts
  let memory: Saved = {}
  let unsaved = false

  let publicKey: string | undefined
  let keyWanted = false
  let keyProblem: string | undefined
  let keyRequest: Promise<void> | undefined
  let unavailable = false
  /** What was seen of the phone with reminders on. */
  let seen: 'loading' | 'on' | 'stopped' = 'loading'
  let error: PhoneError | undefined
  let busy = false
  let enabling = false
  /** Turning on, turning off and signing out void whatever is in progress. */
  let epoch = 0
  let renewals = 0
  let running: Promise<void> | undefined
  let again = false
  /** The local removal in progress: turning on waits for it, or it would keep the subscription that is going away. */
  let dropping: Promise<unknown> = Promise.resolve()
  let state: PhoneState | undefined

  function read(): Saved {
    if (!storageKey || unsaved) return memory
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
      memory = typeof saved === 'object' && saved !== null ? saved : {}
    } catch {
      // the last known state stays
    }
    return memory
  }

  function write(next: Saved): void {
    memory = JSON.parse(JSON.stringify(next)) as Saved // without the fields set to `undefined`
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

  /** The server does not let it go on: what gets recorded makes the next attempt not wait. */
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
        // turned off there is nothing to report: it is said only on wanting to turn on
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
      // the server's next send removes it
    }
  }

  /** Records the send only if nobody turned off or changed the password while it was going out. */
  async function register(subscription: PushSubscription, mine: number): Promise<void> {
    const device = { ...subscriptionKeys(subscription), timezone: timezone() }
    const before = renewals
    await api.register(device)
    if (mine !== epoch) return
    const sent = before === renewals ? { at: Date.now(), endpoint: device.endpoint, timezone: device.timezone } : undefined
    change({ on: true, sent, expired: undefined })
  }

  /** Without a tap, iOS may not allow it: then it returns nothing. */
  async function resubscribe(old: PushSubscription | null, mine: number): Promise<PushSubscription | undefined> {
    if (!publicKey) return undefined
    try {
      if (old) await old.unsubscribe()
      if (mine !== epoch) return undefined
      const subscription = await subscribe(publicKey)
      if (mine !== epoch) {
        // if it is being turned on, it is the same one it is going to use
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
      // something changed: the time limit does not apply again until a send succeeds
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

  /** Keeping the reminders alive on this phone, according to what it has. */
  async function keepAlive(): Promise<void> {
    if (!accountId) return
    if (keyWanted && !publicKey) await loadKey()
    const mine = epoch
    if (enabling || !read().on || pushSupport() !== 'ok') return
    const granted = permission()
    if (granted !== 'granted') {
      seen = 'stopped' // with permission denied `status` says it is blocked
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
          // left for the next time it is opened
        }
        publish()
      } while (again)
      running = undefined
    })()
    return running
  }

  /** A run that starts after now, even if one is in progress. */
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
      void loadKey() // for the next tap
      return Promise.resolve()
    }
    const asked = askPermission()
    busy = true
    publish()
    return turnOn(asked, publicKey)
  }

  /** Returns the address it had. Does not fail. */
  async function dropCurrent(): Promise<string | undefined> {
    try {
      const subscription = pushSupport() === 'ok' ? await currentSubscription() : null
      if (subscription) await drop(subscription)
      return subscription?.endpoint
    } catch {
      return undefined // without a service worker the server is still told
    }
  }

  /** The local removal and the server's. Does not fail: offline the local one is enough, the next send gives 410. */
  async function turnOff(known: string | undefined): Promise<void> {
    const dropped = dropCurrent()
    dropping = dropped
    const endpoint = (await dropped) ?? known
    try {
      if (endpoint) await api.forget(endpoint)
    } catch {
      // offline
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
      // if it stopped receiving or access expired, the status is enough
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
