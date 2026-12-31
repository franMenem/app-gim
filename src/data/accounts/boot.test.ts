import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { installFakeLocks } from '../../test/fakeLocks'
import { GymDb } from '../db'
import { sampleDraft } from '../testFixtures'
import { createRoutineRepo } from '../dexie/routines'
import { cleanGuest, finishPending, keepRetryingLogout, retryLogout, watchAccount } from './boot'
import { AccountError, type AccountsApi } from './client'
import { pendingLogout, setActiveAccount, setPendingLogout } from './device'
import { CURSOR_KEY } from '../sync/track'

const ana = { id: 'a1', username: 'ana', isOwner: false }
const beto = { id: 'b2', username: 'beto', isOwner: false }

/** Only `logout`, which is the only thing startup uses. */
function accountsWith(logout: (id: string) => Promise<void>) {
  const spy = vi.fn(logout)
  return { spy, accounts: { logout: spy } as unknown as AccountsApi }
}

const visibility = (state: DocumentVisibilityState) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  document.dispatchEvent(new Event('visibilitychange'))
}
const settle = () => new Promise(resolve => setTimeout(resolve, 20))

let stop: (() => void) | undefined
let uninstall: (() => void) | undefined
beforeEach(() => localStorage.clear())
afterEach(() => {
  stop?.()
  stop = undefined
  uninstall?.()
  uninstall = undefined
  Reflect.deleteProperty(document, 'visibilityState')
})

