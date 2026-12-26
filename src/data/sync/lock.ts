/** Turnos entre pestañas (Web Locks), con una espera máxima: una pestaña congelada no deja a las demás colgadas. */
const WAIT_MS = 45_000

export const locksOf = (): LockManager | undefined => (globalThis.navigator as Navigator | undefined)?.locks

/**
 * Corre `run` cuando le toca. El límite es solo para la espera: lo ya empezado no se corta. Si el turno no llega,
 * devuelve lo que diga `gaveUp`.
 */
export async function withLock<T>(locks: LockManager, name: string, run: () => Promise<T>, gaveUp: () => T): Promise<T> {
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
