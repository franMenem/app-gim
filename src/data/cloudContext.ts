/** Con qué base y contra qué servidor trabaja la cuenta. Sin `CloudProvider`, los de la app. */
import { createContext, useContext } from 'react'
import { createAccountsApi, type AccountsApi } from './accounts/client'
import type { Account } from './accounts/device'
import { db, dbAccount, type GymDb } from './db'
import { createSyncApi, type SyncApi } from './sync/client'
import { createPost } from './sync/http'

export type Cloud = { db: GymDb; api: SyncApi; accounts: AccountsApi; account?: Account; reload(): void }

const post = createPost(dbAccount?.id)

export const appCloud: Cloud = {
  db, api: createSyncApi(post), accounts: createAccountsApi(post), account: dbAccount, reload: () => location.reload(),
}
export const CloudContext = createContext<Cloud>(appCloud)
export const useCloudContext = (): Cloud => useContext(CloudContext)
