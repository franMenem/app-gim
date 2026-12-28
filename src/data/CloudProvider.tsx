import { useMemo, type ReactNode } from 'react'
import { appCloud, CloudContext, useCloudContext, type Cloud } from './cloudContext'
import { connectCloud, disconnectCloud, retrySync } from './sync/cloud'

export function CloudProvider({
  db = appCloud.db, api = appCloud.api, accounts = appCloud.accounts, account = appCloud.account, reload = appCloud.reload,
  children,
}: Partial<Cloud> & { children: ReactNode }) {
  const value = useMemo(() => ({ db, api, accounts, account, reload }), [db, api, accounts, account, reload])
  return <CloudContext.Provider value={value}>{children}</CloudContext.Provider>
}

/** Las acciones de la nube para las pantallas. */
export function useCloud() {
  const { db, api } = useCloudContext()
  return useMemo(() => ({
    connect: (code: string) => connectCloud(db, api, code),
    disconnect: () => disconnectCloud(db, api),
    syncNow: () => retrySync(db, api),
  }), [db, api])
}
