/**
 * Turns across tabs (Web Locks), with a maximum wait: a frozen tab does not leave the others hanging. Without
 * Web Locks, they queue within this page.
 */
const WAIT_MS = 45_000

const queues = new Map<string, Promise<unknown>>()

/** A database's sync turn: taken by the run, by what waits for it and by its account's logout. */
export const syncTurn = (dbName: string) => `sync:${dbName}`

export const locksOf = (): LockManager | undefined => (globalThis.navigator as Navigator | undefined)?.locks

/** The turn `name`: runs `run` when its turn comes, one at a time. */
export function inLine<T>(name: string, run: () => Promise<T>, gaveUp: () => T): Promise<T> {
  const locks = locksOf()
  if (locks) return withLock(locks, name, run, gaveUp)
  const next = (queues.get(name) ?? Promise.resolve()).then(run)
  queues.set(name, next.catch(() => undefined))
  return next
}

/**
 * The limit is only for the wait: what has already started is not cut. If the turn does not come, it returns
 * whatever `gaveUp` says.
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
