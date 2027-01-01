/** Which database and which server the account works with. Without `CloudProvider`, the app's. */
import { createContext, useContext } from 'react'
import { createAccountsApi, type AccountsApi } from './accounts/client'
import type { Account } from './accounts/device'
import { db, dbAccount, type GymDb } from './db'
import { createRemindersApi } from './reminders/client'
import { createPhoneReminders, type PhoneReminders } from './reminders/phone'
import { createSyncApi, type SyncApi } from './sync/client'
import { syncNow } from './sync/engine'
import { createPost } from './sync/http'

export type Cloud = {
  db: GymDb; api: SyncApi; accounts: AccountsApi; account?: Account; reload(): void; phone: PhoneReminders
}

const post = createPost(dbAccount?.id)
const api = createSyncApi(post)
const phone = createPhoneReminders({
  accountId: dbAccount?.id,
  api: createRemindersApi(post),
  // syncing records it and "Cuenta" asks for the password
  onNoAccess: () => void syncNow(db, api).catch(() => undefined),
})

export const appCloud: Cloud = {
  db, api, accounts: createAccountsApi(post), account: dbAccount, reload: () => location.reload(), phone,
}
export const CloudContext = createContext<Cloud>(appCloud)
export const useCloudContext = (): Cloud => useContext(CloudContext)
