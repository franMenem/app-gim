/** Lo que se hace al arrancar la app, y mientras está abierta, por las cuentas. */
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
 * La página abrió la base de `current`: si otra pestaña entra o sale, se recarga. Al volver a verse se mira de nuevo,
 * porque una pestaña dormida puede perderse el aviso. Devuelve cómo dejar de mirar.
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
 * La salida espera el turno de sincronización de esa cuenta: una respuesta en camino en otra pestaña, que todavía no
 * se recargó, repondría la cookie recién borrada. Devuelve `false` si el turno no llegó.
 */
function logoutInTurn(accounts: AccountsApi, accountId: string): Promise<boolean> {
  const run = async () => {
    await accounts.logout(accountId)
    return true
  }
  return inLine(syncTurn(dbNameFor({ id: accountId })), run, () => false)
}

/**
 * Manda la salida anotada, si hay, y la borra cuando el servidor la recibe. No pide el turno `cuentas` ni mira las
 * preguntas: quien llama ya está en ese turno. El de sincronización va siempre adentro de ese, nunca al revés.
 */
export async function sendPendingLogout(accounts: AccountsApi, storage?: Storage): Promise<void> {
  const accountId = pendingLogout(storage)
  if (accountId === undefined) return
  try {
    // la de la cuenta activa solo queda si la app se cerró justo al activarla: mandarla cerraría la sesión nueva
    if (accountId !== activeAccount(storage)?.id && !(await logoutInTurn(accounts, accountId))) return
    // mientras se mandaba se pudo anotar otra: esa todavía falta
    if (pendingLogout(storage) === accountId) setPendingLogout(undefined, storage)
  } catch {
    // sin señal o con el servidor caído: queda para la próxima
  }
}

/** Manda la salida que haya quedado pendiente. Con una pregunta abierta espera: esa sesión todavía se puede usar. */
export async function retryLogout(accounts: AccountsApi, storage?: Storage): Promise<void> {
  if (pendingLogout(storage) === undefined) return
  await inTurn(async () => {
    if (!(await questionOpen())) await sendPendingLogout(accounts, storage)
  }, () => undefined)
}

/**
 * El navegador puede borrar IndexedDB y conservar `localStorage`: queda una cuenta activa con una base sin conectar,
 * que no sincronizaría nunca ni avisaría. Va al arrancar con cuenta, antes de empezar a sincronizar.
 */
export async function connectIfNeeded(db: GymDb): Promise<void> {
  if (!(await db.meta.get('cloudConnectedAt'))) await markConnected(db)
}

/** Si la app se cerró entre activar la cuenta y vaciar el origen del traspaso, se termina ahora. */
export function finishPending(db: GymDb, account: Account): Promise<void> {
  return inTurn(() => finishTransfer(db, account.id, name => new GymDb(name)), () => undefined)
}

/** `retryLogout` ahora, cuando vuelve la señal y al volver a verse la página. Devuelve cómo dejar de insistir. */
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
 * El espacio sin cuenta nunca sincroniza: se van las marcas de conexiones de antes. `lastStamp` se queda, porque las
 * fechas siguientes tienen que seguir por encima.
 */
export async function cleanGuest(db: GymDb): Promise<void> {
  // `logoutPending` era la salida pendiente de las conexiones por código
  const marks = await db.meta.where('key').startsWith(CURSOR_PREFIX).or('key').startsWith(SERVER_PREFIX).primaryKeys()
  await db.meta.bulkDelete([...CLOUD_META_KEYS.filter(key => key !== 'lastStamp'), ...marks, 'logoutPending'])
}
