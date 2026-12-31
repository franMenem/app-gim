/**
 * What the device remembers outside the databases, in `localStorage`. Does not import `db.ts`: this file decides which
 * database that one opens.
 */
export type Account = { id: string; username: string; isOwner: boolean }

/** The original database: now it is the guest space. */
export const GUEST_DB = 'app-gimnasio'
export const ACTIVE_ACCOUNT_KEY = 'cuentaActiva'
const PENDING_LOGOUT_KEY = 'salidaPendiente'

export const dbNameFor = (account: Pick<Account, 'id'> | undefined): string => (account ? `${GUEST_DB}:${account.id}` : GUEST_DB)

/** Safari can throw just by naming `localStorage`: that is why it is taken inside each function. */
const storageOr = (storage: Storage | undefined): Storage => storage ?? localStorage

export function activeAccount(storage?: Storage): Account | undefined {
  try {
    const saved = JSON.parse(storageOr(storage).getItem(ACTIVE_ACCOUNT_KEY) ?? 'null') as Partial<Account> | null
    const { id, username, isOwner } = saved ?? {}
    if (!id || typeof id !== 'string' || typeof username !== 'string' || typeof isOwner !== 'boolean') return undefined
    return { id, username, isOwner }
  } catch {
    return undefined
  }
}

function write(key: string, value: string | undefined, storage: Storage | undefined): void {
  if (value === undefined) storageOr(storage).removeItem(key)
  else storageOr(storage).setItem(key, value)
}

/** Throws if it could not be saved. */
export function setActiveAccount(account: Account | undefined, storage?: Storage): void {
  write(ACTIVE_ACCOUNT_KEY, account && JSON.stringify(account), storage)
}

/** The account whose server logout is still to be sent. */
export function pendingLogout(storage?: Storage): string | undefined {
  try {
    return storageOr(storage).getItem(PENDING_LOGOUT_KEY) || undefined
  } catch {
    return undefined
  }
}

export function setPendingLogout(accountId: string | undefined, storage?: Storage): void {
  write(PENDING_LOGOUT_KEY, accountId, storage)
}
