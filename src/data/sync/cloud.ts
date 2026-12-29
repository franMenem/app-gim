/** Dejar una base sincronizando, y reintentar lo que el servidor rechazó. */
import type { GymDb } from '../db'
import type { SyncApi } from './client'
import { syncNow } from './engine'
import type { SyncOutcome } from './protocol'
import { CURSOR_KEY } from './track'

const APP_VERSION = 'appVersion'

/** La base queda sincronizando, recién entrada: se va el problema anterior y lo rechazado se reintenta. */
export async function markConnected(db: GymDb): Promise<void> {
  await db.transaction('rw', db.meta, db.outbox, async () => {
    // si ya estaba conectada (se venció el acceso), sigue desde donde iba
    if (!(await db.meta.get('cloudConnectedAt'))) {
      await db.meta.delete(CURSOR_KEY)
      await db.meta.put({ key: 'cloudConnectedAt', value: new Date().toISOString() })
    }
    await db.meta.delete('syncProblem')
    await unblock(db)
  })
}

/** Lo apartado porque el servidor lo rechazó vuelve a la cola: el servidor o la app pudieron haberse arreglado. */
async function unblock(db: GymDb): Promise<void> {
  // solo lo apartado: `modify` sobre todo fallaría en una anotación sin valor
  await db.outbox.filter(annotation => annotation?.blocked !== undefined).modify(annotation => void delete annotation.blocked)
}

/** "Sincronizar ahora": reintenta también lo rechazado. */
export async function retrySync(db: GymDb, api: SyncApi): Promise<SyncOutcome> {
  await unblock(db)
  return syncNow(db, api)
}

/** Al arrancar una versión nueva de la app se reintenta lo rechazado, una sola vez. */
export async function retryAfterUpdate(db: GymDb, version: string): Promise<void> {
  await db.transaction('rw', db.meta, db.outbox, async () => {
    if ((await db.meta.get(APP_VERSION))?.value === version) return
    await unblock(db)
    await db.meta.put({ key: APP_VERSION, value: version })
  })
}
