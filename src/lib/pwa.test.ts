import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { applyPendingUpdate, markUpdatePending, PENDING_UPDATE_KEY, requestPersistentStorage, setUpdateApplier } from './pwa'
import { repos, resetDb } from '../test/renderScreen'

beforeEach(resetDb)
afterEach(() => {
  setUpdateApplier(undefined)
  Reflect.deleteProperty(navigator, 'storage')
})

describe('versión nueva', () => {
  test('markUpdatePending deja la marca en meta', async () => {
    markUpdatePending(repos.meta)
    await vi.waitFor(async () => expect(await repos.meta.get(PENDING_UPDATE_KEY)).toBe('1'))
  })

  test('applyPendingUpdate borra la marca y aplica la versión recargando la página', async () => {
    const apply = vi.fn().mockResolvedValue(undefined)
    setUpdateApplier(apply)
    await repos.meta.set(PENDING_UPDATE_KEY, '1')
    await applyPendingUpdate(repos.meta)
    expect(apply).toHaveBeenCalledWith(true)
    expect(await repos.meta.get(PENDING_UPDATE_KEY)).toBeUndefined()
  })

  test('sin aplicador registrado no hace nada y conserva la marca', async () => {
    await repos.meta.set(PENDING_UPDATE_KEY, '1')
    await applyPendingUpdate(repos.meta)
    expect(await repos.meta.get(PENDING_UPDATE_KEY)).toBe('1')
  })

  test('si el aplicador falla no lanza error', async () => {
    setUpdateApplier(vi.fn().mockRejectedValue(new Error('sin red')))
    await expect(applyPendingUpdate(repos.meta)).resolves.toBeUndefined()
  })
})

describe('almacenamiento persistente', () => {
  test('pide persistencia y devuelve lo que responde el navegador', async () => {
    const persist = vi.fn().mockResolvedValue(true)
    Object.defineProperty(navigator, 'storage', { configurable: true, value: { persist } })
    expect(await requestPersistentStorage()).toBe(true)
    expect(persist).toHaveBeenCalledTimes(1)
  })

  test('sin soporte, o si el navegador falla, devuelve false', async () => {
    Object.defineProperty(navigator, 'storage', { configurable: true, value: undefined })
    expect(await requestPersistentStorage()).toBe(false)
    Object.defineProperty(navigator, 'storage', { configurable: true, value: { persist: () => Promise.reject(new Error('no')) } })
    expect(await requestPersistentStorage()).toBe(false)
  })
})
