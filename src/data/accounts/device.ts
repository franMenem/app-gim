/** Lo que el dispositivo recuerda fuera de las bases, en `localStorage`. No importa `db.ts`: decide qué base abre. */
export type Account = { id: string; username: string; isOwner: boolean }

/** La base de siempre: ahora es el espacio sin cuenta. */
export const GUEST_DB = 'app-gimnasio'
export const ACTIVE_ACCOUNT_KEY = 'cuentaActiva'
const PENDING_LOGOUT_KEY = 'salidaPendiente'

export const dbNameFor = (account: Pick<Account, 'id'> | undefined): string => (account ? `${GUEST_DB}:${account.id}` : GUEST_DB)

/** Safari puede tirar con solo nombrar `localStorage`: por eso se toma adentro de cada función. */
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

/** Lanza si no se pudo guardar. */
export function setActiveAccount(account: Account | undefined, storage?: Storage): void {
  write(ACTIVE_ACCOUNT_KEY, account && JSON.stringify(account), storage)
}

/** La cuenta cuya salida del servidor falta mandar. */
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
