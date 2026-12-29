/**
 * Un registro de service worker de mentira (jsdom no trae): las versiones pasan por los mismos estados que en el
 * navegador y avisan con los mismos eventos. `install` baja una, `installed` la deja en espera y `activate` la activa.
 */
import { vi } from 'vitest'
import { watchUpdates } from '../lib/pwa'

export class FakeWorker extends EventTarget {
  state: ServiceWorkerState = 'installing'
  postMessage = vi.fn()

  become(state: ServiceWorkerState) {
    this.state = state
    this.dispatchEvent(new Event('statechange'))
  }
}

export class FakeRegistration extends EventTarget {
  installing: FakeWorker | null = null
  waiting: FakeWorker | null = null
  active: FakeWorker | null = null
  update = vi.fn(async () => undefined)

  install(): FakeWorker {
    const worker = new FakeWorker()
    this.installing = worker
    this.dispatchEvent(new Event('updatefound'))
    return worker
  }

  installed() {
    const worker = this.installing!
    const replaced = this.waiting
    this.installing = null
    this.waiting = worker
    replaced?.become('redundant')
    worker.become('installed')
  }

  /** La descarga se cortó: esa versión se descarta. */
  failInstall() {
    const worker = this.installing!
    this.installing = null
    worker.become('redundant')
  }

  activate() {
    const worker = this.waiting!
    const old = this.active
    this.waiting = null
    this.active = worker
    old?.become('redundant')
    worker.become('activating')
    worker.become('activated')
  }

  /** Una versión nueva lista y en espera. */
  newVersion(): FakeWorker {
    const worker = this.install()
    this.installed()
    return worker
  }
}

export const activeWorker = () => Object.assign(new FakeWorker(), { state: 'activated' as const })

/**
 * `controlled`: la página ya tenía service worker (no es la de la primera instalación). `setup` prepara el registro
 * antes de que la app lo mire.
 */
export function fakeServiceWorker({ controlled = true, setup }: {
  controlled?: boolean; setup?: (registration: FakeRegistration) => void
} = {}) {
  const registration = new FakeRegistration()
  if (controlled) registration.active = activeWorker()
  setup?.(registration)
  const container = Object.assign(new EventTarget(), { controller: controlled ? registration.active : null })
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: container })
  const reload = vi.fn()
  const stopWatching = watchUpdates(registration as unknown as ServiceWorkerRegistration, reload)
  const stop = () => {
    stopWatching()
    Reflect.deleteProperty(navigator, 'serviceWorker')
  }
  return { registration, container, reload, stop }
}
