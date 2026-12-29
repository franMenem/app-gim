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

/** Los pedidos de los links y de Personas: no cambian nada en el dispositivo (ver `accounts/client.ts`). */
export const useAccountsApi = () => useCloudContext().accounts

/** La cuenta de la página y lo que se puede hacer con ella (ver `accounts/session.ts`). */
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
