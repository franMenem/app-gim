import { afterEach, describe, expect, test, vi } from 'vitest'
import { newId } from './id'

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

afterEach(() => vi.unstubAllGlobals())

describe('newId', () => {
  test('uses crypto.randomUUID when it exists', () => {
    vi.stubGlobal('crypto', { randomUUID: () => 'fijo', getRandomValues: crypto.getRandomValues.bind(crypto) })
    expect(newId()).toBe('fijo')
  })

  test('builds a UUID v4 with getRandomValues if there is no randomUUID', () => {
    vi.stubGlobal('crypto', { getRandomValues: (a: Uint8Array) => { for (let i = 0; i < a.length; i++) a[i] = (i * 37 + 11) & 255; return a } })
    expect(newId()).toMatch(UUID_V4)
  })

  test('without randomUUID, two ids in a row are different and valid', () => {
    const real = globalThis.crypto
    vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) })
    const a = newId()
    const b = newId()
    expect(a).toMatch(UUID_V4)
    expect(a).not.toBe(b)
  })
})
