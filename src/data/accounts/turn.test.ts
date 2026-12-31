import { afterEach, describe, expect, test } from 'vitest'
import { installFakeLocks } from '../../test/fakeLocks'
import { holdQuestion, inTurn, questionOpen } from './turn'

let uninstall: (() => void) | undefined
afterEach(() => {
  uninstall?.()
  uninstall = undefined
})

describe.each([['sin Web Locks', false], ['con Web Locks', true]])('%s', (_name, withLocks) => {
  const setUp = () => void (withLocks && (uninstall = installFakeLocks()))

  test('inTurn corre de a uno, en orden, y un fallo no traba al siguiente', async () => {
    setUp()
    const calls: string[] = []
    let release!: () => void
    const first = inTurn(async () => {
      calls.push('entra')
      await new Promise<void>(resolve => { release = resolve })
      calls.push('termina')
      throw new Error('falló')
    }, () => undefined)
    const second = inTurn(async () => void calls.push('sigue'), () => undefined)
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(calls).toEqual(['entra'])
    release()
    await expect(first).rejects.toThrow('falló')
    await second
    expect(calls).toEqual(['entra', 'termina', 'sigue'])
  })

  test('la pregunta está abierta hasta que se suelta, y no traba el turno', async () => {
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

test('la pregunta abierta en otra pestaña también cuenta', async () => {
  uninstall = installFakeLocks()
  let close!: () => void
  const other = navigator.locks.request('cuentas:pregunta', { mode: 'shared' }, () => new Promise<void>(resolve => { close = resolve }))
  await new Promise(resolve => setTimeout(resolve, 10))
  expect(await questionOpen()).toBe(true)
  close()
  await other
  expect(await questionOpen()).toBe(false)
})
