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

describe('what it shows', () => {
  test('off at first, loading if they were on here, and on once checked', async () => {
    expect(status(phoneOf())).toBe('off')
    const phone = await turnedOn()
    expect(status(phone)).toBe('loading')
    await phone.check()
    expect(status(phone)).toBe('on')
  })

  test('in iPhone Safari without installing, it asks to install and touches nothing', async () => {
    Object.assign(navigator, { standalone: false })
    const phone = phoneOf()
    await phone.loadKey()
    await phone.enable()
    expect(status(phone)).toBe('install')
    expect(push.requestPermission).not.toHaveBeenCalled()
  })

  test('a browser without notifications cannot', () => {
    Reflect.deleteProperty(globalThis, 'PushManager')
    expect(status(phoneOf())).toBe('unsupported')
  })

  test('with permission denied it is blocked, also if denied when turning on', async () => {
    push.state.answer = 'denied'
    const phone = phoneOf()
    await phone.loadKey()
    await phone.enable()
    expect(status(phone)).toBe('blocked')
    expect(push.manager.subscribe).not.toHaveBeenCalled()
    expect(status(phoneOf())).toBe('blocked')
  })

  test('if the permission prompt is closed it stays off and without error', async () => {
    push.state.answer = 'default'
    const phone = phoneOf()
    await phone.loadKey()
    await phone.enable()
    expect(phone.getState()).toMatchObject({ status: 'off', busy: false })
    expect(phone.getState().error).toBeUndefined()
  })

  test('without the key on the server it is unavailable', async () => {
    api.publicKey.mockImplementation(fail('reminders_off'))
    const phone = phoneOf()
    await phone.loadKey()
    expect(phone.getState()).toMatchObject({ status: 'unavailable', hasKey: false })
  })

  test('notifies subscribers when it changes, and the state is the same object if it did not change', async () => {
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

  test('as a guest it does nothing', async () => {
    const phone = createPhoneReminders({ api })
    await phone.loadKey()
    await phone.enable()
    await phone.check()
    await phone.leave()
    expect(status(phone)).toBe('off')
    expect(api.publicKey).not.toHaveBeenCalled()
    expect(push.requestPermission).not.toHaveBeenCalled()
  })

  test('closing the Today banner is remembered until signing out', async () => {
    phoneOf().hideNotice()
    expect(phoneOf().getState().noticeHidden).toBe(true)
    await phoneOf().disable()
    expect(phoneOf().getState().noticeHidden).toBe(true)
    await phoneOf().leave()
    expect(phoneOf().getState().noticeHidden).toBe(false)
  })
})

describe('turning on', () => {
  test('permission is requested in the same tap, before any wait', async () => {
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

  test('without the key for lack of signal: "offline" and permission is not requested; with signal, the next tap works', async () => {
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
    'if the server does not register it (%s), the subscription is undone and it stays off', async (code, error) => {
      api.register.mockImplementation(fail(code))
      const phone = phoneOf()
      await phone.loadKey()
      await phone.enable()
      expect(phone.getState()).toMatchObject({ status: 'off', error, busy: false })
      expect(push.state.subscription).toBeNull()
      expect(status(phoneOf())).toBe('off')
    })

  test('with expired access it does not turn on and says so', async () => {
    api.register.mockImplementation(fail('no_access'))
    const phone = phoneOf()
    await phone.loadKey()
    await phone.enable()
    expect(status(phone)).toBe('expired')
    expect(push.state.subscription).toBeNull()
    expect(onNoAccess).toHaveBeenCalled()
  })

  test('a subscription the server considers expired is swapped for another', async () => {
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

  test('a subscription with a different key is swapped', async () => {
    const old = push.subscribed(OTHER_KEY)
    const phone = phoneOf()
    await phone.loadKey()
    await phone.enable()
    expect(old.unsubscribe).toHaveBeenCalled()
    expect(push.state.subscription).not.toBe(old)
  })

  test('another account on the same phone starts off', async () => {
    await turnedOn()
    expect(status(phoneOf('beto'))).toBe('off')
    await phoneOf('beto').check()
    expect(api.register).not.toHaveBeenCalled()
  })

  test('with a broken localStorage nothing breaks', async () => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => { throw new Error('full') })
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

describe('keeping it alive', () => {
  test('with a subscription and permission it sends it at most once an hour', async () => {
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

  test('with the clock behind it does not stay waiting', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const phone = await turnedOn()
    vi.setSystemTime(Date.now() - HOUR)
    await phone.check()
    expect(api.register).toHaveBeenCalledTimes(1)
  })

  test('changing the subscription voids the limit', async () => {
    const phone = await turnedOn()
    push.state.subscription = null
    push.subscribed()
    await phone.check()
    expect(api.register).toHaveBeenCalledTimes(1)
  })

  test('changing time zone voids the limit until a send succeeds', async () => {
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

  test('entering the password again voids the limit and sends, even with one in flight', async () => {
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

  test('two runs at once are one', async () => {
    const phone = await turnedOn()
    push.state.subscription = null
    await Promise.all([phone.check(), phone.check()])
    expect(push.manager.subscribe).toHaveBeenCalledTimes(1)
    expect(api.register).toHaveBeenCalledTimes(1)
  })

  test.each([['without a subscription', undefined], ['with another key', OTHER_KEY]])('%s subscribes again', async (_n, key) => {
    const phone = await turnedOn()
    push.state.subscription = null
    if (key) push.subscribed(key)
    await phone.check()
    expect(status(phone)).toBe('on')
    expect(push.manager.subscribe).toHaveBeenCalled()
    expect(api.register).toHaveBeenCalledTimes(1)
    expect(push.requestPermission).not.toHaveBeenCalled()
  })

  test('if iOS does not allow it without a tap, it stopped receiving; with the button it comes back', async () => {
    const phone = await turnedOn()
    push.state.subscription = null
    push.state.gesture = false
    await phone.check()
    expect(status(phone)).toBe('stopped')
    push.state.gesture = true
    await phone.enable()
    expect(status(phone)).toBe('on')
  })

  test.each(['denied', 'default'] as const)('without permission (%s) it sends nothing', async permission => {
    const phone = await turnedOn()
    push.state.permission = permission
    await phone.check()
    expect(status(phone)).toBe(permission === 'denied' ? 'blocked' : 'stopped')
    expect(api.register).not.toHaveBeenCalled()
    expect(push.manager.subscribe).not.toHaveBeenCalled()
  })

  test('the server considers it expired: it is swapped for another and sent', async () => {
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

  test('expired and unable to subscribe again: it stopped receiving', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const phone = await turnedOn()
    vi.setSystemTime(Date.now() + HOUR)
    push.state.gesture = false
    api.register.mockImplementation(fail('subscription_gone'))
    await phone.check()
    expect(status(phone)).toBe('stopped')
    expect(push.state.subscription).toBeNull()
  })

  test('expired access: it says so, is remembered offline and goes away once the password is entered again', async () => {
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

  test('expired access is also noticed when requesting the key', async () => {
    const phone = await turnedOn()
    api.publicKey.mockImplementation(fail('no_access'))
    await phone.check()
    expect(status(phone)).toBe('expired')
    expect(api.register).not.toHaveBeenCalled()
  })

  test('offline it stays on and without error', async () => {
    const phone = await turnedOn()
    api.publicKey.mockImplementation(fail('offline'))
    await phone.check()
    expect(phone.getState()).toMatchObject({ status: 'on' })
    expect(phone.getState().error).toBeUndefined()
  })

  test('runs when the app is opened and when it is viewed again', async () => {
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

  test('turning off in the middle of a run leaves it off', async () => {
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

describe('sync returned 401', () => {
  test('checks right away, without waiting the hour, and it ends up expired', async () => {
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

  test('if the password was entered in the meantime, it stays on', async () => {
    const phone = await turnedOn()
    await phone.check()
    await phone.accessDenied()
    expect(api.register).toHaveBeenCalledTimes(1)
    expect(status(phone)).toBe('on')
  })

  test('turned off here, it does nothing', async () => {
    const phone = phoneOf()
    await phone.accessDenied()
    expect(api.publicKey).not.toHaveBeenCalled()
    expect(status(phone)).toBe('off')
  })
})

test('knows whether they were on here, also with permission denied', async () => {
  expect(phoneOf().getState().wasOn).toBe(false)
  const phone = await turnedOn()
  push.state.permission = 'denied'
  await phone.check()
  expect(phone.getState()).toMatchObject({ status: 'blocked', wasOn: true })
  await phone.disable()
  expect(phone.getState()).toMatchObject({ status: 'blocked', wasOn: false })
})

describe('turning off and signing out', () => {
  test('turning off unregisters on the phone and on the server', async () => {
    const phone = await turnedOn()
    const sub = push.state.subscription!
    await phone.disable()
    expect(sub.unsubscribe).toHaveBeenCalled()
    expect(api.forget).toHaveBeenCalledWith(sub.endpoint)
    expect(status(phone)).toBe('off')
    expect(status(phoneOf())).toBe('off')
  })

  test('turning on before it finishes turning off leaves a new subscription, registered and not unregistered', async () => {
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

  test('offline it ends up off all the same', async () => {
    api.forget.mockImplementation(fail('offline'))
    const phone = await turnedOn()
    await phone.disable()
    expect(phone.getState()).toMatchObject({ status: 'off', busy: false })
    expect(push.state.subscription).toBeNull()
  })

  test.each([['offline', fail('offline')], ['with the server hanging', never]])(
    'signing out %s turns off, deletes the marker and does not hang', async (_n, forget) => {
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

  test('signing out does not hang either if the service worker is never ready', async () => {
    const phone = await turnedOn()
    Object.assign(navigator.serviceWorker, { ready: never() })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const left = vi.fn()
    void phone.leave().then(left)
    await vi.advanceTimersByTimeAsync(3000)
    expect(left).toHaveBeenCalled()
  })
})

describe('the test notification', () => {
  async function on() {
    const phone = await turnedOn()
    await phone.check()
    return phone
  }

  test('is sent to this phone', async () => {
    const phone = await on()
    expect(await phone.sendTest()).toBe(true)
    expect(api.test).toHaveBeenCalledWith(push.state.subscription!.endpoint)
  })

  test.each([['too_many', 'wait'], ['offline', 'offline'], ['push_failed', 'failed'], ['server_error', 'failed']])(
    'a %s is shown as %s', async (code, error) => {
      const phone = await on()
      api.test.mockImplementation(fail(code))
      expect(await phone.sendTest()).toBe(false)
      expect(phone.getState()).toMatchObject({ status: 'on', error, busy: false })
    })

  test('if it stopped receiving it subscribes again, and if iOS does not allow it, it says so', async () => {
    const phone = await on()
    api.test.mockImplementation(fail('subscription_gone'))
    expect(await phone.sendTest()).toBe(false)
    expect(api.register).toHaveBeenCalledTimes(1)
    expect(phone.getState()).toMatchObject({ status: 'on', error: 'failed' })

    push.state.gesture = false
    await phone.sendTest()
    expect(status(phone)).toBe('stopped')
  })

  test('if the server does not have it, it registers it again', async () => {
    const phone = await on()
    api.test.mockImplementation(fail('not_found'))
    expect(await phone.sendTest()).toBe(false)
    expect(api.register).toHaveBeenCalledTimes(1)
  })
})
