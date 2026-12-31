import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { fakePush, KEY, OTHER_KEY, type FakePush } from '../../test/fakePush'
import { RemindersError, type RemindersApi } from './client'
import { createPhoneReminders, type PhoneReminders } from './phone'

const HOUR = 60 * 60 * 1000
const fail = (code: string) => () => Promise.reject(new RemindersError(code))
const never = () => new Promise<never>(() => undefined)

let push: FakePush
let api: { [K in keyof RemindersApi]: ReturnType<typeof vi.fn<RemindersApi[K]>> }
const onNoAccess = vi.fn()
const stops: Array<() => void> = []

const phoneOf = (accountId: string | undefined = 'ana') => createPhoneReminders({ accountId, api, onNoAccess })
const settle = () => new Promise(resolve => setTimeout(resolve, 5))
const status = (phone: PhoneReminders) => phone.getState().status

/** A phone with reminders already turned on, the app just opened. */
async function turnedOn() {
  const first = phoneOf()
  await first.loadKey()
  await first.enable()
  api.register.mockClear()
  api.publicKey.mockClear()
  push.manager.subscribe.mockClear()
  push.requestPermission.mockClear()
  return phoneOf()
}

beforeEach(() => {
  localStorage.clear()
  push = fakePush()
  api = {
    publicKey: vi.fn(async () => KEY),
    register: vi.fn(async () => undefined),
    forget: vi.fn(async () => undefined),
    test: vi.fn(async () => undefined),
  }
  onNoAccess.mockClear()
})
afterEach(() => {
  stops.splice(0).forEach(stop => stop())
  vi.useRealTimers()
  vi.restoreAllMocks()
  push.stop()
  Reflect.deleteProperty(navigator, 'standalone')
  Reflect.deleteProperty(document, 'visibilityState')
})

