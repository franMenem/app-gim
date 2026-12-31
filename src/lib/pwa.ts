import { useSyncExternalStore } from 'react'

/* La versión nueva: se mira el registro del navegador, que es el dato real de si hay una en espera y no queda viejo. */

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

/** Sigue las versiones del service worker registrado. Devuelve cómo dejar de hacerlo. */
export function watchUpdates(registration: ServiceWorkerRegistration, reload = () => location.reload()): () => void {
  watcher?.stop()
  const container = navigator.serviceWorker
  // sin service worker es la página de la primera instalación: nada de lo que la sirve queda viejo
  const controlled = Boolean(container.controller)
  let firstActive = registration.active
  let offered: ServiceWorker | null = null // la que se está ofreciendo o aplicando
  let target: ServiceWorker | undefined // la que se mandó a activar
  let lastCheck: number | undefined
  let checking: Promise<void> | undefined // la búsqueda en curso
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

  /** La página no tiene service worker y el navegador ya activó otra versión sin esperarla. */
  const swapped = () => !controlled && firstActive !== null && registration.active !== null && registration.active !== firstActive

  function look() {
    if (stopped) return
    firstActive ??= registration.active
    if (state === 'applying') return
    // sin `active` es la primera instalación, no una actualización
    const pending = registration.active ? (registration.waiting ?? (swapped() ? registration.active : null)) : null
    if (!pending) setState('none')
    else if (state === 'none' || (state === 'failed' && pending !== offered)) setState('waiting')
    offered = pending
  }

  /** Descartado sin haber llegado a esperar: la descarga falló, así que no gasta el tope. */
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
  // los archivos de la versión vieja ya no están guardados, haya tocado Actualizar esta ventana u otra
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
    // volver a la app y recuperar la señal suelen llegar juntos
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
      return // sin señal: no gasta el tope
    }
    if (failedDownloads === failedBefore) lastCheck = Date.now()
    look()
  }

  /** Busca sin esperar el minuto y, si hay una bajándose, la espera. */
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
  // con la app abierta de fondo el navegador no busca: hay que hacerlo al volver
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('online', onOnline)
  track(registration.installing)
  track(registration.waiting)
  look()
  return stop
}

/** Busca una versión nueva. Sin registro no hace nada y sin señal falla en silencio. */
export async function checkForUpdate(): Promise<void> {
  await watcher?.check()
}

/** Busca ya una versión nueva y espera, con tope, a que quede instalada. Dice si hay una para aplicar. */
export async function findUpdate(ms = 10_000): Promise<boolean> {
  await watcher?.find(ms)
  return state !== 'none'
}

/** Activa la versión en espera y recarga la página. */
export function applyUpdate(): void {
  watcher?.apply()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export const useUpdateState = (): UpdateState => useSyncExternalStore(subscribe, () => state)

/** Le pide al navegador que no borre los datos de la app por falta de espacio. Nunca falla. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false
  } catch {
    return false
  }
}
