/**
 * La salida pendiente: desconectar sin señal deja la cookie válida, así que el `logout` se repite cuando vuelve.
 * Entrar y salir van de a uno (también entre pestañas): una salida vieja que llegue tarde cerraría la sesión nueva.
 */
import type { GymDb } from '../db'
import type { SyncApi } from './client'
import { locksOf, withLock } from './lock'

export const LOGOUT_PENDING = 'logoutPending'

const queues = new Map<string, Promise<unknown>>()

export function oneAtATime<T>(db: GymDb, run: () => Promise<T>, gaveUp: () => T): Promise<T> {
  const name = `cloud:${db.name}`
  const locks = locksOf()
  if (locks) return withLock(locks, name, run, gaveUp)
  const next = (queues.get(name) ?? Promise.resolve()).then(run)
  queues.set(name, next.catch(() => undefined))
  return next
}

/** Hace el `logout` que esté pendiente, salvo que el dispositivo se haya vuelto a conectar. */
export async function flushLogout(db: GymDb, api: SyncApi): Promise<void> {
  if (!(await db.meta.get(LOGOUT_PENDING))) return
  await oneAtATime(db, async () => {
    if (!(await db.meta.get(LOGOUT_PENDING))) return
    if (!(await db.meta.get('cloudConnectedAt'))) {
      try {
        await api.logout()
      } catch {
        return // sin señal o con el servidor caído: queda para la próxima
      }
    }
    await db.meta.delete(LOGOUT_PENDING)
  }, () => undefined)
}
