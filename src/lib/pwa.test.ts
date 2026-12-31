import { afterEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { applyUpdate, checkForUpdate, findUpdate, requestPersistentStorage, useUpdateState } from './pwa'
import { activeWorker, fakeServiceWorker } from '../test/fakeServiceWorker'

afterEach(() => {
  Reflect.deleteProperty(navigator, 'storage')
})

describe('persistent storage', () => {
  test('asks for persistence and returns what the browser answers', async () => {
    const persist = vi.fn().mockResolvedValue(true)
    Object.defineProperty(navigator, 'storage', { configurable: true, value: { persist } })
    expect(await requestPersistentStorage()).toBe(true)
    expect(persist).toHaveBeenCalledTimes(1)
  })

  test('without support, or if the browser fails, returns false', async () => {
    Object.defineProperty(navigator, 'storage', { configurable: true, value: undefined })
    expect(await requestPersistentStorage()).toBe(false)
    Object.defineProperty(navigator, 'storage', { configurable: true, value: { persist: () => Promise.reject(new Error('no')) } })
    expect(await requestPersistentStorage()).toBe(false)
  })
})

describe('detecting a new version', () => {
  let stop = () => {}
  afterEach(() => {
    cleanup() // before releasing the registration: so that nobody is left watching the state
    stop()
    vi.useRealTimers()
  })

  function start(options?: Parameters<typeof fakeServiceWorker>[0]) {
    const sw = fakeServiceWorker(options)
    stop = sw.stop
    const { result } = renderHook(() => useUpdateState())
    return { ...sw, state: () => result.current }
  }

  test('with nothing waiting there is no new version', () => {
    const { state } = start()
    expect(state()).toBe('none')
  })

  test('one was already waiting at registration', () => {
    const { state } = start({ setup: (r) => void r.newVersion() })
    expect(state()).toBe('waiting')
  })

  test('one was already installing at registration', () => {
    const { registration, state } = start({ setup: (r) => void r.install() })
    expect(state()).toBe('none')
    act(() => registration.installed())
    expect(state()).toBe('waiting')
  })

  test('shows up later', () => {
    const { registration, state } = start()
    act(() => void registration.newVersion())
    expect(state()).toBe('waiting')
  })

  test('the first install does not count as an update', () => {
    const { registration, state } = start({ controlled: false, setup: (r) => void r.install() })
    act(() => registration.installed())
    expect(state()).toBe('none')
    act(() => registration.activate())
    expect(state()).toBe('none')
  })

  test('a failed download is not counted, and the next good one is', () => {
    const { registration, state } = start()
    act(() => {
      registration.install()
      registration.failInstall()
    })
    expect(state()).toBe('none')
    act(() => void registration.newVersion())
    expect(state()).toBe('waiting')
  })

  test('if the waiting one is gone, there is nothing left to update', async () => {
    const { registration, state } = start({ setup: (r) => void r.newVersion() })
    registration.waiting = null
    await act(() => checkForUpdate())
    expect(state()).toBe('none')
  })

  test('"Actualizar" tells the waiting one and reloads once it is activated', () => {
    const { registration, reload, state } = start()
    let worker!: ReturnType<typeof registration.newVersion>
    act(() => void (worker = registration.newVersion()))
    act(() => applyUpdate())
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    expect(state()).toBe('applying')
    expect(reload).not.toHaveBeenCalled()
    act(() => registration.activate())
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test('while applying, neither another tap nor another check changes anything', async () => {
    const { registration, state } = start({ setup: (r) => void r.newVersion() })
    const worker = registration.waiting!
    act(() => applyUpdate())
    act(() => applyUpdate())
    expect(worker.postMessage).toHaveBeenCalledTimes(1)
    registration.waiting = null
    await act(() => checkForUpdate())
    expect(state()).toBe('applying')
  })

  test('findUpdate checks even if it just looked, and waits for the install to finish', async () => {
    const { registration, state } = start()
    await act(() => checkForUpdate())
    registration.update.mockImplementation(async () => void registration.install())
    let found: boolean | undefined
    void findUpdate().then((value) => void (found = value))
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    expect(found).toBeUndefined()
    await act(async () => registration.installed())
    expect(found).toBe(true)
    expect(state()).toBe('waiting')
    expect(registration.update).toHaveBeenCalledTimes(2)
  })

  test('findUpdate with no new version or offline says no', async () => {
    const { registration } = start()
    expect(await findUpdate()).toBe(false)
    registration.update.mockRejectedValue(new Error('sin señal'))
    expect(await findUpdate()).toBe(false)
  })

  test('findUpdate waits no more than 10 seconds', async () => {
    vi.useFakeTimers()
    const { registration } = start()
    registration.update.mockImplementation(async () => void registration.install())
    let found: boolean | undefined
    void findUpdate().then((value) => void (found = value))
    await act(() => vi.advanceTimersByTimeAsync(9_999))
    expect(found).toBeUndefined()
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(found).toBe(false)
  })

  function failedApply() {
    vi.useFakeTimers()
    const sw = start({ setup: (r) => void r.newVersion() })
    const worker = sw.registration.waiting!
    act(() => applyUpdate())
    act(() => void vi.advanceTimersByTime(14_999))
    expect(sw.state()).toBe('applying')
    act(() => void vi.advanceTimersByTime(1))
    expect(sw.state()).toBe('failed')
    return { ...sw, worker }
  }

  test('fails after 15 seconds without activating', () => {
    failedApply()
  })

  test('failed, on checking the same one is still there: stays failed', async () => {
    const { state } = failedApply()
    await act(() => checkForUpdate())
    expect(state()).toBe('failed')
  })

  test('failed, retrying with one waiting applies again', () => {
    const { worker, state } = failedApply()
    act(() => applyUpdate())
    expect(state()).toBe('applying')
    expect(worker.postMessage).toHaveBeenCalledTimes(2)
  })

  test('failed, retrying with none waiting clears it and checks', () => {
    const { registration, state, reload } = failedApply()
    registration.waiting = null
    act(() => applyUpdate())
    expect(state()).toBe('none')
    expect(registration.update).toHaveBeenCalledTimes(1)
    expect(reload).not.toHaveBeenCalled()
  })

  test('failed, on checking there is none left: it is cleared', async () => {
    const { registration, state } = failedApply()
    registration.waiting = null
    await act(() => checkForUpdate())
    expect(state()).toBe('none')
  })

  test('failed, another version shows up: it is offered again', () => {
    const { registration, state } = failedApply()
    act(() => void registration.newVersion())
    expect(state()).toBe('waiting')
  })

  test('failed, if it activates late it reloads anyway', () => {
    const { registration, reload } = failedApply()
    act(() => registration.activate())
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test('there is a limit of one check per minute', async () => {
    vi.useFakeTimers()
    const { registration } = start()
    await checkForUpdate()
    vi.advanceTimersByTime(59_999)
    await checkForUpdate()
    expect(registration.update).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1)
    await checkForUpdate()
    expect(registration.update).toHaveBeenCalledTimes(2)
  })

  test('a failed check does not use up the limit, and goes unnoticed', async () => {
    const { registration, state } = start()
    registration.update.mockRejectedValueOnce(new TypeError('sin señal'))
    await expect(checkForUpdate()).resolves.toBeUndefined()
    await checkForUpdate()
    expect(registration.update).toHaveBeenCalledTimes(2)
    expect(state()).toBe('none')
  })

  test('a download that fails halfway does not use up the limit either', async () => {
    const { registration } = start()
    await checkForUpdate()
    act(() => {
      registration.install()
      registration.failInstall()
    })
    await checkForUpdate()
    expect(registration.update).toHaveBeenCalledTimes(2)
  })

  test('nor if it fails before the check finishes', async () => {
    const { registration } = start()
    registration.update.mockImplementationOnce(async () => {
      registration.install()
      registration.failInstall()
    })
    await act(() => checkForUpdate())
    await checkForUpdate()
    expect(registration.update).toHaveBeenCalledTimes(2)
  })

  test('a waiting version being replaced by another is not a failure: the limit stays', async () => {
    const { registration } = start({ setup: (r) => void r.newVersion() })
    await checkForUpdate()
    act(() => void registration.newVersion())
    await checkForUpdate()
    expect(registration.update).toHaveBeenCalledTimes(1)
  })

  test('two checks at once make a single request', async () => {
    const { registration } = start()
    let finish!: () => void
    registration.update.mockReturnValueOnce(new Promise<undefined>((resolve) => void (finish = () => resolve(undefined))))
    const both = [checkForUpdate(), checkForUpdate()]
    expect(registration.update).toHaveBeenCalledTimes(1)
    finish()
    await Promise.all(both)
  })

  test('if that request fails, the next check makes another', async () => {
    const { registration } = start()
    registration.update.mockRejectedValueOnce(new TypeError('sin señal'))
    await Promise.all([checkForUpdate(), checkForUpdate()])
    expect(registration.update).toHaveBeenCalledTimes(1)
    await checkForUpdate()
    expect(registration.update).toHaveBeenCalledTimes(2)
  })

  test('even if the limit does not allow checking, it looks for one waiting', async () => {
    const { registration, state } = start()
    await checkForUpdate()
    // no events: as if the browser had not notified
    registration.waiting = activeWorker()
    await act(() => checkForUpdate())
    expect(registration.update).toHaveBeenCalledTimes(1)
    expect(state()).toBe('waiting')
  })

  test('without a registration it does nothing', async () => {
    await expect(checkForUpdate()).resolves.toBeUndefined()
    expect(() => applyUpdate()).not.toThrow()
    expect(renderHook(() => useUpdateState()).result.current).toBe('none')
  })

  test('checks when the app becomes visible again and when back online, not when hidden', async () => {
    const { registration } = start()
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(registration.update).not.toHaveBeenCalled()
    visibility.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(registration.update).toHaveBeenCalledTimes(1)
    visibility.mockRestore()
  })

  test('checks when back online', () => {
    const { registration } = start()
    window.dispatchEvent(new Event('online'))
    expect(registration.update).toHaveBeenCalledTimes(1)
  })

  test('when the service worker of a page that already had one changes, it reloads', () => {
    const { container, reload } = start()
    container.dispatchEvent(new Event('controllerchange'))
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test('on the first install, a service worker appearing does not reload', () => {
    const { container, reload } = start({ controlled: false })
    container.dispatchEvent(new Event('controllerchange'))
    expect(reload).not.toHaveBeenCalled()
  })

  test('with both signals together it reloads only once', () => {
    const { registration, container, reload } = start({ setup: (r) => void r.newVersion() })
    act(() => applyUpdate())
    act(() => {
      container.dispatchEvent(new Event('controllerchange'))
      registration.activate()
    })
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test('page without a service worker: if the new one activates by itself, "Actualizar" reloads right away', () => {
    const { registration, reload, state } = start({ controlled: false, setup: (r) => void r.install() })
    act(() => {
      registration.installed()
      registration.activate()
    })
    act(() => {
      registration.newVersion()
      registration.activate()
    })
    expect(state()).toBe('waiting')
    expect(reload).not.toHaveBeenCalled()
    act(() => applyUpdate())
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test('page without a service worker with one waiting: "Actualizar" reloads when it activates', () => {
    const { registration, reload } = start({ controlled: false, setup: (r) => void r.install() })
    act(() => {
      registration.installed()
      registration.activate()
    })
    act(() => void registration.newVersion())
    act(() => applyUpdate())
    expect(reload).not.toHaveBeenCalled()
    act(() => registration.activate())
    expect(reload).toHaveBeenCalledTimes(1)
  })
})
