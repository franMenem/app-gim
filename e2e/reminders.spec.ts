import { devices, expect, test, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import {
  closeDevices, count, Device, enterAs, importRoutine, kill, ROUTINE_CSV, rows, startApi, uploaded, noSideScroll, sized,
} from './support'

/*
 * Reminders end to end, with the accounts and the setup of `support.ts`. They run serially because they share ports;
 * each one starts with an empty database. Each phone's clock starts on a fixed Wednesday and runs by itself from
 * there: with a stopped clock neither the retries nor the "Sin subir todavía" wait would advance.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

const APP_PORT = 4320
const API_PORT = 8320
const API = `http://127.0.0.1:${API_PORT}`

const NOW = new Date(2026, 11, 16, 10, 0) // Wednesday
const TODAY = '2026-12-16'
const YESTERDAY = '2026-12-15'
const AT_NOW = /10:0\d/
const UNSYNCED = 'Sin subir todavía'
const UNSYNCED_LINE = 'Lo que falta subir todavía no cambia lo que suena.'

// the test server inherits the environment: here it has to be without the key
delete process.env.VAPID_PRIVATE_KEY

let api: ChildProcess | undefined
const extra: BrowserContext[] = []

test.beforeEach(async () => {
  api = await startApi(API_PORT)
})

test.afterEach(async () => {
  await Promise.all(extra.splice(0).map((c) => c.close()))
  await closeDevices()
  await kill(api)
})

async function phone(browser: Browser, username = 'ana', options?: BrowserContextOptions): Promise<Device> {
  const device = await Device.open(browser, 'iphone', APP_PORT, API, undefined, options)
  await device.page.clock.install({ time: NOW })
  await enterAs(device.page, username)
  return device
}

/** Another phone against the same `vite preview`: each context has its own database, cookies and service worker. */
async function anotherPhone(browser: Browser, first: Device, username: string): Promise<Page> {
  const context = await browser.newContext({ ...devices['iPhone 13'], baseURL: first.origin })
  extra.push(context)
  const page = await context.newPage()
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await page.clock.install({ time: NOW })
  await enterAs(page, username)
  return page
}

const mine = (page: Page) => page.getByRole('region', { name: 'Mis avisos' })
const today = (page: Page) => page.getByRole('region', { name: 'Avisos de hoy' })
const takenButton = (scope: Page | ReturnType<typeof today>) => scope.getByRole('button', { name: 'Tomado', exact: true })
const undoButton = (scope: Page | ReturnType<typeof today>) => scope.getByRole('button', { name: /^Tomado a las .*deshacer$/ })
const row = (page: Page, name: string) => mine(page).getByRole('listitem').filter({ hasText: name })

/** From "Avisos", through the app's buttons: it works the same offline. */
async function addReminder(page: Page, name: string, time = '09:00'): Promise<void> {
  await page.getByRole('link', { name: 'Agregar aviso' }).click()
  await page.getByLabel('Qué te recuerdo').fill(name)
  await page.getByLabel('A qué hora').fill(time)
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(row(page, name)).toBeVisible()
}

/** Creates one and leaves it uploaded, standing on "Avisos". */
async function withReminder(page: Page, name: string): Promise<string> {
  await page.goto('/avisos')
  await addReminder(page, name)
  await uploaded(page)
  return String((await rows(page, 'reminders')).find((r) => r.name === name)!.id)
}

const toToday = (page: Page) => page.getByRole('link', { name: 'Volver a Hoy' }).click()
const toList = (page: Page) => page.getByRole('link', { name: 'Ver todos' }).click()

/** Comes back to the app, which syncs on becoming visible. */
async function comeBack(page: Page): Promise<void> {
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
}

/**
 * A phone that knows about notifications: Playwright's WebKit cannot subscribe. The service worker is the real
 * one; only its `pushManager` is replaced.
 */
async function fakePush(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let permission: NotificationPermission = 'default'
    let subscription: unknown = null
    const manager = {
      getSubscription: async () => subscription,
      subscribe: async ({ applicationServerKey }: { applicationServerKey: Uint8Array }) => {
        const endpoint = 'https://web.push.apple.com/sub-de-prueba'
        subscription ??= {
          endpoint,
          options: { applicationServerKey: applicationServerKey.slice().buffer },
          toJSON: () => ({ endpoint, keys: { p256dh: 'p256dh-de-prueba', auth: 'auth-de-prueba' } }),
          unsubscribe: async () => {
            subscription = null
            Object.assign(window, { unsubscribed: true })
            return true
          },
        }
        return subscription
      },
    }
    Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', { configurable: true, get: () => manager })
    Object.defineProperty(window, 'PushManager', { configurable: true, value: class {} })
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: {
        get permission() { return permission },
        requestPermission: async () => (permission = 'granted'),
      },
    })
    Object.defineProperty(navigator, 'standalone', { configurable: true, value: true })
  })
}

