import { useMemo, type ReactNode } from 'react'
import { appCloud, CloudContext, useCloudContext } from './cloudContext'
import type { GymDb } from './db'
import { connectCloud, disconnectCloud } from './sync/cloud'
import type { SyncApi } from './sync/client'
import { syncNow } from './sync/engine'

export function CloudProvider({ db = appCloud.db, api = appCloud.api, children }: { db?: GymDb; api?: SyncApi; children: ReactNode }) {
  const value = useMemo(() => ({ db, api }), [db, api])
  return <CloudContext.Provider value={value}>{children}</CloudContext.Provider>
}

/** Las acciones de la nube para las pantallas. */
export function useCloud() {
  const { db, api } = useCloudContext()
  return useMemo(() => ({
    connect: (code: string) => connectCloud(db, api, code),
    disconnect: () => disconnectCloud(db, api),
    syncNow: () => syncNow(db, api),
  }), [db, api])
}
