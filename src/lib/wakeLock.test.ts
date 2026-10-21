import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useWakeLock } from './wakeLock'

type FakeSentinel = { released: boolean; release: ReturnType<typeof vi.fn>; addEventListener: ReturnType<typeof vi.fn> }

function fakeSentinel(): FakeSentinel {
  const sentinel: FakeSentinel = {
    released: false,
    release: vi.fn(async () => { sentinel.released = true }),
    addEventListener: vi.fn(),
  }
  return sentinel
}

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  document.dispatchEvent(new Event('visibilitychange'))
}

let request: ReturnType<typeof vi.fn>
let sentinels: FakeSentinel[]

beforeEach(() => {
  sentinels = []
  request = vi.fn(async () => { const s = fakeSentinel(); sentinels.push(s); return s })
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } })
})

afterEach(() => {
  Reflect.deleteProperty(navigator, 'wakeLock')
  Reflect.deleteProperty(document, 'visibilityState')
})

describe('useWakeLock', () => {
  test('useWakeLock no falla sin navigator.wakeLock', async () => {
    Reflect.deleteProperty(navigator, 'wakeLock')
    const { unmount } = renderHook(() => useWakeLock(true))
    await Promise.resolve()
    expect(() => unmount()).not.toThrow()
  })

  test('pide la pantalla encendida al activarse y la suelta al desmontar', async () => {
    const { unmount } = renderHook(() => useWakeLock(true))
    await waitFor(() => expect(request).toHaveBeenCalledWith('screen'))
    await waitFor(() => expect(sentinels).toHaveLength(1))
    unmount()
    await waitFor(() => expect(sentinels[0].release).toHaveBeenCalledTimes(1))
  })

  test('no pide nada mientras está inactivo y empieza a pedirlo cuando se activa', async () => {
    const { rerender } = renderHook(({ active }) => useWakeLock(active), { initialProps: { active: false } })
    await Promise.resolve()
    expect(request).not.toHaveBeenCalled()
    rerender({ active: true })
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1))
    rerender({ active: false })
    await waitFor(() => expect(sentinels[0].release).toHaveBeenCalled())
  })

  test('useWakeLock vuelve a pedirlo al volver a estar visible', async () => {
    renderHook(() => useWakeLock(true))
    await waitFor(() => expect(sentinels).toHaveLength(1))

    // el navegador suelta el bloqueo cuando la página se oculta
    setVisibility('hidden')
    sentinels[0].released = true
    expect(request).toHaveBeenCalledTimes(1)

    setVisibility('visible')
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2))
  })

  test('al volver a estar visible no pide de nuevo si el bloqueo sigue activo', async () => {
    renderHook(() => useWakeLock(true))
    await waitFor(() => expect(sentinels).toHaveLength(1))
    setVisibility('visible')
    await Promise.resolve()
    expect(request).toHaveBeenCalledTimes(1)
  })

  test('si el navegador lo rechaza, no lanza error y lo reintenta al volver a estar visible', async () => {
    request.mockRejectedValueOnce(new DOMException('no permitido', 'NotAllowedError'))
    const { unmount } = renderHook(() => useWakeLock(true))
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1))
    setVisibility('visible')
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2))
    unmount()
  })

  test('si se desmonta antes de que el navegador responda, suelta el bloqueo que llega tarde', async () => {
    let resolve!: (s: FakeSentinel) => void
    request.mockImplementationOnce(() => new Promise<FakeSentinel>((r) => { resolve = r }))
    const { unmount } = renderHook(() => useWakeLock(true))
    unmount()
    const late = fakeSentinel()
    resolve(late)
    await waitFor(() => expect(late.release).toHaveBeenCalledTimes(1))
  })
})
