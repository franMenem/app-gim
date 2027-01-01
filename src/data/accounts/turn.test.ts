import { afterEach, describe, expect, test } from 'vitest'
import { installFakeLocks } from '../../test/fakeLocks'
import { holdQuestion, inTurn, questionOpen } from './turn'

let uninstall: (() => void) | undefined
afterEach(() => {
  uninstall?.()
  uninstall = undefined
})

describe.each([['without Web Locks', false], ['with Web Locks', true]])('%s', (_name, withLocks) => {
  const setUp = () => void (withLocks && (uninstall = installFakeLocks()))

  test('inTurn runs one at a time, in order, and a failure does not block the next one', async () => {
    setUp()
    const calls: string[] = []
    let release!: () => void
    const first = inTurn(async () => {
      calls.push('entra')
      await new Promise<void>(resolve => { release = resolve })
      calls.push('termina')
      throw new Error('failed')
    }, () => undefined)
    const second = inTurn(async () => void calls.push('sigue'), () => undefined)
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(calls).toEqual(['entra'])
    release()
    await expect(first).rejects.toThrow('failed')
    await second
    expect(calls).toEqual(['entra', 'termina', 'sigue'])
  })

  test('the question is open until it is released, and does not block the lock', async () => {
    setUp()
    expect(await questionOpen()).toBe(false)
    const release = await holdQuestion()
    expect(await questionOpen()).toBe(true)
    expect(await inTurn(async () => 'corre', () => 'no')).toBe('corre')
    release()
    release() // releasing twice does not break the count
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(await questionOpen()).toBe(false)
    const again = await holdQuestion()
    expect(await questionOpen()).toBe(true)
    again()
  })
})

test('the question open in another tab also counts', async () => {
  uninstall = installFakeLocks()
  let close!: () => void
  const other = navigator.locks.request('cuentas:pregunta', { mode: 'shared' }, () => new Promise<void>(resolve => { close = resolve }))
  await new Promise(resolve => setTimeout(resolve, 10))
  expect(await questionOpen()).toBe(true)
  close()
  await other
  expect(await questionOpen()).toBe(false)
})
