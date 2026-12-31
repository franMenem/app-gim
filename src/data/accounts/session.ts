/**
 * Sign in, answer "¿Son tuyas?", sign in again, sign out and change the password. One person's data never
 * ends up in another's account, and the app can be closed after any step:
 *
 * - on accepting the password the pending logout is recorded, and it is deleted only once the account is activated:
 *   that way the server session is not left open without an owner;
 * - while there is an unanswered question `holdQuestion` is held, and nobody else signs in, signs out
 *   or sends that logout;
 * - switching databases reloads the page (`reload`), and a page left on another account touches nothing.
 *
 * Everything except changing the password goes in the `cuentas` turn, which is not reentrant.
 */
import { OpenSessionError } from '../backupService'
import { findOpenSession, GymDb } from '../db'
import { markConnected } from '../sync/cloud'
import type { SyncApi } from '../sync/client'
import { syncNow, whileIdle } from '../sync/engine'
import { sendPendingLogout } from './boot'
import { AccountError, type AccountsApi } from './client'
import { activeAccount, dbNameFor, setActiveAccount, setPendingLogout, type Account } from './device'
import type { PhoneReminders } from '../reminders/phone'
import { copyInto, finishTransfer, offerFor, reserve, restoreReserve, type Offer } from './transfer'
import { holdQuestion, inTurn, questionOpen } from './turn'

/** `db` and `account` are the page's: the database it opened on load. */
export type Context = {
  db: GymDb; account?: Account; accounts: AccountsApi; api: SyncApi; reload(): void; storage?: Storage
  openDb?(name: string): GymDb
  phone?: Pick<PhoneReminders, 'leave' | 'accessRenewed'>
}
type Counts = NonNullable<Offer['free']>
/** `asking`: this page's question is still open and can be answered again. */
type Failed = { kind: 'failed'; text: string; asking?: true }
export type Entered =
  | { kind: 'entered' } // the reload has already been requested
  | { kind: 'ask'; account: Account; counts: Counts } // "¿Son tuyas?"
  | { kind: 'recreated'; account: Account } // the username is now another account
  | { kind: 'same' } // access was restored, without reloading
  | { kind: 'unchanged' } // "No" on a recreated account
  | Failed

const OPEN_ENTER = 'Terminá o descartá el entrenamiento antes de entrar.'
const OPEN_LEAVE = 'Terminá o descartá el entrenamiento antes de salir.'
const QUESTION_ELSEWHERE = 'Hay una pregunta sin contestar en otra pestaña. Contestala primero.'
const CHANGED_ELSEWHERE = 'La cuenta cambió en otra pestaña. Recargá la app.'
const ALREADY_IN = 'Para entrar con otra cuenta, primero salí.'
const QUESTION_GONE = 'Volvé a entrar con tu contraseña.'
const NOT_COPIED = 'No se pudieron sumar tus datos. No se cambió nada.'
const NOT_ENTERED = 'No se pudo entrar. Probá de nuevo.'
const NOT_LEFT = 'No se pudo salir. Probá de nuevo.'
const BUSY = 'La app está ocupada en otra pestaña. Probá de nuevo.'
const UNCONFIRMED = 'No se pudo confirmar el cambio. Si te pide la contraseña, probá primero con la nueva.'

const failed = (text: string): Failed => ({ kind: 'failed', text })
const stillAsking = (text: string): Failed => ({ ...failed(text), asking: true })

/** The question each page is showing (the page is recognised by its database). */
const questions = new WeakMap<GymDb, { accountId: string; release: () => void }>()

function closeQuestion(c: Context): void {
  questions.get(c.db)?.release()
  questions.delete(c.db)
}

async function ask(c: Context, accountId: string): Promise<void> {
  questions.set(c.db, { accountId, release: await holdQuestion() })
  setPendingLogout(accountId, c.storage)
}

const openDbOf = (c: Context) => c.openDb ?? ((name: string) => new GymDb(name))
const hasOpenSession = async (db: GymDb) => (await findOpenSession(db)) !== undefined