describe('qué muestra', () => {
  test('apagado de entrada, cargando si acá estaban prendidos, y prendido al comprobarlo', async () => {
    expect(status(phoneOf())).toBe('off')
    const phone = await turnedOn()
    expect(status(phone)).toBe('loading')
    await phone.check()
    expect(status(phone)).toBe('on')
  })

  test('en Safari de iPhone sin instalar pide instalar y no toca nada', async () => {
    Object.assign(navigator, { standalone: false })
    const phone = phoneOf()
    await phone.loadKey()
    await phone.enable()
    expect(status(phone)).toBe('install')
    expect(push.requestPermission).not.toHaveBeenCalled()
  })

  test('un navegador sin notificaciones no puede', () => {
    Reflect.deleteProperty(globalThis, 'PushManager')
    expect(status(phoneOf())).toBe('unsupported')
  })

  test('con el permiso denegado está bloqueado, y también si se lo niega al prender', async () => {
    push.state.answer = 'denied'
    const phone = phoneOf()
    await phone.loadKey()
    await phone.enable()
    expect(status(phone)).toBe('blocked')
    expect(push.manager.subscribe).not.toHaveBeenCalled()
    expect(status(phoneOf())).toBe('blocked')
  })

  test('si cierra la pregunta del permiso queda apagado y sin error', async () => {
    push.state.answer = 'default'
    const phone = phoneOf()
    await phone.loadKey()
    await phone.enable()
    expect(phone.getState()).toMatchObject({ status: 'off', busy: false })
    expect(phone.getState().error).toBeUndefined()
  })

  test('sin la clave en el servidor no está disponible', async () => {
    api.publicKey.mockImplementation(fail('reminders_off'))
    const phone = phoneOf()
    await phone.loadKey()
    expect(phone.getState()).toMatchObject({ status: 'unavailable', hasKey: false })
  })

  test('avisa a quien mira cuando cambia, y el estado es el mismo objeto si no cambió', async () => {
    const phone = phoneOf()
    const listener = vi.fn()
    stops.push(phone.subscribe(listener))
    const before = phone.getState()
    await phone.check()
    expect(phone.getState()).toBe(before)
    expect(listener).not.toHaveBeenCalled()
    await phone.loadKey()
    expect(phone.getState().hasKey).toBe(true)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  test('sin cuenta no hace nada', async () => {
    const phone = createPhoneReminders({ api })
    await phone.loadKey()
    await phone.enable()
    await phone.check()
    await phone.leave()
    expect(status(phone)).toBe('off')
    expect(api.publicKey).not.toHaveBeenCalled()
    expect(push.requestPermission).not.toHaveBeenCalled()
  })

  test('el cierre del cartel de Hoy se recuerda hasta salir de la cuenta', async () => {
    phoneOf().hideNotice()
    expect(phoneOf().getState().noticeHidden).toBe(true)
    await phoneOf().disable()
    expect(phoneOf().getState().noticeHidden).toBe(true)
    await phoneOf().leave()
    expect(phoneOf().getState().noticeHidden).toBe(false)
  })
})

describe('prender', () => {
  test('el permiso se pide en el mismo toque, antes de cualquier espera', async () => {
    const phone = phoneOf()
    await phone.loadKey()
    const done = phone.enable()
    expect(push.requestPermission).toHaveBeenCalledTimes(1)
    expect(push.manager.getSubscription).not.toHaveBeenCalled()
    await done
    expect(status(phone)).toBe('on')
    expect(api.register).toHaveBeenCalledWith({
      endpoint: push.state.subscription!.endpoint, p256dh: 'p256dh-1', auth: 'auth-1',
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    })
    expect(push.manager.subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }))
  })

  test('sin la clave por falta de señal: "sin señal" y no se pide el permiso; con señal, el toque siguiente anda', async () => {
    api.publicKey.mockImplementationOnce(fail('offline')).mockImplementationOnce(fail('offline'))
    const phone = phoneOf()
    await phone.loadKey()
    await phone.enable()
    expect(phone.getState()).toMatchObject({ status: 'off', error: 'offline' })
    expect(push.requestPermission).not.toHaveBeenCalled()
    await settle()
    await phone.loadKey()
    await phone.enable()
    expect(phone.getState()).toMatchObject({ status: 'on' })
    expect(phone.getState().error).toBeUndefined()
  })

  test.each([['offline', 'offline'], ['bad_origin', 'failed'], ['server_error', 'failed']])(
    'si el servidor no lo registra (%s) se deshace la suscripción y queda apagado', async (code, error) => {
      api.register.mockImplementation(fail(code))
      const phone = phoneOf()
      await phone.loadKey()
      await phone.enable()
      expect(phone.getState()).toMatchObject({ status: 'off', error, busy: false })
      expect(push.state.subscription).toBeNull()
      expect(status(phoneOf())).toBe('off')
    })

  test('con el acceso vencido no prende y lo dice', async () => {
    api.register.mockImplementation(fail('no_access'))
    const phone = phoneOf()
    await phone.loadKey()
    await phone.enable()
    expect(status(phone)).toBe('expired')
    expect(push.state.subscription).toBeNull()
    expect(onNoAccess).toHaveBeenCalled()
  })

  test('una suscripción que el servidor da por vencida se cambia por otra', async () => {
    push.subscribed()
    api.register.mockImplementationOnce(fail('subscription_gone'))
    const phone = phoneOf()
    await phone.loadKey()
    await phone.enable()
    expect(status(phone)).toBe('on')
    expect(api.register.mock.calls.map(c => c[0].endpoint)).toEqual([
      'https://web.push.apple.com/sub-1', 'https://web.push.apple.com/sub-2',
    ])
  })

  test('una suscripción con otra clave se cambia', async () => {
    const old = push.subscribed(OTHER_KEY)
    const phone = phoneOf()
    await phone.loadKey()
    await phone.enable()
    expect(old.unsubscribe).toHaveBeenCalled()
    expect(push.state.subscription).not.toBe(old)
  })

  test('otra cuenta en el mismo teléfono empieza apagada', async () => {
    await turnedOn()
    expect(status(phoneOf('beto'))).toBe('off')
    await phoneOf('beto').check()
    expect(api.register).not.toHaveBeenCalled()
  })

  test('con localStorage roto no se rompe nada', async () => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => { throw new Error('lleno') })
    }
    const phone = phoneOf()
    await phone.loadKey()
    await phone.enable()
    expect(status(phone)).toBe('on')
    await phone.check()
    phone.hideNotice()
    await phone.disable()
    expect(status(phone)).toBe('off')
  })
})

