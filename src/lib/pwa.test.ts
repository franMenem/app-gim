import { afterEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { applyUpdate, checkForUpdate, findUpdate, requestPersistentStorage, useUpdateState } from './pwa'
import { activeWorker, fakeServiceWorker } from '../test/fakeServiceWorker'

afterEach(() => {
  Reflect.deleteProperty(navigator, 'storage')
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

describe('saber si hay versión nueva', () => {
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

  test('sin nada en espera no hay versión nueva', () => {
    const { state } = start()
    expect(state()).toBe('none')
  })

  test('ya había una en espera al registrar', () => {
    const { state } = start({ setup: (r) => void r.newVersion() })
    expect(state()).toBe('waiting')
  })

  test('ya se estaba instalando al registrar', () => {
    const { registration, state } = start({ setup: (r) => void r.install() })
    expect(state()).toBe('none')
    act(() => registration.installed())
    expect(state()).toBe('waiting')
  })

  test('aparece después', () => {
    const { registration, state } = start()
    act(() => void registration.newVersion())
    expect(state()).toBe('waiting')
  })

  test('la primera instalación no cuenta como actualización', () => {
    const { registration, state } = start({ controlled: false, setup: (r) => void r.install() })
    act(() => registration.installed())
    expect(state()).toBe('none')
    act(() => registration.activate())
    expect(state()).toBe('none')
  })

  test('una descarga fallida no se cuenta, y la siguiente buena sí', () => {
    const { registration, state } = start()
    act(() => {
      registration.install()
      registration.failInstall()
    })
    expect(state()).toBe('none')
    act(() => void registration.newVersion())
    expect(state()).toBe('waiting')
  })

  test('si la que esperaba deja de estar, no queda nada que actualizar', async () => {
    const { registration, state } = start({ setup: (r) => void r.newVersion() })
    registration.waiting = null
    await act(() => checkForUpdate())
    expect(state()).toBe('none')
  })

  test('Actualizar le avisa a la que espera y recarga cuando queda activada', () => {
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

  test('aplicando, ni otro toque ni otra mirada cambian nada', async () => {
    const { registration, state } = start({ setup: (r) => void r.newVersion() })
    const worker = registration.waiting!
    act(() => applyUpdate())
    act(() => applyUpdate())
    expect(worker.postMessage).toHaveBeenCalledTimes(1)
    registration.waiting = null
    await act(() => checkForUpdate())
    expect(state()).toBe('applying')
  })

  test('findUpdate busca aunque haya mirado recién, y espera a que termine de instalarse', async () => {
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

  test('findUpdate sin versión nueva o sin señal dice que no', async () => {
    const { registration } = start()
    expect(await findUpdate()).toBe(false)
    registration.update.mockRejectedValue(new Error('sin señal'))
    expect(await findUpdate()).toBe(false)
  })

  test('findUpdate no espera más de 10 segundos', async () => {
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

  test('a los 15 segundos sin activarse falla', () => {
    failedApply()
  })

  test('fallida, al mirar sigue la misma: sigue fallida', async () => {
    const { state } = failedApply()
    await act(() => checkForUpdate())
    expect(state()).toBe('failed')
  })

  test('fallida, probar de nuevo con una en espera vuelve a aplicar', () => {
    const { worker, state } = failedApply()
    act(() => applyUpdate())
    expect(state()).toBe('applying')
    expect(worker.postMessage).toHaveBeenCalledTimes(2)
  })

  test('fallida, probar de nuevo sin ninguna en espera la saca y busca', () => {
    const { registration, state, reload } = failedApply()
    registration.waiting = null
    act(() => applyUpdate())
    expect(state()).toBe('none')
    expect(registration.update).toHaveBeenCalledTimes(1)
    expect(reload).not.toHaveBeenCalled()
  })

  test('fallida, al mirar ya no hay ninguna: se saca', async () => {
    const { registration, state } = failedApply()
    registration.waiting = null
    await act(() => checkForUpdate())
    expect(state()).toBe('none')
  })

  test('fallida, aparece otra versión: se vuelve a ofrecer', () => {
    const { registration, state } = failedApply()
    act(() => void registration.newVersion())
    expect(state()).toBe('waiting')
  })

  test('fallida, si se activa tarde recarga igual', () => {
    const { registration, reload } = failedApply()
    act(() => registration.activate())
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test('hay un tope de una búsqueda por minuto', async () => {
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

  test('una búsqueda fallida no gasta el tope, ni se nota', async () => {
    const { registration, state } = start()
    registration.update.mockRejectedValueOnce(new TypeError('sin señal'))
    await expect(checkForUpdate()).resolves.toBeUndefined()
    await checkForUpdate()
    expect(registration.update).toHaveBeenCalledTimes(2)
    expect(state()).toBe('none')
  })

  test('una descarga que falla a mitad de camino tampoco gasta el tope', async () => {
    const { registration } = start()
    await checkForUpdate()
    act(() => {
      registration.install()
      registration.failInstall()
    })
    await checkForUpdate()
    expect(registration.update).toHaveBeenCalledTimes(2)
  })

  test('ni si falla antes de que termine la búsqueda', async () => {
    const { registration } = start()
    registration.update.mockImplementationOnce(async () => {
      registration.install()
      registration.failInstall()
    })
    await act(() => checkForUpdate())
    await checkForUpdate()
    expect(registration.update).toHaveBeenCalledTimes(2)
  })

  test('que una versión en espera sea reemplazada por otra no es una falla: el tope sigue', async () => {
    const { registration } = start({ setup: (r) => void r.newVersion() })
    await checkForUpdate()
    act(() => void registration.newVersion())
    await checkForUpdate()
    expect(registration.update).toHaveBeenCalledTimes(1)
  })

  test('dos búsquedas a la vez hacen un solo pedido', async () => {
    const { registration } = start()
    let finish!: () => void
    registration.update.mockReturnValueOnce(new Promise<undefined>((resolve) => void (finish = () => resolve(undefined))))
    const both = [checkForUpdate(), checkForUpdate()]
    expect(registration.update).toHaveBeenCalledTimes(1)
    finish()
    await Promise.all(both)
  })

  test('si ese pedido falla, la siguiente búsqueda hace otro', async () => {
    const { registration } = start()
    registration.update.mockRejectedValueOnce(new TypeError('sin señal'))
    await Promise.all([checkForUpdate(), checkForUpdate()])
    expect(registration.update).toHaveBeenCalledTimes(1)
    await checkForUpdate()
    expect(registration.update).toHaveBeenCalledTimes(2)
  })

  test('aunque el tope no deje buscar, se mira si hay una en espera', async () => {
    const { registration, state } = start()
    await checkForUpdate()
    // no events: as if the browser had not notified
    registration.waiting = activeWorker()
    await act(() => checkForUpdate())
    expect(registration.update).toHaveBeenCalledTimes(1)
    expect(state()).toBe('waiting')
  })

  test('sin registro no hace nada', async () => {
    await expect(checkForUpdate()).resolves.toBeUndefined()
    expect(() => applyUpdate()).not.toThrow()
    expect(renderHook(() => useUpdateState()).result.current).toBe('none')
  })

  test('busca al volver a verse la app y al recuperar la señal, no al esconderse', async () => {
    const { registration } = start()
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(registration.update).not.toHaveBeenCalled()
    visibility.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(registration.update).toHaveBeenCalledTimes(1)
    visibility.mockRestore()
  })

  test('al recuperar la señal busca', () => {
    const { registration } = start()
    window.dispatchEvent(new Event('online'))
    expect(registration.update).toHaveBeenCalledTimes(1)
  })

  test('cuando cambia el service worker de una página que ya tenía uno, recarga', () => {
    const { container, reload } = start()
    container.dispatchEvent(new Event('controllerchange'))
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test('en la primera instalación, que aparezca un service worker no recarga', () => {
    const { container, reload } = start({ controlled: false })
    container.dispatchEvent(new Event('controllerchange'))
    expect(reload).not.toHaveBeenCalled()
  })

  test('con los dos avisos juntos recarga una sola vez', () => {
    const { registration, container, reload } = start({ setup: (r) => void r.newVersion() })
    act(() => applyUpdate())
    act(() => {
      container.dispatchEvent(new Event('controllerchange'))
      registration.activate()
    })
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test('página sin service worker: si la nueva se activa sola, Actualizar recarga directo', () => {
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

  test('página sin service worker con una en espera: Actualizar recarga cuando se activa', () => {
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