type Sent = { method: string; path: string; body: unknown }

/**
 * Answers the reminder routes as if the server had the key, and records what reaches it. `fetch` is wrapped in the
 * page because with the service worker active `page.route` does not intercept (see `support.ts`).
 */
async function fakeRoutes(page: Page): Promise<() => Promise<Sent[]>> {
  await page.addInitScript((publicKey) => {
    const real = window.fetch.bind(window)
    const sent: Sent[] = []
    Object.assign(window, { reminderRequests: sent })
    window.fetch = async (input, init) => {
      const path = String(input)
      if (!path.startsWith('/api/avisos/')) return real(input, init)
      if (path === '/api/avisos/clave') return new Response(JSON.stringify({ publicKey }), { status: 200 })
      sent.push({ method: init!.method!, path, body: JSON.parse(String(init!.body)) })
      return new Response(null, { status: 204 })
    }
  }, randomBytes(65).toString('base64url'))
  /** What arrived since the last time it was looked at. */
  return () => page.evaluate(() => (window as unknown as { reminderRequests: Sent[] }).reminderRequests.splice(0))
}

test('from Today: add a reminder, mark it taken, undo, mark it again and see it in the history', async ({ browser }) => {
  const { page } = await phone(browser)
  await page.goto('/')
  await page.getByRole('link', { name: 'Avisos y suplementos' }).click()
  await expect(page.getByText('Todavía no creaste ninguno.')).toBeVisible()

  await page.getByRole('link', { name: 'Agregar aviso' }).click()
  await expect(page.getByRole('button', { name: 'Guardar' })).toBeDisabled()
  await page.getByRole('button', { name: 'Creatina' }).click()
  await page.getByLabel('A qué hora').fill('08:30')
  await page.getByRole('button', { name: 'sábado' }).click()
  await page.getByRole('button', { name: 'domingo' }).click()
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(row(page, 'Creatina')).toContainText('8:30 · lun, mar, mié, jue y vie')

  await toToday(page)
  await expect(today(page)).toContainText('Creatina')
  await expect(today(page)).toContainText('8:30')
  await takenButton(today(page)).click()
  await expect(undoButton(today(page))).toHaveText(AT_NOW)
  await expect.poll(() => count(page, 'reminderLogs')).toBe(1)
  await undoButton(today(page)).click()
  await expect(takenButton(today(page))).toBeVisible()
  await expect.poll(() => count(page, 'reminderLogs')).toBe(0)
  await takenButton(today(page)).click()
  await expect(undoButton(today(page))).toBeVisible()
  expect(await rows(page, 'reminderLogs')).toMatchObject([{ name: 'Creatina', day: TODAY }])

  await toList(page)
  await page.getByRole('link', { name: /^Historial/ }).click()
  await expect(page.getByRole('button', { name: 'Creatina' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('heading', { name: 'Diciembre' })).toBeVisible()
  await expect(page.getByText('Tomado 1 día en diciembre')).toBeVisible()
  await expect(page.getByRole('img', { name: '16: hoy, tomado' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Últimos' })).toContainText(/Hoy\s*Tomado a las 10:0\d/)
  await uploaded(page)
})

test('change name and time, pause, resume and delete: the taken log stays in the history', async ({ browser }) => {
  const { page } = await phone(browser)
  await withReminder(page, 'Omega 3')
  await toToday(page)
  await takenButton(today(page)).click()
  await expect(undoButton(today(page))).toBeVisible()

  await toList(page)
  await row(page, 'Omega 3').getByRole('link').click()
  await page.getByLabel('Qué te recuerdo').fill('Magnesio')
  await page.getByLabel('A qué hora').fill('21:15')
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(row(page, 'Magnesio')).toContainText('21:15')
  await expect(row(page, 'Omega 3')).toHaveCount(0)
  await toToday(page)
  await expect(today(page)).toContainText('Magnesio')
  await expect(undoButton(today(page))).toBeVisible() // what was marked still belongs to that reminder

  await toList(page)
  const active = mine(page).getByRole('switch', { name: 'Magnesio' })
  await active.click()
  await expect(active).not.toBeChecked()
  await expect(row(page, 'Magnesio')).toContainText('en pausa')
  await toToday(page)
  await expect(today(page).getByText('Hoy no tenés ninguno.')).toBeVisible()
  await expect(today(page).getByText('Magnesio')).toHaveCount(0)
  await toList(page)
  await active.click()
  await expect(active).toBeChecked()
  await toToday(page)
  await expect(today(page)).toContainText('Magnesio')

  await toList(page)
  await row(page, 'Magnesio').getByRole('link').click()
  await page.getByRole('button', { name: 'Borrar aviso' }).click()
  const sheet = page.getByRole('dialog', { name: 'Borrar aviso' })
  await sheet.getByRole('button', { name: 'Cancelar' }).click()
  await expect(sheet).toHaveCount(0)
  expect(await count(page, 'reminders')).toBe(1)
  await page.getByRole('button', { name: 'Borrar aviso' }).click()
  await sheet.getByRole('button', { name: 'Sí, borrar' }).click()
  await expect(page.getByText('Todavía no creaste ninguno.')).toBeVisible()

  await page.getByRole('link', { name: /^Historial/ }).click()
  await expect(page.getByRole('button', { name: 'Omega 3' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('Tomado 1 día en diciembre')).toBeVisible()
  await uploaded(page)
  expect(await count(page, 'reminders')).toBe(0)
  expect(await count(page, 'reminderLogs')).toBe(1)
})

test("two phones on the same account see each other's additions, taken doses and deletions; another account sees nothing", async ({ browser }) => {
  const first = await phone(browser)
  const a = first.page
  const b = await anotherPhone(browser, first, 'ana')
  const other = await anotherPhone(browser, first, 'beto')

  await withReminder(a, 'Creatina')
  await b.goto('/avisos')
  await expect(row(b, 'Creatina')).toBeVisible({ timeout: 20_000 })

  await toToday(b)
  await takenButton(today(b)).click()
  await uploaded(b)
  await toToday(a)
  await comeBack(a)
  await expect(undoButton(today(a))).toBeVisible({ timeout: 20_000 })

  // undoing also travels
  await undoButton(today(a)).click()
  await uploaded(a)
  await comeBack(b)
  await expect(takenButton(today(b))).toBeVisible({ timeout: 20_000 })
  await takenButton(today(b)).click()
  await uploaded(b)

  await other.goto('/')
  await expect(other.getByRole('link', { name: 'Avisos y suplementos' })).toBeVisible()
  await expect(other.getByText('Creatina')).toHaveCount(0)
  await withReminder(other, 'Vitamina D')
  expect((await rows(other, 'reminders')).map((r) => r.name)).toEqual(['Vitamina D'])
  expect(await count(other, 'reminderLogs')).toBe(0)

  await toList(a)
  await row(a, 'Creatina').getByRole('link').click()
  await a.getByRole('button', { name: 'Borrar aviso' }).click()
  await a.getByRole('button', { name: 'Sí, borrar' }).click()
  await uploaded(a)
  await comeBack(b)
  await expect.poll(() => count(b, 'reminders'), { timeout: 20_000 }).toBe(0)
  await b.getByRole('link', { name: 'Avisos y suplementos' }).click() // with none, "Hoy" goes back to that row
  await expect(b.getByText('Todavía no creaste ninguno.')).toBeVisible()
  await expect(b.getByText('Vitamina D')).toHaveCount(0)
  expect(await rows(b, 'reminderLogs')).toMatchObject([{ name: 'Creatina', day: TODAY }])
})

test('offline it is created and marked, a notice says it is not uploaded yet and once back online it is uploaded', async ({ browser }) => {
  const device = await phone(browser)
  const { page } = device
  await page.goto('/avisos')
  await expect(page.getByText('Todavía no creaste ninguno.')).toBeVisible()
  await device.offline()

  await addReminder(page, 'Creatina')
  await expect(row(page, 'Creatina')).toContainText(UNSYNCED, { timeout: 15_000 })
  await expect(page.getByText(UNSYNCED_LINE)).toBeVisible()
  await toToday(page)
  await takenButton(today(page)).click()
  await expect(undoButton(today(page))).toBeVisible()
  await expect(today(page)).toContainText(UNSYNCED, { timeout: 15_000 })
  expect(await count(page, 'outbox')).toBe(2)

  await device.online()
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await uploaded(page)
  await expect(page.getByText(UNSYNCED)).toHaveCount(0)
  await toList(page)
  await expect(row(page, 'Creatina')).toBeVisible()
  await expect(page.getByText(UNSYNCED)).toHaveCount(0)
  await expect(page.getByText(UNSYNCED_LINE)).toHaveCount(0)
})

test("what the notification opens shows that reminder and marks the day it says, even if it is yesterday's", async ({ browser }) => {
  const { page } = await phone(browser)
  const id = await withReminder(page, 'Creatina')

  await page.goto(`/avisos?aviso=${id}&dia=${YESTERDAY}`)
  await expect(page.getByRole('heading', { name: 'Creatina', level: 2 })).toBeVisible()
  await expect(page.getByText('Ayer a las 9:00')).toBeVisible()
  await expect(mine(page)).toHaveCount(0)
  await takenButton(page).click()
  await expect(undoButton(page)).toBeVisible()
  expect(await rows(page, 'reminderLogs')).toMatchObject([{ reminderId: id, day: YESTERDAY }])
  await uploaded(page)

  // today's is another one: it is still unmarked
  await page.goto(`/avisos?aviso=${id}&dia=${TODAY}`)
  await expect(page.getByText('Hoy a las 9:00')).toBeVisible()
  await expect(takenButton(page)).toBeVisible()

  await page.goto(`/avisos?aviso=no-existe&dia=${TODAY}`)
  await expect(row(page, 'Creatina')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Agregar aviso' })).toBeVisible()
  await expect(takenButton(page)).toHaveCount(0)
})

test('the built app: the service worker adds avisos-sw.js, navigates on receiving the message and opens Reminders offline', async ({ browser }) => {
  const device = await phone(browser)
  const { page } = device
  const id = await withReminder(page, 'Creatina')
  await toToday(page)

  const worker = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready
    const text = async (url: string) => {
      const response = await fetch(url)
      return { status: response.status, body: await response.text() }
    }
    return { state: registration.active?.state, sw: await text('/sw.js'), remindersSw: await text('/avisos-sw.js') }
  })
  // if `importScripts` had not been able to load the file, it would not have been installed
  expect(worker.state).toBe('activated')
  expect(worker.sw.body).toMatch(/importScripts\(["']avisos-sw\.js["']\)/)
  // without this, the button to update the app would do nothing
  expect(worker.sw.body).toContain('SKIP_WAITING')
  expect(worker.remindersSw.status).toBe(200)
  expect(worker.remindersSw.body).toContain('AVISOS_NAVEGAR')

  // the test builds the message here: the real `notificationclick` cannot be fired in this browser
  const send = (url: string) => page.evaluate((target) => {
    navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'AVISOS_NAVEGAR', url: target } }))
  }, url)
  await page.evaluate(() => Object.assign(window, { samePage: true }))
  await send(`https://otro.example/avisos?aviso=${id}&dia=${TODAY}`)
  await expect(page).toHaveURL(`${device.origin}/`)
  await send(`${device.origin}/avisos?aviso=${id}&dia=${TODAY}`)
  await expect(page).toHaveURL(`${device.origin}/avisos?aviso=${id}&dia=${TODAY}`)
  await expect(page.getByRole('heading', { name: 'Creatina', level: 2 })).toBeVisible()
  expect(await page.evaluate(() => 'samePage' in window)).toBe(true)

  await device.offline()
  await page.goto('/avisos')
  await expect(page.getByRole('heading', { name: 'Avisos', level: 1 })).toBeVisible()
  await expect(row(page, 'Creatina')).toBeVisible()
  expect(await page.evaluate(() => 'samePage' in window)).toBe(false) // it loaded again, from the service worker
})

test('turn on on this phone, send a test one and turn off', async ({ browser }) => {
  const { page } = await phone(browser)
  await fakePush(page)
  const sent = await fakeRoutes(page)
  await page.goto('/avisos')

  const onPhone = page.getByRole('switch', { name: 'Avisos en este teléfono' })
  const probe = page.getByRole('button', { name: 'Mandar uno de prueba' })
  await expect(onPhone).toBeEnabled()
  await expect(onPhone).not.toBeChecked()
  await expect(probe).toHaveCount(0)

  await onPhone.click()
  await expect(onPhone).toBeChecked()
  await expect(page.getByText('Prendidos. Llegan con la app cerrada.')).toBeVisible()
  const endpoint = 'https://web.push.apple.com/sub-de-prueba'
  const timezone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)
  expect(await sent()).toEqual([{
    method: 'PUT', path: '/api/avisos/dispositivo',
    body: { endpoint, p256dh: 'p256dh-de-prueba', auth: 'auth-de-prueba', timezone },
  }])

  await probe.click()
  await expect(page.getByText('Listo: salió. Tiene que llegar en un momento.')).toBeVisible()
  expect(await sent()).toEqual([{ method: 'POST', path: '/api/avisos/prueba', body: { endpoint } }])

  await onPhone.click()
  await expect(onPhone).not.toBeChecked()
  await expect(probe).toHaveCount(0)
  const later: Sent[] = []
  await expect.poll(async () => (later.push(...await sent()), later))
    .toEqual([{ method: 'DELETE', path: '/api/avisos/dispositivo', body: { endpoint } }])
  expect(await page.evaluate(() => 'unsubscribed' in window)).toBe(true)
})

test('without the key on the server, the screen says they are not available yet', async ({ browser }) => {
  const { page } = await phone(browser)
  await fakePush(page) // without this it does not get to asking: this browser cannot receive notifications
  const key = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/avisos/clave')
  await page.goto('/avisos')
  const response = await key
  expect(response.status()).toBe(503)
  expect(await response.json()).toMatchObject({ code: 'reminders_off' })
  await expect(page.getByText('Todavía no están disponibles')).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Avisos en este teléfono' })).toHaveCount(0)

  // they can still be added and marked
  await addReminder(page, 'Creatina')
  await toToday(page)
  await takenButton(today(page)).click()
  await expect(undoButton(today(page))).toBeVisible()
  await expect(page.getByText('Apagados en este teléfono.')).toHaveCount(0)
  await uploaded(page)
})

/**
 * Changes the width and discards the first load: on Linux, WebKit leaves it with the zoom of the previous width
 * (`innerWidth` 475 with the page drawn at 320) and only the next one comes out right.
 */
async function resize(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 700 })
  await page.goto('/avisos')
  await expect(page.getByRole('heading', { name: 'Avisos', exact: true })).toBeVisible()
}

/** The screen does not shift sideways and everything that can be tapped is 44 px tall or more. */
async function measure(page: Page, screen: string, width: number): Promise<void> {
  const found = await page.evaluate((width) => {
    const controls = Array.from(document.querySelectorAll<HTMLElement>('button, a[href], input, [role="switch"]'))
    return {
      scroll: document.documentElement.scrollWidth,
      inner: window.innerWidth,
      outside: Array.from(document.querySelectorAll<HTMLElement>('body *'))
        // against the requested width: if something overflows, `innerWidth` stretches with it and does not show it
        .filter((el) => el.getBoundingClientRect().right > width + 0.5)
        .map((el) => {
          const { left, right } = el.getBoundingClientRect()
          return `${el.tagName}.${el.getAttribute('class')} ${Math.round(left)}-${Math.round(right)} (${el.scrollWidth}) ${el.textContent?.slice(0, 30)}`
        }),
      view: `${window.innerWidth}x${window.innerHeight}, scale ${window.visualViewport?.scale}`,
      short: controls
        // links inside a sentence are text, not buttons
        .filter((el) => !(el.tagName === 'A' && el.parentElement?.tagName === 'P'))
        .map((el) => ({ label: el.getAttribute('aria-label') ?? el.textContent?.slice(0, 30), height: el.getBoundingClientRect().height }))
        .filter((c) => c.height > 0 && c.height < 43.5),
    }
  }, width)
  const where = `${screen} at ${width} px`
  expect.soft(found.inner, `${where}: ${found.view}`).toBe(width)
  expect.soft(found.scroll, `${where}: horizontal overflow`).toBeLessThanOrEqual(width)
  expect.soft(found.outside, `${where}: goes off screen`).toEqual([])
  expect.soft(found.short, `${where}: less than 44 px tall`).toEqual([])
}

test('at 390 and 320 px, an 80-character name without spaces does not overflow and the buttons are 44 px', async ({ browser }) => {
  const NAME = 'W'.repeat(80)
  const { page } = await phone(browser)
  await fakePush(page)
  await fakeRoutes(page)
  const id = await withReminder(page, NAME)

  for (const width of [390, 320]) {
    await resize(page, width)
    const visit = async (screen: string, path: string, ready: () => Promise<unknown>) => {
      await page.goto(path)
      await ready()
      await measure(page, screen, width)
    }
    const name = () => expect(page.getByText(NAME).first()).toBeVisible()
    const onPhone = page.getByRole('switch', { name: 'Avisos en este teléfono' })

    // with no routine and with the turned-off notice
    await visit('Hoy', '/', async () => {
      await name()
      await expect(page.getByText('Apagados en este teléfono.')).toBeVisible()
    })
    await takenButton(today(page)).click()
    await expect(undoButton(today(page))).toBeVisible()
    await measure(page, 'Today, already taken', width)

    await visit('Avisos', '/avisos', async () => {
      await name()
      await expect(onPhone).toBeEnabled()
    })
    await onPhone.click()
    await expect(page.getByRole('button', { name: 'Mandar uno de prueba' })).toBeVisible()
    await measure(page, 'Reminders turned on', width)
    await onPhone.click()
    await expect(onPhone).not.toBeChecked()

    await visit('El aviso de la notificación', `/avisos?aviso=${id}&dia=${TODAY}`, name)
    await visit('Nuevo aviso', '/avisos/nuevo', () => expect(page.getByLabel('Qué te recuerdo')).toBeVisible())
    await page.getByLabel('Qué te recuerdo').fill(NAME)
    await measure(page, 'New reminder, filled in', width)
    await visit('Cambiar aviso', `/avisos/${id}`, () => expect(page.getByLabel('Qué te recuerdo')).toHaveValue(NAME))
    await page.getByRole('button', { name: 'Borrar aviso' }).click()
    await expect(page.getByRole('dialog', { name: 'Borrar aviso' })).toBeVisible()
    await measure(page, 'Confirm the deletion', width)
    await visit('Historial', '/avisos/historial', () => expect(page.getByText('Tomado 1 día en diciembre')).toBeVisible())

    await page.goto('/')
    await undoButton(today(page)).click()
    await expect(takenButton(today(page))).toBeVisible()
  }

  // "Hoy" with a routine loaded
  await importRoutine(page, ROUTINE_CSV)
  for (const width of [390, 320]) {
    await resize(page, width)
    await page.goto('/')
    await expect(today(page)).toContainText(NAME)
    await measure(page, 'Today with a routine', width)
  }
})

/** With the screen standing on "Nuevo aviso": three times of day and the count in grams. */
async function addTracked(page: Page, name: string, count: string): Promise<void> {
  await page.getByRole('link', { name: 'Agregar aviso' }).click()
  await page.getByLabel('Qué te recuerdo').fill(name)
  await page.getByRole('button', { name: '+ Agregar otra hora' }).click()
  await page.getByRole('button', { name: '+ Agregar otra hora' }).click()
  await page.getByLabel('Hora 2', { exact: true }).fill('15:00')
  await page.getByLabel('Hora 3', { exact: true }).fill('21:00')
  await page.getByRole('switch', { name: 'Llevar la cuenta' }).click()
  await page.getByLabel('Cuánto tomo cada vez').fill('5')
  await page.getByLabel('Cuánto tengo ahora').fill(count)
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(row(page, name)).toBeVisible()
}

/** Screenshot, with no sideways scroll. */
async function shot(page: Page, name: string): Promise<void> {
  await noSideScroll(page, name)
  await page.screenshot({ path: test.info().outputPath(`${name}.png`), fullPage: true })
}

const account = (page: Page, name: string) => row(page, name).getByRole('link', { name: /^Qued|^Falta/ })

for (const width of [390, 320]) {
  test(`three times a day and the count: tick, untick, buy, correct, running low and "2/3", at ${width} px`, async ({ browser }) => {
    const { page } = await phone(browser, 'ana', sized(width, 664))
    await page.goto('/avisos')
    await addTracked(page, 'Creatina', '300')
    await expect(row(page, 'Creatina')).toContainText('9:00, 15:00 y 21:00 · todos los días')
    await expect(account(page, 'Creatina')).toContainText('Quedan 300 g · 20 días')
    await shot(page, 'my-reminders')

    await toToday(page)
    const rowsToday = today(page).getByRole('listitem')
    await expect(rowsToday).toHaveCount(3)
    await takenButton(rowsToday.nth(0)).click()
    await takenButton(rowsToday.nth(1)).click()
    await expect.poll(() => count(page, 'reminderLogs')).toBe(2)
    await toList(page)
    await expect(account(page, 'Creatina')).toContainText('Quedan 290 g')
    await toToday(page)
    await undoButton(rowsToday.nth(1)).click()
    await toList(page)
    await expect(account(page, 'Creatina')).toContainText('Quedan 295 g')
    await toToday(page)
    await takenButton(rowsToday.nth(1)).click()

    await toList(page)
    await page.getByRole('link', { name: /^Historial/ }).click()
    await expect(page.getByRole('img', { name: '16: hoy, tomado 2 de 3' })).toHaveText('2/3')
    await shot(page, 'history')

    await page.goto('/avisos')
    await account(page, 'Creatina').click()
    await page.getByRole('button', { name: 'Corregir cantidad' }).click()
    await page.getByLabel('¿Cuánto tenés ahora?').fill('45')
    await page.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByText('Alcanza para 3 días de toma')).toBeVisible()
    await shot(page, 'account')
    await page.goto('/')
    await expect(page.getByText('Te queda Creatina para 3 días. Comprá más.')).toBeVisible()
    await shot(page, 'today')

    await page.getByRole('link', { name: 'Ver la cuenta de Creatina' }).click()
    await page.getByRole('button', { name: 'Compré más' }).click()
    // the field's focus ring is drawn outside: it has to fit in the sheet, which clips what sticks out
    await page.getByLabel('¿Cuánto trae?').focus()
    const room = await page.getByLabel('¿Cuánto trae?').evaluate(input => {
      let box = input.parentElement!
      while (getComputedStyle(box).overflowY !== 'auto') box = box.parentElement!
      const [outer, inner] = [box.getBoundingClientRect(), input.getBoundingClientRect()]
      return Math.min(inner.left - outer.left, inner.top - outer.top, outer.bottom - inner.bottom)
    })
    expect(room).toBeGreaterThanOrEqual(3)
    await page.getByLabel('¿Cuánto trae?').fill('300')
    await page.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByText('345 g', { exact: true })).toBeVisible()
    await page.goto('/')
    await expect(page.getByText(/Comprá más/)).toHaveCount(0)
    await uploaded(page)
  })
}

