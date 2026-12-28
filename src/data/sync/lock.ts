/**
 * Turnos entre pestañas (Web Locks), con una espera máxima: una pestaña congelada no deja a las demás colgadas. Sin
 * Web Locks, hacen cola dentro de esta página.
 */
const WAIT_MS = 45_000

const queues = new Map<string, Promise<unknown>>()

/** El turno de sincronización de una base: lo toman la corrida, lo que la espera y la salida de su cuenta. */
export const syncTurn = (dbName: string) => `sync:${dbName}`

export const locksOf = (): LockManager | undefined => (globalThis.navigator as Navigator | undefined)?.locks

/** El turno `name`: corre `run` cuando le toca, de a uno. */
export function inLine<T>(name: string, run: () => Promise<T>, gaveUp: () => T): Promise<T> {
  const locks = locksOf()
  if (locks) return withLock(locks, name, run, gaveUp)
  const next = (queues.get(name) ?? Promise.resolve()).then(run)
  queues.set(name, next.catch(() => undefined))
  return next
}

/**
 * El límite es solo para la espera: lo ya empezado no se corta. Si el turno no llega, devuelve lo que diga `gaveUp`.
 */
async function withLock<T>(locks: LockManager, name: string, run: () => Promise<T>, gaveUp: () => T): Promise<T> {
  const controller = new AbortController()
  let granted = false
  const timer = setTimeout(() => controller.abort(), WAIT_MS)
  try {
    return await (locks.request(name, { signal: controller.signal }, () => {
      granted = true
      clearTimeout(timer)
      return run()
    }) as Promise<T>)
  } catch (error) {
    if (!granted && controller.signal.aborted) return gaveUp()
    throw error
  } finally {
    clearTimeout(timer)
  }
}