describe('watchAccount', () => {
  test('otra pestaña cambia la cuenta → recarga; la misma cuenta otra vez → no', () => {
    setActiveAccount(ana)
    const reload = vi.fn()
    stop = watchAccount(ana, reload)
    setActiveAccount({ ...ana })
    window.dispatchEvent(new StorageEvent('storage'))
    expect(reload).not.toHaveBeenCalled()
    setActiveAccount(beto)
    window.dispatchEvent(new StorageEvent('storage'))
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test('entrar desde el espacio sin cuenta, o salir, también recarga', () => {
    const reload = vi.fn()
    stop = watchAccount(undefined, reload)
    window.dispatchEvent(new StorageEvent('storage'))
    expect(reload).not.toHaveBeenCalled()
    setActiveAccount(ana)
    window.dispatchEvent(new StorageEvent('storage'))
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test('al volver a verse la página con otra cuenta activa → recarga', () => {
    setActiveAccount(ana)
    const reload = vi.fn()
    stop = watchAccount(ana, reload)
    visibility('visible')
    expect(reload).not.toHaveBeenCalled()
    setActiveAccount(undefined)
    visibility('hidden')
    expect(reload).not.toHaveBeenCalled()
    visibility('visible')
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test('al soltarlo deja de mirar', () => {
    const reload = vi.fn()
    watchAccount(undefined, reload)()
    setActiveAccount(ana)
    window.dispatchEvent(new StorageEvent('storage'))
    visibility('visible')
    expect(reload).not.toHaveBeenCalled()
  })
})

describe('la salida pendiente', () => {
  test('se borra con 204 o 401 y queda si no hay señal', async () => {
    // the client already treats 204 and 401 as success: here that arrives as a normal completion
    let online = false
    const { spy, accounts } = accountsWith(async () => {
      if (!online) throw new AccountError('offline', '')
    })
    setPendingLogout('a1')
    await retryLogout(accounts)
    expect(pendingLogout()).toBe('a1')
    online = true
    await retryLogout(accounts)
    expect(pendingLogout()).toBeUndefined()
    expect(spy.mock.calls).toEqual([['a1'], ['a1']])
    await retryLogout(accounts)
    expect(spy).toHaveBeenCalledTimes(2)
  })

  test('si el turno de sincronización de esa cuenta no llega, la salida sigue anotada', async () => {
    uninstall = installFakeLocks()
    // another frozen tab kept the turn: the wait cuts itself off (the test `navigator.locks` does not do that)
    const request = navigator.locks.request.bind(navigator.locks) as (...args: unknown[]) => Promise<unknown>
    const stuck = vi.fn((...args: unknown[]) => args[0] !== 'sync:app-gimnasio:a1'
      ? request(...args)
      : new Promise((_, reject) => (args[1] as LockOptions).signal!.addEventListener('abort', () => reject(new Error('abort')))))
    Object.assign(navigator.locks, { request: stuck })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      setPendingLogout('a1')
      const { spy, accounts } = accountsWith(async () => undefined)
      const retrying = retryLogout(accounts)
      await vi.advanceTimersByTimeAsync(60_000)
      await retrying
      expect(spy).not.toHaveBeenCalled()
      expect(pendingLogout()).toBe('a1')
    } finally {
      vi.useRealTimers()
    }
  })

  test('si mientras se mandaba se anotó otra, esa queda', async () => {
    setPendingLogout('a1')
    const { accounts } = accountsWith(async () => setPendingLogout('b2'))
    await retryLogout(accounts)
    expect(pendingLogout()).toBe('b2')
  })

  test('en la página de una cuenta activa, la de otra cuenta se manda igual', async () => {
    setActiveAccount(beto)
    setPendingLogout('a1')
    const { spy, accounts } = accountsWith(async () => undefined)
    await retryLogout(accounts)
    expect(spy.mock.calls).toEqual([['a1']])
    expect(pendingLogout()).toBeUndefined()
  })

  test('al arrancar, la salida pendiente de la cuenta activa se descarta sin mandarla', async () => {
    setActiveAccount(ana)
    setPendingLogout('a1')
    const { spy, accounts } = accountsWith(async () => undefined)
    await retryLogout(accounts)
    expect(spy).not.toHaveBeenCalled()
    expect(pendingLogout()).toBeUndefined()
  })

  test('con una pregunta abierta en otra pestaña, ni `online` ni volver a verse mandan la salida; al cerrarse, sí', async () => {
    uninstall = installFakeLocks()
    let close!: () => void
    const other = navigator.locks.request('cuentas:pregunta', { mode: 'shared' }, () => new Promise<void>(resolve => { close = resolve }))
    await settle()
    setPendingLogout('a1')
    const { spy, accounts } = accountsWith(async () => undefined)
    stop = keepRetryingLogout(accounts)
    window.dispatchEvent(new Event('online'))
    visibility('visible')
    await settle()
    expect(spy).not.toHaveBeenCalled()
    expect(pendingLogout()).toBe('a1')
    close()
    await other
    window.dispatchEvent(new Event('online'))
    await settle()
    expect(spy.mock.calls).toEqual([['a1']])
    expect(pendingLogout()).toBeUndefined()
  })

  test('se manda al arrancar, con `online` y al volver a verse; no escondida ni después de soltarlo', async () => {
    const { spy, accounts } = accountsWith(async () => { throw new AccountError('offline', '') })
    setPendingLogout('a1')
    stop = keepRetryingLogout(accounts)
    await settle()
    expect(spy).toHaveBeenCalledTimes(1)
    window.dispatchEvent(new Event('online'))
    await settle()
    visibility('visible')
    await settle()
    expect(spy).toHaveBeenCalledTimes(3)
    visibility('hidden')
    await settle()
    stop()
    window.dispatchEvent(new Event('online'))
    await settle()
    expect(spy).toHaveBeenCalledTimes(3)
  })
})

test('finishPending espera el turno `cuentas`', async () => {
  uninstall = installFakeLocks()
  let close!: () => void
  const other = navigator.locks.request('cuentas', () => new Promise<void>(resolve => { close = resolve }))
  const db = new GymDb('arranque-con-cuenta')
  await db.meta.put({ key: 'transferFrom', value: JSON.stringify({ name: 'arranque-origen', at: 'x' }) })
  const finishing = finishPending(db, ana)
  await settle()
  expect(await db.meta.get('transferFrom')).toBeDefined()
  close()
  await other
  await finishing
  expect(await db.meta.get('transferFrom')).toBeUndefined()
  db.close()
})

test('cleanGuest saca las marcas de conexión y no toca datos, lastStamp ni las anotaciones de traspaso', async () => {
  const db = new GymDb('arranque-sin-cuenta')
  await createRoutineRepo(db).importDraft(sampleDraft(), 'Mía')
  const marks = ['cloudConnectedAt', CURSOR_KEY, 'syncCursor', 'syncCursor:routines', 'lastSyncAt', 'syncProblem', 'serverId', 'serverId:routines', 'logoutPending']
  const kept = ['lastStamp', 'transfer:a1', 'transferFrom']
  await db.meta.bulkPut([...marks, ...kept].map(key => ({ key, value: `valor-${key}` })))
  const before = { routines: await db.routines.toArray(), outbox: await db.outbox.toArray() }
  await cleanGuest(db)
  for (const key of marks) expect(await db.meta.get(key)).toBeUndefined()
  for (const key of kept) expect((await db.meta.get(key))?.value).toBe(`valor-${key}`)
  expect({ routines: await db.routines.toArray(), outbox: await db.outbox.toArray() }).toEqual(before)
  db.close()
})
