/** Conectar y desconectar este dispositivo de la nube. */
import { exportBackup } from '../backupService'
import type { GymDb } from '../db'
import { ApiError, type SyncApi } from './client'
import { syncNow } from './engine'
import { flushLogout, LOGOUT_PENDING, oneAtATime } from './logout'
import type { SyncOutcome } from './protocol'
import { CLOUD_META_KEYS } from './track'

export { CLOUD_META_KEYS } from './track'

/** La copia de cómo estaban los datos antes de conectar por primera vez. No se pisa nunca. */
export const SNAPSHOT_ID = 'antes-de-la-nube'

const APP_VERSION = 'appVersion'

export async function connectCloud(db: GymDb, api: SyncApi, code: string): Promise<'connected' | 'bad_code' | 'offline' | 'server_error'> {
  // con el turno tomado: una salida pendiente que esté en camino termina antes de entrar
  const result = await oneAtATime(db, () => enter(db, api, code), () => 'offline' as const)
  // cómo sale la primera sincronización se ve en el estado
  if (result === 'connected') await syncNow(db, api).catch(() => undefined)
  return result
}

async function enter(db: GymDb, api: SyncApi, code: string): Promise<'connected' | 'bad_code' | 'offline' | 'server_error'> {
  try {
    if (!(await api.login(code))) return 'bad_code'
  } catch (error) {
    return error instanceof ApiError && error.kind === 'offline' ? 'offline' : 'server_error'
  }
  try {
    if (!(await db.snapshots.get(SNAPSHOT_ID))) {
      const backup = await exportBackup(db)
      await db.snapshots.add({ id: SNAPSHOT_ID, createdAt: backup.exportedAt, json: JSON.stringify(backup) })
    }
    await markConnected(db)
  } catch {
    return 'server_error' // sin la copia previa no se conecta
  }
  return 'connected'
}

/** La base queda sincronizando, recién entrada: se va el problema anterior y lo rechazado se reintenta. */
export async function markConnected(db: GymDb): Promise<void> {
  await db.transaction('rw', db.meta, db.outbox, async () => {
    // si ya estaba conectada (se venció el acceso), sigue desde donde iba
    if (!(await db.meta.get('cloudConnectedAt'))) {
      await db.meta.delete('syncCursor')
      await db.meta.put({ key: 'cloudConnectedAt', value: new Date().toISOString() })
    }
    await db.meta.bulkDelete(['syncProblem', LOGOUT_PENDING]) // la salida vieja ya no corresponde
    await unblock(db)
  })
}

/** Lo apartado porque el servidor lo rechazó vuelve a la cola: el servidor o la app pudieron haberse arreglado. */
async function unblock(db: GymDb): Promise<void> {
  await db.outbox.toCollection().modify(annotation => void delete annotation.blocked)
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

/**
 * No borra datos ni pendientes. `lastStamp` se queda, porque las fechas siguientes tienen que seguir por encima, y
 * `serverId` también: si al reconectar la base del servidor es otra, hay que volver a subir todo. La salida queda
 * anotada antes de pedirla, así sin señal (o si se cierra la app) se repite después.
 */
export async function disconnectCloud(db: GymDb, api: SyncApi): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    await db.meta.bulkDelete(CLOUD_META_KEYS.filter(key => key !== 'lastStamp' && key !== 'serverId'))
    await db.meta.put({ key: LOGOUT_PENDING, value: new Date().toISOString() })
  })
  await flushLogout(db, api)
}
