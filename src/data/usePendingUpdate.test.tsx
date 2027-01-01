import { afterEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { fakeServiceWorker } from '../test/fakeServiceWorker'
import { usePendingUpdate } from './usePendingUpdate'

let sw: ReturnType<typeof fakeServiceWorker>

afterEach(() => {
  cleanup()
  sw.stop()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const render = (ready: boolean | undefined) =>
  renderHook((props: { ready: boolean | undefined }) => usePendingUpdate(props.ready), { initialProps: { ready } })
const newVersion = () => {
  let worker!: ReturnType<typeof sw.registration.newVersion>
  act(() => void (worker = sw.registration.newVersion()))
  return worker
}

describe('usePendingUpdate', () => {
  test('applies the one already waiting as soon as it is known that it can', () => {
    sw = fakeServiceWorker()
    const worker = newVersion()
    const view = render(undefined)
    expect(worker.postMessage).not.toHaveBeenCalled()
    view.rerender({ ready: true })
    expect(worker.postMessage).toHaveBeenCalledTimes(1)
  })

  test('never applies it if it cannot', () => {
    sw = fakeServiceWorker()
    const view = render(false)
    const worker = newVersion()
    expect(worker.postMessage).not.toHaveBeenCalled()
    view.rerender({ ready: true })
    expect(worker.postMessage).toHaveBeenCalledTimes(1)
  })

  test('if it fails it does not insist', () => {
    vi.useFakeTimers()
    sw = fakeServiceWorker()
    const worker = newVersion()
    const view = render(true)
    act(() => void vi.advanceTimersByTime(15_000))
    view.rerender({ ready: false })
    view.rerender({ ready: true })
    expect(worker.postMessage).toHaveBeenCalledTimes(1)
  })

  test('waits for the page to be visible', () => {
    sw = fakeServiceWorker()
    const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    const worker = newVersion()
    render(true)
    expect(worker.postMessage).not.toHaveBeenCalled()
    state.mockReturnValue('visible')
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    expect(worker.postMessage).toHaveBeenCalledTimes(1)
  })
})