describe('mantenerlo vivo', () => {
  test('con suscripción y permiso la manda como mucho una vez por hora', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const phone = await turnedOn()
    await phone.check()
    expect(api.register).not.toHaveBeenCalled()
    vi.setSystemTime(Date.now() + HOUR - 1000)
    await phone.check()
    expect(api.register).not.toHaveBeenCalled()
    vi.setSystemTime(Date.now() + 2000)
    await phone.check()
    expect(api.register).toHaveBeenCalledTimes(1)
    await phone.check()
    expect(api.register).toHaveBeenCalledTimes(1)
  })

  test('con el reloj atrasado no se queda esperando', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const phone = await turnedOn()
    vi.setSystemTime(Date.now() - HOUR)
    await phone.check()
    expect(api.register).toHaveBeenCalledTimes(1)
  })

  test('cambiar la suscripción anula el tope', async () => {
    const phone = await turnedOn()
    push.state.subscription = null
    push.subscribed()
    await phone.check()
    expect(api.register).toHaveBeenCalledTimes(1)
  })

  test('cambiar de zona anula el tope hasta que un envío salga bien', async () => {
    const phone = await turnedOn()
    const resolved = Intl.DateTimeFormat().resolvedOptions()
    const zone = vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
      .mockReturnValue({ ...resolved, timeZone: 'Asia/Tokyo' })
    api.register.mockImplementationOnce(fail('offline'))
    await phone.check()
    // it goes back to the previous zone without any having gone out: it is sent anyway
    zone.mockRestore()
    await phone.check()
    expect(api.register).toHaveBeenCalledTimes(2)
    await phone.check()
    expect(api.register).toHaveBeenCalledTimes(2)
  })

  test('poner de nuevo la contraseña anula el tope y manda, también con uno en camino', async () => {
    const phone = await turnedOn()
    await phone.check()
    phone.accessRenewed()
    await settle()
    expect(api.register).toHaveBeenCalledTimes(1)

    let finish = () => {}
    api.register.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
    phone.accessRenewed()
    await settle()
    phone.accessRenewed()
    finish()
    await settle()
    expect(api.register).toHaveBeenCalledTimes(3)
  })

  test('dos corridas a la vez son una', async () => {
    const phone = await turnedOn()
    push.state.subscription = null
    await Promise.all([phone.check(), phone.check()])
    expect(push.manager.subscribe).toHaveBeenCalledTimes(1)
    expect(api.register).toHaveBeenCalledTimes(1)
  })

  test.each([['sin suscripción', undefined], ['con otra clave', OTHER_KEY]])('%s se suscribe de nuevo', async (_n, key) => {
    const phone = await turnedOn()
    push.state.subscription = null
    if (key) push.subscribed(key)
    await phone.check()
    expect(status(phone)).toBe('on')
    expect(push.manager.subscribe).toHaveBeenCalled()
    expect(api.register).toHaveBeenCalledTimes(1)
    expect(push.requestPermission).not.toHaveBeenCalled()
  })

  test('si iOS no deja sin un toque, dejó de recibir; con el botón vuelve', async () => {
    const phone = await turnedOn()
    push.state.subscription = null
    push.state.gesture = false
    await phone.check()
    expect(status(phone)).toBe('stopped')
    push.state.gesture = true
    await phone.enable()
    expect(status(phone)).toBe('on')
  })

  test.each(['denied', 'default'] as const)('sin permiso (%s) no manda nada', async permission => {
    const phone = await turnedOn()
    push.state.permission = permission
    await phone.check()
    expect(status(phone)).toBe(permission === 'denied' ? 'blocked' : 'stopped')
    expect(api.register).not.toHaveBeenCalled()
    expect(push.manager.subscribe).not.toHaveBeenCalled()
  })

  test('el servidor la da por vencida: se cambia por otra y se manda', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const phone = await turnedOn()
    const old = push.state.subscription!
    vi.setSystemTime(Date.now() + HOUR)
    api.register.mockImplementationOnce(fail('subscription_gone'))
    await phone.check()
    expect(old.unsubscribe).toHaveBeenCalled()
    expect(api.register).toHaveBeenCalledTimes(2)
    expect(status(phone)).toBe('on')
  })

  test('vencida y sin poder suscribirse de nuevo: dejó de recibir', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const phone = await turnedOn()
    vi.setSystemTime(Date.now() + HOUR)
    push.state.gesture = false
    api.register.mockImplementation(fail('subscription_gone'))
    await phone.check()
    expect(status(phone)).toBe('stopped')
    expect(push.state.subscription).toBeNull()
  })

  test('acceso vencido: se dice, se recuerda sin señal y se va al volver a poner la contraseña', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const phone = await turnedOn()
    vi.setSystemTime(Date.now() + HOUR)
    api.register.mockImplementation(fail('no_access'))
    await phone.check()
    expect(status(phone)).toBe('expired')
    expect(onNoAccess).toHaveBeenCalled()

    api.publicKey.mockImplementation(fail('offline'))
    api.register.mockImplementation(fail('offline'))
    const reopened = phoneOf()
    await reopened.check()
    expect(status(reopened)).toBe('expired')

    api.register.mockImplementation(async () => undefined)
    reopened.accessRenewed()
    await settle()
    expect(status(reopened)).toBe('on')
  })

  test('el acceso vencido se nota también al pedir la clave', async () => {
    const phone = await turnedOn()
    api.publicKey.mockImplementation(fail('no_access'))
    await phone.check()
    expect(status(phone)).toBe('expired')
    expect(api.register).not.toHaveBeenCalled()
  })

  test('sin señal sigue prendido y sin error', async () => {
    const phone = await turnedOn()
    api.publicKey.mockImplementation(fail('offline'))
    await phone.check()
    expect(phone.getState()).toMatchObject({ status: 'on' })
    expect(phone.getState().error).toBeUndefined()
  })

  test('corre al abrir la app y al volver a verla', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const phone = await turnedOn()
    vi.setSystemTime(Date.now() + HOUR)
    stops.push(phone.start())
    await settle()
    expect(api.register).toHaveBeenCalledTimes(1)
    vi.setSystemTime(Date.now() + HOUR)
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
    await settle()
    expect(api.register).toHaveBeenCalledTimes(1)
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
    await settle()
    expect(api.register).toHaveBeenCalledTimes(2)
  })

  test('apagar en medio de una corrida la deja apagada', async () => {
    const phone = await turnedOn()
    let finish = () => {}
    api.register.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
    phone.accessRenewed()
    await settle()
    await phone.disable()
    finish()
    await settle()
    expect(status(phone)).toBe('off')
    expect(status(phoneOf())).toBe('off')
  })
})

