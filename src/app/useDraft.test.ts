import { act, renderHook } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { useDraft } from './useDraft'

/** Un guardado que se resuelve a mano. */
function slow() {
  const calls: Array<{ text: string; ok(): void; fail(): void }> = []
  const save = (text: string) => new Promise<void>((ok, fail) => void calls.push({ text, ok: () => ok(), fail: () => fail(new Error('x')) }))
  return { calls, ...renderHook(() => useDraft('', save)) }
}

describe('useDraft con un guardado lento', () => {
  test('si falla, no repone el texto viejo sobre lo escrito durante el intento', async () => {
    const { result, calls } = slow()
    act(() => result.current.change('a'))
    let first!: Promise<boolean>
    act(() => void (first = result.current.commit()))
    act(() => result.current.change('ab'))
    await act(async () => {
      calls[0].fail()
      expect(await first).toBe(false)
    })
    expect(result.current.value).toBe('ab')
    act(() => void result.current.commit())
    expect(calls[1].text).toBe('ab')
  })

  test('una segunda salida no dice "guardado" antes de saberlo', async () => {
    const { result, calls } = slow()
    act(() => result.current.change('a'))
    let saved: boolean | undefined
    act(() => void result.current.commit())
    act(() => void result.current.commit().then((ok) => (saved = ok)))
    await act(async () => {})
    expect(saved).toBeUndefined()
    await act(async () => calls[0].fail())
    expect(saved).toBe(false)
    expect(calls).toHaveLength(1)
  })

  test('si mientras guardaba se siguió escribiendo, todavía queda algo sin guardar', async () => {
    const { result, calls } = slow()
    act(() => result.current.change('a'))
    let first!: Promise<boolean>
    act(() => void (first = result.current.commit()))
    act(() => result.current.change('ab'))
    await act(async () => {
      calls[0].ok()
      expect(await first).toBe(false)
    })
  })
})
