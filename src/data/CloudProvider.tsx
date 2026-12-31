import { useMemo, type ReactNode } from 'react'
import { answer, cancelQuestion, changePassword, enter, leave, noticeNoAccess, reenter, type Context } from './accounts/session'
import type { Account } from './accounts/device'
import { appCloud, CloudContext, useCloudContext, type Cloud } from './cloudContext'
import { retrySync } from './sync/cloud'

export function CloudProvider({
  db = appCloud.db, api = appCloud.api, accounts = appCloud.accounts, account = appCloud.account, reload = appCloud.reload,
  phone = appCloud.phone, children,
}: Partial<Cloud> & { children: ReactNode }) {
  const value = useMemo(
    () => ({ db, api, accounts, account, reload, phone }), [db, api, accounts, account, reload, phone],
  )
  return <CloudContext.Provider value={value}>{children}</CloudContext.Provider>
}

/** The requests for links and "Personas": they change nothing on the device (see `accounts/client.ts`). */
export const useAccountsApi = () => useCloudContext().accounts

/** The page's account and what can be done with it (see `accounts/session.ts`). */
export function useAccount() {
  const { db, api, accounts, account, reload, phone } = useCloudContext()
  return useMemo(() => {
    const context: Context = { db, api, accounts, account, reload, phone }
    return {
      account,
      enter: (username: string, password: string) => enter(context, username, password),
      answer: (asked: Account, join: boolean) => answer(context, asked, join),
      cancelQuestion: () => cancelQuestion(context),
      reenter: (password: string) => reenter(context, password),
      leave: () => leave(context),
      changePassword: (current: string, next: string) => changePassword(context, current, next),
      noticeNoAccess: (error: unknown) => noticeNoAccess(context, error),
      syncNow: () => retrySync(db, api),
    }
  }, [db, api, accounts, account, reload, phone])
}
