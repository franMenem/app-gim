/** What is done on app startup, and while it is open, for accounts. */
import { GymDb } from '../db'
import { markConnected } from '../sync/cloud'
import { inLine, syncTurn } from '../sync/lock'
import { CLOUD_META_KEYS, CURSOR_PREFIX, SERVER_PREFIX } from '../sync/track'
import type { AccountsApi } from './client'
import { activeAccount, dbNameFor, pendingLogout, setPendingLogout, type Account } from './device'
import { finishTransfer } from './transfer'
import { inTurn, questionOpen } from './turn'

function onVisible(run: () => void): () => void {
  const listener = () => {
    if (document.visibilityState === 'visible') run()
  }
  document.addEventListener('visibilitychange', listener)
  return () => document.removeEventListener('visibilitychange', listener)
}

/**
 * The page opened the database of `current`: if another tab signs in or out, it reloads. On becoming visible again it
 * checks again, because a sleeping tab can miss the message. Returns how to stop watching.
 */
export function watchAccount(current: Account | undefined, reload: () => void): () => void {
  const check = () => {
    if (activeAccount()?.id !== current?.id) reload()
  }
  window.addEventListener('storage', check)
  const unwatch = onVisible(check)
  return () => {
    window.removeEventListener('storage', check)
    unwatch()
  }
}

/**
 * The logout waits for that account's sync turn: a response in flight in another tab, not yet
 * reloaded, would put back the cookie just deleted. Returns `false` if the turn did not come.
 */
function logoutInTurn(accounts: AccountsApi, accountId: string): Promise<boolean> {
  const run = async () => {
    await accounts.logout(accountId)
    return true
  }
  return inLine(syncTurn(dbNameFor({ id: accountId })), run, () => false)
}

/**
 * Sends the recorded logout, if any, and deletes it once the server receives it. It does not ask for the `cuentas` turn
 * or look at the questions: the caller is already in that turn. The sync one always goes inside that one, never the
 * other way round.
 */
export async function sendPendingLogout(accounts: AccountsApi, storage?: Storage): Promise<void> {
  const accountId = pendingLogout(storage)
  if (accountId === undefined) return
  try {
    // the one for the active account only remains if the app closed right while activating it: sending it would
    // close the new session
    if (accountId !== activeAccount(storage)?.id && !(await logoutInTurn(accounts, accountId))) return
    // while it was being sent another one may have been recorded: that one is still missing
    if (pendingLogout(storage) === accountId) setPendingLogout(undefined, storage)
  } catch {
    // offline or with the server down: left for next time
  }
}

/** Sends any logout left pending. With an open question it waits: that session can still be used. */
export async function retryLogout(accounts: AccountsApi, storage?: Storage): Promise<void> {
  if (pendingLogout(storage) === undefined) return
  await inTurn(async () => {
    if (!(await questionOpen())) await sendPendingLogout(accounts, storage)
  }, () => undefined)
}

/**
 * The browser can delete IndexedDB and keep `localStorage`: that leaves an active account with an unconnected database,
 * which would never sync or warn. Runs on startup with an account, before starting to sync.
 */
export async function connectIfNeeded(db: GymDb): Promise<void> {
  if (!(await db.meta.get('cloudConnectedAt'))) await markConnected(db)
}

/** If the app closed between activating the account and emptying the transfer's source, it is finished now. */
export function finishPending(db: GymDb, account: Account): Promise<void> {
  return inTurn(() => finishTransfer(db, account.id, name => new GymDb(name)), () => undefined)
}

/** `retryLogout` now, when the connection comes back and when the page becomes visible again. Returns how to stop. */
export function keepRetryingLogout(accounts: AccountsApi): () => void {
  const retry = () => void retryLogout(accounts).catch(() => undefined)
  retry()
  window.addEventListener('online', retry)
  const unwatch = onVisible(retry)
  return () => {
    window.removeEventListener('online', retry)
    unwatch()
  }
}

/**
 * The guest space never syncs: the marks of earlier connections are removed. `lastStamp` stays, because the
 * following dates have to stay above it.
 */
export async function cleanGuest(db: GymDb): Promise<void> {
  // `logoutPending` was the pending logout of the code-based connections
  const marks = await db.meta.where('key').startsWith(CURSOR_PREFIX).or('key').startsWith(SERVER_PREFIX).primaryKeys()
  await db.meta.bulkDelete([...CLOUD_META_KEYS.filter(key => key !== 'lastStamp'), ...marks, 'logoutPending'])
}
