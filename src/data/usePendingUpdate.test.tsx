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
  test('aplica la que ya esperaba apenas se sabe que se puede', () => {
    sw = fakeServiceWorker()
    const worker = newVersion()
    const view = render(undefined)
    expect(worker.postMessage).not.toHaveBeenCalled()
    view.rerender({ ready: true })
    expect(worker.postMessage).toHaveBeenCalledTimes(1)
  })

  test('nunca la aplica si no se puede', () => {
    sw = fakeServiceWorker()
    const view = render(false)
    const worker = newVersion()
    expect(worker.postMessage).not.toHaveBeenCalled()
    view.rerender({ ready: true })
    expect(worker.postMessage).toHaveBeenCalledTimes(1)
  })

  test('si falla no insiste', () => {
    vi.useFakeTimers()
    sw = fakeServiceWorker()
    const worker = newVersion()
    const view = render(true)
    act(() => void vi.advanceTimersByTime(15_000))
    view.rerender({ ready: false })
    view.rerender({ ready: true })
    expect(worker.postMessage).toHaveBeenCalledTimes(1)
  })

  test('espera a que la página esté a la vista', () => {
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
