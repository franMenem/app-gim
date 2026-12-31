import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  ACTIVE_ACCOUNT_KEY, activeAccount, dbNameFor, GUEST_DB, pendingLogout, setActiveAccount, setPendingLogout,
} from './device'

const ana = { id: 'a1', username: 'ana', isOwner: false }

/** A `localStorage` that throws on everything, as Safari can. */
const broken = new Proxy({} as Storage, { get: () => () => { throw new DOMException('no', 'SecurityError') } })

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

test('as a guest the database is the usual one; with an account, its own', () => {
  expect(GUEST_DB).toBe('app-gimnasio')
  expect(dbNameFor(undefined)).toBe('app-gimnasio')
  expect(dbNameFor(ana)).toBe('app-gimnasio:a1')
})

test("the app's database is that of the account active at load time", async () => {
  vi.resetModules()
  expect((await import('../db')).db.name).toBe('app-gimnasio')
  setActiveAccount(ana)
  vi.resetModules()
  expect((await import('../db')).db.name).toBe('app-gimnasio:a1')
})

describe('the active account', () => {
  test('is saved, read and cleared', () => {
    expect(activeAccount()).toBeUndefined()
    setActiveAccount(ana)
    expect(localStorage.getItem(ACTIVE_ACCOUNT_KEY)).not.toBeNull()
    expect(activeAccount()).toEqual(ana)
    setActiveAccount(undefined)
    expect(activeAccount()).toBeUndefined()
  })

  test.each(['', '{', 'null', '{"id":1}', '{"id":"a"}', '{"id":"","username":"ana","isOwner":false}'])(
    'an unreadable active account (%s) counts as none',
    text => {
      localStorage.setItem(ACTIVE_ACCOUNT_KEY, text)
      expect(activeAccount()).toBeUndefined()
    },
  )

  test('being unable to read does not throw; being unable to save does', () => {
    expect(activeAccount(broken)).toBeUndefined()
    expect(pendingLogout(broken)).toBeUndefined()
    expect(() => setActiveAccount(ana, broken)).toThrow()
    expect(() => setPendingLogout('a1', broken)).toThrow()
  })
})

test('the pending sign-out is saved and cleared', () => {
  expect(pendingLogout()).toBeUndefined()
  setPendingLogout('a1')
  expect(pendingLogout()).toBe('a1')
  setPendingLogout(undefined)
  expect(pendingLogout()).toBeUndefined()
})
