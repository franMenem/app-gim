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
  test('useWakeLock does not fail without navigator.wakeLock', async () => {
    Reflect.deleteProperty(navigator, 'wakeLock')
    const { unmount } = renderHook(() => useWakeLock(true))
    await Promise.resolve()
    expect(() => unmount()).not.toThrow()
  })

  test('asks to keep the screen on when activated and releases it on unmount', async () => {
    const { unmount } = renderHook(() => useWakeLock(true))
    await waitFor(() => expect(request).toHaveBeenCalledWith('screen'))
    await waitFor(() => expect(sentinels).toHaveLength(1))
    unmount()
    await waitFor(() => expect(sentinels[0].release).toHaveBeenCalledTimes(1))
  })

  test('asks for nothing while inactive and starts asking when activated', async () => {
    const { rerender } = renderHook(({ active }) => useWakeLock(active), { initialProps: { active: false } })
    await Promise.resolve()
    expect(request).not.toHaveBeenCalled()
    rerender({ active: true })
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1))
    rerender({ active: false })
    await waitFor(() => expect(sentinels[0].release).toHaveBeenCalled())
  })

  test('useWakeLock asks again when it becomes visible again', async () => {
    renderHook(() => useWakeLock(true))
    await waitFor(() => expect(sentinels).toHaveLength(1))

    // the browser releases the lock when the page is hidden
    setVisibility('hidden')
    sentinels[0].released = true
    expect(request).toHaveBeenCalledTimes(1)

    setVisibility('visible')
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2))
  })

  test('on becoming visible again it does not ask again if the lock is still active', async () => {
    renderHook(() => useWakeLock(true))
    await waitFor(() => expect(sentinels).toHaveLength(1))
    setVisibility('visible')
    await Promise.resolve()
    expect(request).toHaveBeenCalledTimes(1)
  })

  test('if the browser rejects it, it does not throw and retries when it becomes visible again', async () => {
    request.mockRejectedValueOnce(new DOMException('no permitido', 'NotAllowedError'))
    const { unmount } = renderHook(() => useWakeLock(true))
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1))
    setVisibility('visible')
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2))
    unmount()
  })

  test('if it unmounts before the browser answers, it releases the lock that arrives late', async () => {
    let resolve!: (s: FakeSentinel) => void
    request.mockImplementationOnce(() => new Promise<FakeSentinel>((r) => { resolve = r }))
    const { unmount } = renderHook(() => useWakeLock(true))
    unmount()
    const late = fakeSentinel()
    resolve(late)
    await waitFor(() => expect(late.release).toHaveBeenCalledTimes(1))
  })
})