describe('la sincronización dio 401', () => {
  test('lo comprueba ya, sin esperar la hora, y queda vencido', async () => {
    const phone = await turnedOn()
    await phone.check()
    expect(api.register).not.toHaveBeenCalled()
    api.register.mockImplementation(fail('no_access'))
    await phone.accessDenied()
    expect(status(phone)).toBe('expired')
    // it is already known: it does not ask again
    api.register.mockClear()
    await phone.accessDenied()
    expect(api.register).not.toHaveBeenCalled()
  })

  test('si mientras tanto se puso la contraseña, sigue prendido', async () => {
    const phone = await turnedOn()
    await phone.check()
    await phone.accessDenied()
    expect(api.register).toHaveBeenCalledTimes(1)
    expect(status(phone)).toBe('on')
  })

  test('apagados acá no hace nada', async () => {
    const phone = phoneOf()
    await phone.accessDenied()
    expect(api.publicKey).not.toHaveBeenCalled()
    expect(status(phone)).toBe('off')
  })
})

test('sabe si acá estaban prendidos, también con el permiso denegado', async () => {
  expect(phoneOf().getState().wasOn).toBe(false)
  const phone = await turnedOn()
  push.state.permission = 'denied'
  await phone.check()
  expect(phone.getState()).toMatchObject({ status: 'blocked', wasOn: true })
  await phone.disable()
  expect(phone.getState()).toMatchObject({ status: 'blocked', wasOn: false })
})

