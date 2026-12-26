/** Conectar y desconectar este dispositivo de la nube. */
import { exportBackup } from '../backupService'
import type { GymDb } from '../db'
import { ApiError, type SyncApi } from './client'
import { syncNow } from './engine'
import { CLOUD_META_KEYS } from './track'

export { CLOUD_META_KEYS } from './track'

/** La copia de cómo estaban los datos antes de conectar por primera vez. No se pisa nunca. */
export const SNAPSHOT_ID = 'antes-de-la-nube'

export async function connectCloud(db: GymDb, api: SyncApi, code: string): Promise<'connected' | 'bad_code' | 'offline' | 'server_error'> {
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
    await db.transaction('rw', db.meta, async () => {
      // si ya estaba conectado (se venció el acceso), sigue desde donde iba
      if (!(await db.meta.get('cloudConnectedAt'))) {
        await db.meta.delete('syncCursor')
        await db.meta.put({ key: 'cloudConnectedAt', value: new Date().toISOString() })
      }
      await db.meta.delete('syncProblem')
    })
  } catch {
    return 'server_error' // sin la copia previa no se conecta
  }
  // cómo sale la primera sincronización se ve en el estado
  await syncNow(db, api).catch(() => undefined)
  return 'connected'
}

/**
 * No borra datos ni pendientes. `lastStamp` se queda, porque las fechas siguientes tienen que seguir por encima, y
 * `serverId` también: si al reconectar la base del servidor es otra, hay que volver a subir todo.
 */
export async function disconnectCloud(db: GymDb, api: SyncApi): Promise<void> {
  await api.logout().catch(() => undefined) // sin señal igual se desconecta
  await db.meta.bulkDelete(CLOUD_META_KEYS.filter(key => key !== 'lastStamp' && key !== 'serverId'))
}