test('two offline devices end up with the same amount', async ({ browser }) => {
  const first = await phone(browser)
  const second = await Device.open(browser, 'iphone', APP_PORT + 1, API)
  // ten minutes ahead: its purchase has to fall after the count that the first one makes
  await second.page.clock.install({ time: new Date(NOW.getTime() + 10 * 60_000) })
  await enterAs(second.page, 'ana')

  await first.page.goto('/avisos')
  await addTracked(first.page, 'Creatina', '300')
  await uploaded(first.page)
  await second.page.goto('/avisos')
  await expect(row(second.page, 'Creatina')).toBeVisible({ timeout: 20_000 })

  await first.offline()
  await second.offline()
  await toToday(first.page)
  await takenButton(today(first.page).getByRole('listitem').nth(0)).click()
  await toToday(second.page)
  await takenButton(today(second.page).getByRole('listitem').nth(1)).click()
  await toList(second.page)
  await account(second.page, 'Creatina').click()
  await second.page.getByRole('button', { name: 'Compré más' }).click()
  await second.page.getByLabel('¿Cuánto trae?').fill('100')
  await second.page.getByRole('button', { name: 'Guardar' }).click()

  await first.online()
  await second.online()
  await comeBack(first.page)
  await uploaded(first.page)
  await comeBack(second.page)
  await uploaded(second.page)
  await comeBack(first.page)
  await toList(first.page)
  await second.page.getByRole('link', { name: 'Volver a Avisos' }).click()
  for (const page of [first.page, second.page]) {
    await expect(account(page, 'Creatina')).toContainText('Quedan 390 g', { timeout: 20_000 })
  }
})
