import { useSyncExternalStore } from 'react'

/* The new version: we look at the browser's registration, which is the real record of whether one is waiting and never
   goes stale. */

export type UpdateState = 'none' | 'waiting' | 'applying' | 'failed'

const APPLY_TIMEOUT_MS = 15_000
const CHECK_EVERY_MS = 60_000

let state: UpdateState = 'none'
const listeners = new Set<() => void>()

function setState(next: UpdateState): void {
  if (next === state) return
  state = next
  listeners.forEach((listener) => listener())
}

let watcher: { check(): Promise<void>; find(ms: number): Promise<void>; apply(): void; stop(): void } | undefined

/** Follows the versions of the registered service worker. Returns how to stop doing so. */
export function watchUpdates(registration: ServiceWorkerRegistration, reload = () => location.reload()): () => void {
  watcher?.stop()
  const container = navigator.serviceWorker
  // without a service worker it is the page of the first install: nothing that serves it goes stale
  const controlled = Boolean(container.controller)
  let firstActive = registration.active
  let offered: ServiceWorker | null = null // the one being offered or applied
  let target: ServiceWorker | undefined // the one told to activate
  let lastCheck: number | undefined
  let checking: Promise<void> | undefined // the check in progress
  let failedDownloads = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let reloaded = false
  let stopped = false
  const tracked = new Set<ServiceWorker>()
  const downloading = new Set<ServiceWorker>()

  function reloadOnce() {
    if (reloaded) return
    reloaded = true
    reload()
  }

  /** The page has no service worker and the browser already activated another version without waiting for it. */
  const swapped = () => !controlled && firstActive !== null && registration.active !== null && registration.active !== firstActive

  function look() {
    if (stopped) return
    firstActive ??= registration.active
    if (state === 'applying') return
    // without `active` it is the first install, not an update
    const pending = registration.active ? (registration.waiting ?? (swapped() ? registration.active : null)) : null
    if (!pending) setState('none')
    else if (state === 'none' || (state === 'failed' && pending !== offered)) setState('waiting')
    offered = pending
  }

  /** Discarded without ever getting to wait: the download failed, so it does not use up the limit. */
  function noteDownload(worker: ServiceWorker) {
    if (worker.state === 'installing' || !downloading.delete(worker) || worker.state !== 'redundant') return
    failedDownloads++
    lastCheck = undefined
  }

  function onStateChange(event: Event) {
    noteDownload(event.target as ServiceWorker)
    if (target?.state === 'activated') reloadOnce()
    else look()
  }

  function track(worker: ServiceWorker | null) {
    if (!worker || tracked.has(worker)) return
    tracked.add(worker)
    if (worker.state === 'installing') downloading.add(worker)
    worker.addEventListener('statechange', onStateChange)
  }

  const onUpdateFound = () => {
    track(registration.installing)
    look()
  }
  // the old version's files are no longer stored, whether this window or another one tapped "Actualizar"
  const onControllerChange = () => {
    if (controlled) reloadOnce()
  }

  const onVisibility = () => {
    if (document.visibilityState === 'visible') void check()
  }
  const onOnline = () => void check()

  async function check() {
    look()
    if (lastCheck !== undefined && Date.now() - lastCheck < CHECK_EVERY_MS) return
    // returning to the app and regaining signal usually arrive together
    checking ??= search().finally(() => {
      checking = undefined
    })
    await checking
  }

  async function search() {
    const failedBefore = failedDownloads
    try {
      await registration.update()
    } catch {
      return // no signal: does not use up the limit
    }
    if (failedDownloads === failedBefore) lastCheck = Date.now()
    look()
  }

  /** Checks without waiting out the minute and, if one is downloading, waits for it. */
  async function find(ms: number) {
    let limit: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<void>((done) => (limit = setTimeout(done, ms)))
    const found = async () => {
      lastCheck = undefined
      await check()
      while (state === 'none' && registration.installing) {
        const worker = registration.installing
        track(worker)
        await new Promise((done) => worker.addEventListener('statechange', done, { once: true }))
      }
    }
    await Promise.race([found(), late])
    clearTimeout(limit)
  }

  function apply() {
    if (state !== 'waiting' && state !== 'failed') return
    const waiting = registration.active ? registration.waiting : null
    if (!waiting) {
      if (swapped()) return reloadOnce()
      const retry = state === 'failed'
      setState('none')
      if (retry) void check()
      return
    }
    offered = target = waiting
    track(waiting)
    setState('applying')
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (state === 'applying') setState('failed')
    }, APPLY_TIMEOUT_MS)
    waiting.postMessage({ type: 'SKIP_WAITING' })
  }

  function stop() {
    stopped = true
    clearTimeout(timer)
    tracked.forEach((worker) => worker.removeEventListener('statechange', onStateChange))
    registration.removeEventListener('updatefound', onUpdateFound)
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('online', onOnline)
    container.removeEventListener('controllerchange', onControllerChange)
    watcher = undefined
    setState('none')
  }

  watcher = { check, find, apply, stop }
  registration.addEventListener('updatefound', onUpdateFound)
  container.addEventListener('controllerchange', onControllerChange)
  // with the app open in the background the browser does not check: it has to be done on return
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('online', onOnline)
  track(registration.installing)
  track(registration.waiting)
  look()
  return stop
}

/** Checks for a new version. Without a registration it does nothing and without signal it fails silently. */
export async function checkForUpdate(): Promise<void> {
  await watcher?.check()
}

/**
 * Checks for a new version right now and waits, with a time limit, until it is installed. Says whether there is one to
 * apply.
 */
export async function findUpdate(ms = 10_000): Promise<boolean> {
  await watcher?.find(ms)
  return state !== 'none'
}

/** Activates the waiting version and reloads the page. */
export function applyUpdate(): void {
  watcher?.apply()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export const useUpdateState = (): UpdateState => useSyncExternalStore(subscribe, () => state)

/** Asks the browser not to delete the app's data for lack of space. Never fails. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false
  } catch {
    return false
  }
}
