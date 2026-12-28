import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  ACTIVE_ACCOUNT_KEY, activeAccount, dbNameFor, GUEST_DB, pendingLogout, setActiveAccount, setPendingLogout,
} from './device'

const ana = { id: 'a1', username: 'ana', isOwner: false }

/** Un `localStorage` que tira en todo, como puede hacer Safari. */
const broken = new Proxy({} as Storage, { get: () => () => { throw new DOMException('no', 'SecurityError') } })

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

test('sin cuenta la base es la de siempre; con cuenta, una propia', () => {
  expect(GUEST_DB).toBe('app-gimnasio')
  expect(dbNameFor(undefined)).toBe('app-gimnasio')
  expect(dbNameFor(ana)).toBe('app-gimnasio:a1')
})

test('la base de la app es la de la cuenta activa al cargar', async () => {
  vi.resetModules()
  expect((await import('../db')).db.name).toBe('app-gimnasio')
  setActiveAccount(ana)
  vi.resetModules()
  expect((await import('../db')).db.name).toBe('app-gimnasio:a1')
})

describe('la cuenta activa', () => {
  test('se guarda, se lee y se borra', () => {
    expect(activeAccount()).toBeUndefined()
    setActiveAccount(ana)
    expect(localStorage.getItem(ACTIVE_ACCOUNT_KEY)).not.toBeNull()
    expect(activeAccount()).toEqual(ana)
    setActiveAccount(undefined)
    expect(activeAccount()).toBeUndefined()
  })

  test.each(['', '{', 'null', '{"id":1}', '{"id":"a"}', '{"id":"","username":"ana","isOwner":false}'])(
    'una cuenta activa ilegible (%s) cuenta como ninguna',
    text => {
      localStorage.setItem(ACTIVE_ACCOUNT_KEY, text)
      expect(activeAccount()).toBeUndefined()
    },
  )

  test('sin poder leer no lanza; sin poder guardar sí', () => {
    expect(activeAccount(broken)).toBeUndefined()
    expect(pendingLogout(broken)).toBeUndefined()
    expect(() => setActiveAccount(ana, broken)).toThrow()
    expect(() => setPendingLogout('a1', broken)).toThrow()
  })
})

test('la salida pendiente se guarda y se borra', () => {
  expect(pendingLogout()).toBeUndefined()
  setPendingLogout('a1')
  expect(pendingLogout()).toBe('a1')
  setPendingLogout(undefined)
  expect(pendingLogout()).toBeUndefined()
})
