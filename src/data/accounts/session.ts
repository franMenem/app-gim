/**
 * Entrar, contestar "¿Son tuyas?", volver a entrar, salir y cambiar la contraseña. Los datos de una persona nunca
 * terminan en la cuenta de otra, y la app se puede cerrar después de cualquier paso:
 *
 * - al aceptar la contraseña se anota la salida pendiente, y se borra recién con la cuenta activada: así la sesión del
 *   servidor no queda abierta sin dueño;
 * - mientras hay una pregunta sin contestar se retiene `holdQuestion`, y nadie más entra, sale ni manda esa salida;
 * - cambiar de base recarga la página (`reload`), y una página que quedó en otra cuenta no toca nada.
 *
 * Todo menos cambiar la contraseña va en el turno `cuentas`, que no es reentrante.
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

/** `db` y `account` son los de la página: la base que abrió al cargar. */
export type Context = {
  db: GymDb; account?: Account; accounts: AccountsApi; api: SyncApi; reload(): void; storage?: Storage
  openDb?(name: string): GymDb
  phone?: Pick<PhoneReminders, 'leave' | 'accessRenewed'>
}
type Counts = NonNullable<Offer['free']>
/** `asking`: la pregunta de esta página sigue abierta y se puede volver a contestar. */
type Failed = { kind: 'failed'; text: string; asking?: true }
export type Entered =
  | { kind: 'entered' } // ya se pidió la recarga
  | { kind: 'ask'; account: Account; counts: Counts } // "¿Son tuyas?"
  | { kind: 'recreated'; account: Account } // el usuario ahora es otra cuenta
  | { kind: 'same' } // se repuso el acceso, sin recargar
  | { kind: 'unchanged' } // "No" en una cuenta recreada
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

/** La pregunta que está mostrando cada página (se la reconoce por su base). */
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

/** Por qué esta página no puede empezar un paso, o nada. Va dentro del turno y antes de cualquier pedido. */
async function blocked(c: Context): Promise<Failed | undefined> {
  if (await questionOpen()) return failed(QUESTION_ELSEWHERE)
  return stale(c)
}

/** Otra pestaña entró o salió y esta todavía no se recargó. */
function stale(c: Context): Failed | undefined {
  if (activeAccount(c.storage)?.id === c.account?.id) return undefined
  c.reload()
  return failed(CHANGED_ELSEWHERE)
}

/** Corre un paso en el turno. Lo que falle sin estar previsto suelta la pregunta y avisa con `text`. */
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

/** Pasa a la cuenta lo reservado (y con `own+free`, lo que no es de nadie). Si no se puede, todo queda como estaba. */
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
    // ya está adentro: si algo de lo que sigue falla, lo arregla el arranque
    try {
      setPendingLogout(undefined, c.storage)
      await finishTransfer(target, account.id, openDb)
    } catch {
      // `retryLogout` descarta la salida de la cuenta activa y `finishPending` termina el traspaso
    }
  } finally {
    target.close()
  }
  closeQuestion(c)
  c.reload()
  return { kind: 'entered' }
}

/** Desde el espacio sin cuenta. */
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
    // un traspaso cortado de esta misma cuenta ya tuvo su "sí": se completa sin preguntar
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

/** La respuesta a `ask` ("¿Son tuyas?") o a `recreated` ("¿Sumarle lo que hay en este teléfono?"). */
export function answer(c: Context, account: Account, join: boolean): Promise<Entered> {
  return step(c, NOT_ENTERED, async (): Promise<Entered> => {
    const changed = stale(c)
    if (changed) {
      closeQuestion(c)
      return changed
    }
    if (questions.get(c.db)?.accountId !== account.id) return failed(QUESTION_GONE)
    // en una cuenta recreada, "no" deja todo como estaba y cierra la sesión de la nueva
    if (c.account && !join) {
      await sendPendingLogout(c.accounts, c.storage)
      closeQuestion(c)
      return { kind: 'unchanged' }
    }
    // la pregunta sigue abierta: termina la sesión y contesta
    if (await hasOpenSession(c.db)) return stillAsking(OPEN_ENTER)
    // con "no" igual se termina un traspaso propio: lo que cambió mientras se preguntaba quedaría libre al vaciarlo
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

/** La contraseña de la cuenta activa, cuando se venció el acceso. No cambia de base, así que no mira las sesiones. */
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
    setPendingLogout(undefined, c.storage) // la cookie nueva reemplaza a la que faltaba cerrar
    await markConnected(c.db)
    setActiveAccount(account, c.storage)
    void syncNow(c.db, c.api).catch(() => undefined)
    c.phone?.accessRenewed()
    return { kind: 'same' }
  })
}

/** Funciona sin señal: la sesión del servidor se cierra después de recargar. La base de la cuenta no se toca. */
export function leave(c: Context): Promise<{ kind: 'left' } | Failed> {
  return step(c, NOT_LEFT, async (): Promise<{ kind: 'left' } | Failed> => {
    const stop = await blocked(c)
    if (stop) return stop
    if (!c.account) return failed(CHANGED_ELSEWHERE)
    if (await hasOpenSession(c.db)) return failed(OPEN_LEAVE)
    // todavía con la cookie de esta cuenta; que falle no impide salir
    await c.phone?.leave().catch(() => undefined)
    setPendingLogout(c.account.id, c.storage)
    setActiveAccount(undefined, c.storage)
    c.reload()
    return { kind: 'left' }
  })
}

/** Se fue de la pantalla sin contestar. */
export function cancelQuestion(c: Context): Promise<void> {
  return inTurn(async () => {
    if (!questions.has(c.db)) return
    closeQuestion(c)
    await sendPendingLogout(c.accounts, c.storage)
  // sin turno igual se suelta, o nadie podría entrar ni salir hasta recargar; la salida la manda `retryLogout`
  }, () => closeQuestion(c))
}

/** Un pedido que dio `no_access`: sincronizar lo anota y Cuenta pide la contraseña sin esperar a la próxima. */
export function noticeNoAccess({ db, api }: Pick<Context, 'db' | 'api'>, error: unknown): void {
  if (error instanceof AccountError && error.code === 'no_access') void syncNow(db, api).catch(() => undefined)
}

/** Espera a la sincronización en curso: su respuesta, demorada, repondría la cookie vieja. */
export async function changePassword(c: Context, current: string, next: string): Promise<{ kind: 'changed' } | Failed> {
  try {
    await whileIdle(c.db, () => c.accounts.changePassword(current, next))
    c.phone?.accessRenewed()
    return { kind: 'changed' }
  } catch (error) {
    if (!(error instanceof AccountError)) return failed(BUSY)
    noticeNoAccess(c, error)
    // sin respuesta, el servidor pudo haberlo hecho igual
    const unconfirmed = error.code === 'offline' || error.code === 'server_error'
    if (unconfirmed) c.phone?.accessRenewed()
    return failed(unconfirmed ? UNCONFIRMED : error.text)
  }
}