/** Why this page cannot start a step, or nothing. Runs inside the turn and before any request. */
async function blocked(c: Context): Promise<Failed | undefined> {
  if (await questionOpen()) return failed(QUESTION_ELSEWHERE)
  return stale(c)
}

/** Another tab signed in or out and this one has not reloaded yet. */
function stale(c: Context): Failed | undefined {
  if (activeAccount(c.storage)?.id === c.account?.id) return undefined
  c.reload()
  return failed(CHANGED_ELSEWHERE)
}

/** Runs a step in the turn. Any unforeseen failure releases the question and reports `text`. */
function step<T>(c: Context, text: string, run: () => Promise<T>, busy = () => failed(BUSY)): Promise<T | Failed> {
  return inTurn<T | Failed>(async () => {
    try {
      return await run()
    } catch {
      closeQuestion(c)
      return failed(text)
    }
  }, busy)
}

async function login(c: Context, username: string, password: string): Promise<Account | Failed> {
  try {
    return await c.accounts.login(username, password)
  } catch (error) {
    return failed(error instanceof AccountError ? error.text : NOT_ENTERED)
  }
}

/** Moves what is reserved to the account (and with `own+free`, what is nobody's). If it cannot, all stays as it was. */
async function moveInto(c: Context, account: Account, what: 'own' | 'own+free'): Promise<void> {
  const previous = await reserve(c.db, account.id, what, account.isOwner)
  const target = openDbOf(c)(dbNameFor(account))
  try {
    await copyInto(c.db, target, account.id)
  } catch (error) {
    await restoreReserve(c.db, account.id, previous)
    throw error
  } finally {
    target.close()
  }
}

async function activate(c: Context, account: Account): Promise<Entered> {
  const openDb = openDbOf(c)
  const target = openDb(dbNameFor(account))
  try {
    await markConnected(target)
    setActiveAccount(account, c.storage)
    // already signed in: if anything below fails, startup fixes it
    try {
      setPendingLogout(undefined, c.storage)
      await finishTransfer(target, account.id, openDb)
    } catch {
      // `retryLogout` discards the active account's logout and `finishPending` finishes the transfer
    }
  } finally {
    target.close()
  }
  closeQuestion(c)
  c.reload()
  return { kind: 'entered' }
}

/** From the guest space. */
export function enter(c: Context, username: string, password: string): Promise<Entered> {
  return step(c, NOT_ENTERED, async (): Promise<Entered> => {
    const stop = await blocked(c)
    if (stop) return stop
    if (c.account) return failed(ALREADY_IN)
    if (await hasOpenSession(c.db)) return failed(OPEN_ENTER)
    const account = await login(c, username, password)
    if ('kind' in account) return account

    await ask(c, account.id)
    const offer = await offerFor(c.db, account.id, account.isOwner)
    // a cut transfer of this same account already had its "yes": it is completed without asking
    if (offer.reserved) {
      try {
        await moveInto(c, account, 'own')
      } catch (error) {
        closeQuestion(c)
        return failed(error instanceof OpenSessionError ? OPEN_ENTER : NOT_COPIED)
      }
    }
    if (offer.free) return { kind: 'ask', account, counts: offer.free }
    return activate(c, account)
  })
}