describe('apagar y salir', () => {
  test('apagar da de baja en el teléfono y en el servidor', async () => {
    const phone = await turnedOn()
    const sub = push.state.subscription!
    await phone.disable()
    expect(sub.unsubscribe).toHaveBeenCalled()
    expect(api.forget).toHaveBeenCalledWith(sub.endpoint)
    expect(status(phone)).toBe('off')
    expect(status(phoneOf())).toBe('off')
  })

  test('prender antes de que termine de apagarse deja una suscripción nueva, registrada y sin dar de baja', async () => {
    const phone = await turnedOn()
    await phone.loadKey()
    const old = push.state.subscription!
    const unsubscribe = old.unsubscribe.getMockImplementation()!
    let finish = () => undefined as void
    const slow = new Promise<void>(resolve => { finish = resolve })
    old.unsubscribe.mockImplementation(async () => {
      await slow
      return unsubscribe()
    })

    const off = phone.disable()
    const on = phone.enable()
    expect(push.requestPermission).toHaveBeenCalled() // in the same tap
    await settle()
    finish()
    await Promise.all([off, on])

    const current = push.state.subscription!
    expect(status(phone)).toBe('on')
    expect(current).not.toBeNull()
    expect(current.endpoint).not.toBe(old.endpoint)
    expect(api.register).toHaveBeenLastCalledWith(expect.objectContaining({ endpoint: current.endpoint }))
    expect(api.forget).not.toHaveBeenCalledWith(current.endpoint)
  })

  test('sin señal queda apagado igual', async () => {
    api.forget.mockImplementation(fail('offline'))
    const phone = await turnedOn()
    await phone.disable()
    expect(phone.getState()).toMatchObject({ status: 'off', busy: false })
    expect(push.state.subscription).toBeNull()
  })

  test.each([['sin señal', fail('offline')], ['con el servidor colgado', never]])(
    'salir %s apaga, borra el marcador y no traba', async (_n, forget) => {
      api.forget.mockImplementation(forget)
      const phone = await turnedOn()
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const left = vi.fn()
      const done = phone.leave().then(left)
      expect(localStorage.length).toBe(0)
      await vi.advanceTimersByTimeAsync(3000)
      expect(left).toHaveBeenCalled()
      await done
      expect(push.state.subscription).toBeNull()
    })

  test('salir tampoco se traba si el service worker nunca está listo', async () => {
    const phone = await turnedOn()
    Object.assign(navigator.serviceWorker, { ready: never() })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const left = vi.fn()
    void phone.leave().then(left)
    await vi.advanceTimersByTimeAsync(3000)
    expect(left).toHaveBeenCalled()
  })
})

describe('el aviso de prueba', () => {
  async function on() {
    const phone = await turnedOn()
    await phone.check()
    return phone
  }

  test('se manda a este teléfono', async () => {
    const phone = await on()
    expect(await phone.sendTest()).toBe(true)
    expect(api.test).toHaveBeenCalledWith(push.state.subscription!.endpoint)
  })

  test.each([['too_many', 'wait'], ['offline', 'offline'], ['push_failed', 'failed'], ['server_error', 'failed']])(
    'un %s se muestra como %s', async (code, error) => {
      const phone = await on()
      api.test.mockImplementation(fail(code))
      expect(await phone.sendTest()).toBe(false)
      expect(phone.getState()).toMatchObject({ status: 'on', error, busy: false })
    })

  test('si dejó de recibir se suscribe de nuevo, y si iOS no deja lo dice', async () => {
    const phone = await on()
    api.test.mockImplementation(fail('subscription_gone'))
    expect(await phone.sendTest()).toBe(false)
    expect(api.register).toHaveBeenCalledTimes(1)
    expect(phone.getState()).toMatchObject({ status: 'on', error: 'failed' })

    push.state.gesture = false
    await phone.sendTest()
    expect(status(phone)).toBe('stopped')
  })

  test('si el servidor no lo tiene, lo registra de nuevo', async () => {
    const phone = await on()
    api.test.mockImplementation(fail('not_found'))
    expect(await phone.sendTest()).toBe(false)
    expect(api.register).toHaveBeenCalledTimes(1)
  })
})