/** The answer to `ask` ("¿Son tuyas?") or to `recreated` ("¿Sumarle lo que hay en este teléfono?"). */
export function answer(c: Context, account: Account, join: boolean): Promise<Entered> {
  return step(c, NOT_ENTERED, async (): Promise<Entered> => {
    const changed = stale(c)
    if (changed) {
      closeQuestion(c)
      return changed
    }
    if (questions.get(c.db)?.accountId !== account.id) return failed(QUESTION_GONE)
    // on a recreated account, "no" leaves everything as it was and closes the new one's session
    if (c.account && !join) {
      await sendPendingLogout(c.accounts, c.storage)
      closeQuestion(c)
      return { kind: 'unchanged' }
    }
    // the question stays open: finish the session and then answer
    if (await hasOpenSession(c.db)) return stillAsking(OPEN_ENTER)
    // even with "no", one's own transfer is finished: otherwise, on emptying the source, what changed while the
    // question was open would be left unreserved
    const what = join ? 'own+free' : (await offerFor(c.db, account.id, account.isOwner)).reserved ? 'own' : undefined
    if (what) {
      try {
        await moveInto(c, account, what)
      } catch (error) {
        if (error instanceof OpenSessionError) return stillAsking(OPEN_ENTER)
        closeQuestion(c)
        return failed(NOT_COPIED)
      }
    }
    return activate(c, account)
  }, () => (questions.has(c.db) ? stillAsking(BUSY) : failed(BUSY)))
}

/** The password of the active account, when access expired. It does not switch databases, so it ignores sessions. */
export function reenter(c: Context, password: string): Promise<Entered> {
  return step(c, NOT_ENTERED, async (): Promise<Entered> => {
    const stop = await blocked(c)
    if (stop) return stop
    if (!c.account) return failed(CHANGED_ELSEWHERE)
    const account = await login(c, c.account.username, password)
    if ('kind' in account) return account
    if (account.id !== c.account.id) {
      await ask(c, account.id)
      return { kind: 'recreated', account }
    }
    setPendingLogout(undefined, c.storage) // the new cookie replaces the one that was still to be closed
    await markConnected(c.db)
    setActiveAccount(account, c.storage)
    void syncNow(c.db, c.api).catch(() => undefined)
    c.phone?.accessRenewed()
    return { kind: 'same' }
  })
}

/** Works offline: the server session is closed after reloading. The account's database is not touched. */
export function leave(c: Context): Promise<{ kind: 'left' } | Failed> {
  return step(c, NOT_LEFT, async (): Promise<{ kind: 'left' } | Failed> => {
    const stop = await blocked(c)
    if (stop) return stop
    if (!c.account) return failed(CHANGED_ELSEWHERE)
    if (await hasOpenSession(c.db)) return failed(OPEN_LEAVE)
    // still with this account's cookie; failing does not prevent signing out
    await c.phone?.leave().catch(() => undefined)
    setPendingLogout(c.account.id, c.storage)
    setActiveAccount(undefined, c.storage)
    c.reload()
    return { kind: 'left' }
  })
}

/** Left the screen without answering. */
export function cancelQuestion(c: Context): Promise<void> {
  return inTurn(async () => {
    if (!questions.has(c.db)) return
    closeQuestion(c)
    await sendPendingLogout(c.accounts, c.storage)
  // even without the turn it is released, or nobody could sign in or out until reloading; the logout is sent by
  // `retryLogout`
  }, () => closeQuestion(c))
}

/**
 * A request that gave `no_access`: syncing records it, and "Cuenta" asks for the password without waiting for the
 * next sync.
 */
export function noticeNoAccess({ db, api }: Pick<Context, 'db' | 'api'>, error: unknown): void {
  if (error instanceof AccountError && error.code === 'no_access') void syncNow(db, api).catch(() => undefined)
}

/** Waits for the sync in progress: its delayed response would put the old cookie back. */
export async function changePassword(c: Context, current: string, next: string): Promise<{ kind: 'changed' } | Failed> {
  try {
    await whileIdle(c.db, () => c.accounts.changePassword(current, next))
    c.phone?.accessRenewed()
    return { kind: 'changed' }
  } catch (error) {
    if (!(error instanceof AccountError)) return failed(BUSY)
    noticeNoAccess(c, error)
    // with no response, the server may have done it anyway
    const unconfirmed = error.code === 'offline' || error.code === 'server_error'
    if (unconfirmed) c.phone?.accessRenewed()
    return failed(unconfirmed ? UNCONFIRMED : error.text)
  }
}
