import { expect, test, type Browser, type Page } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import {
  activeDb, allSaved, closeDevices, count, Device, dump, enterAs, entered, fillSignIn, finishSession, GUEST,
  importRoutine, kill, leave, NO_ROUTINES, ROUTINE_CSV, rows, sections, seedGuest, signedOut, signIn, slowSync,
  startApi, startDay, tickNext, uploaded,
} from './support'

/*
 * "Entrar", the app's front door (the setup is in `support.ts`). They run serially because they share ports, their own
 * so they can run alongside the others; each one starts with an empty database.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

const API_PORT = 8793
const API = `http://127.0.0.1:${API_PORT}`

let api: ChildProcess | undefined

const open = (browser: Browser, kind: 'iphone' | 'computer', target = API) =>
  Device.open(browser, kind, kind === 'iphone' ? 4186 : 4187, target)

test.beforeEach(async () => {
  api = await startApi(API_PORT)
})

test.afterEach(async () => {
  await closeDevices()
  await kill(api)
})

const signInButton = (page: Page) => page.getByRole('button', { name: 'Entrar', exact: true })
const join = (page: Page) => page.getByRole('button', { name: 'Sí, sumarlas a mi cuenta' }).click()

/** Guest data with an open Monday workout, with two sets. Ends on "Entrar". */
async function seedOpenSession(page: Page): Promise<void> {
  await seedGuest(page, async () => {
    await importRoutine(page, ROUTINE_CSV)
    await startDay(page, 'lunes')
    await tickNext(page)
    await tickNext(page)
  })
  await expect(page.getByText('Lunes · 2 series')).toBeVisible()
  // you can type, but not sign in
  await page.getByLabel('Usuario', { exact: true }).fill('ana')
  await page.getByLabel('Contraseña', { exact: true }).fill('cualquiera')
  await expect(signInButton(page)).toBeDisabled()
}

test('as a guest, any route shows the sign-in screen; signing in leads to Today and signing out goes back to sign-in', async ({ browser }) => {
  const { page, origin } = await open(browser, 'iphone')
  for (const path of ['/', '/rutinas', '/rutinas/agregar', '/cuenta', '/rutina', '/dia/x', '/no-existe']) {
    await page.goto(path)
    await signedOut(page)
    await expect(page, path).toHaveURL(`${origin}/`)
  }

  await enterAs(page, 'ana') // checks that "Hoy" is reached
  await leave(page)
  await expect(page).toHaveURL(`${origin}/`)
})

test('once signed in, it cold-starts offline without ever showing the sign-in screen, and training works', async ({ browser }) => {
  const iphone = await open(browser, 'iphone')
  const context = iphone.page.context()
  // records whether the "Contraseña" field ever existed, even for an instant
  await context.addInitScript(() => {
    const seen = window as unknown as { sawPassword: boolean }
    seen.sawPassword = false
    const field = 'input[type="password"]'
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of Array.from(record.addedNodes)) {
          if (node instanceof Element && (node.matches(field) || node.querySelector(field))) seen.sawPassword = true
        }
      }
    }).observe(document, { childList: true, subtree: true })
  })
  const sawPassword = (page: Page) => page.evaluate(() => (window as unknown as { sawPassword: boolean }).sawPassword)

  await iphone.page.goto('/')
  await expect(signInButton(iphone.page)).toBeVisible()
  expect(await sawPassword(iphone.page), 'the probe works: it records on Entrar').toBe(true)

  await enterAs(iphone.page, 'ana')
  await importRoutine(iphone.page, ROUTINE_CSV)
  await uploaded(iphone.page)

  await iphone.offline()
  await iphone.page.close()
  iphone.page = await context.newPage()
  const page = iphone.page
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Empezar lunes' })).toBeVisible()
  await expect(sections(page)).toBeVisible()
  expect(await sawPassword(page)).toBe(false)

  await startDay(page, 'lunes')
  await tickNext(page)
  await tickNext(page)
  await finishSession(page)
  expect(await count(page, 'setLogs')).toBe(2)
  expect(await sawPassword(page)).toBe(false)
})

test('an open guest workout is finished, then sign in and it is merged', async ({ browser }) => {
  const { page } = await open(browser, 'iphone')
  await seedOpenSession(page)

  await page.getByRole('button', { name: 'Terminarlo y guardarlo' }).click()
  await expect(page.getByText('Quedó un entrenamiento sin terminar')).toBeHidden()
  const before = await dump(page, GUEST)
  expect(before.sessions).toEqual([expect.objectContaining({ finishedAt: expect.any(String) })])
  expect(before.setLogs).toHaveLength(2)

  await expect(signInButton(page)).toBeEnabled()
  await signInButton(page).click()
  // the password typed while it was locked was an arbitrary one
  await expect(page.getByRole('alert')).toHaveText('Usuario o contraseña incorrectos.')
  await fillSignIn(page, 'ana')
  await join(page)
  await entered(page, 'ana')
  expect(await dump(page)).toEqual(before)
})

test('an open guest workout is discarded and does not reach the account', async ({ browser }) => {
  const { page } = await open(browser, 'iphone')
  await seedOpenSession(page)

  await page.getByRole('button', { name: 'Descartarlo', exact: true }).click()
  await expect(page.getByText('Se borran 2 series. No se puede deshacer.')).toBeVisible()
  // the app ignores taps in the first 600 ms, so that a double tap does not confirm
  await page.waitForTimeout(700)
  await page.getByRole('button', { name: 'Sí, descartarlo' }).click()
  await expect(page.getByText('Quedó un entrenamiento sin terminar')).toBeHidden()
  await expect(signInButton(page)).toBeEnabled()
  expect(await count(page, 'sessions', GUEST)).toBe(0)
  expect(await count(page, 'setLogs', GUEST)).toBe(0)

  await signIn(page, 'ana')
  await join(page)
  await entered(page, 'ana')
  expect(await count(page, 'routines')).toBe(1)
  expect(await count(page, 'sessions')).toBe(0)
  expect(await count(page, 'setLogs')).toBe(0)
})

test('adding the data and being left unable to sync: Today lets you start, and once back online everything uploads', async ({ browser }) => {
  const slow = await slowSync(API_PORT)
  const iphone = await open(browser, 'iphone', slow.url)
  const page = iphone.page
  await seedGuest(page, () => importRoutine(page, ROUTINE_CSV))

  slow.cut = true
  await signIn(page, 'ana')
  await join(page)
  await expect(page.getByRole('button', { name: 'Empezar lunes' })).toBeVisible({ timeout: 20_000 })
  await expect.poll(() => slow.cuts).toBeGreaterThan(0)
  await startDay(page, 'lunes')
  await tickNext(page)
  await finishSession(page)
  expect(await count(page, 'outbox')).toBeGreaterThan(0)
  expect((await rows(page, 'meta')).map((m) => m.key)).not.toContain('lastSyncAt')

  slow.cut = false
  await page.goto('/cuenta') // syncs on load
  await allSaved(page)
  const mine = await dump(page)
  expect(mine.setLogs).toHaveLength(1)

  const computer = await open(browser, 'computer')
  await enterAs(computer.page, 'ana')
  expect(await dump(computer.page)).toEqual(mine)
})

test('cancel the question and sign in with another account without adding leaves the data as guest data', async ({ browser }) => {
  const { page } = await open(browser, 'iphone')
  await seedGuest(page, () => importRoutine(page, ROUTINE_CSV))
  const before = await dump(page, GUEST)

  await fillSignIn(page, 'ana')
  await expect(page.getByText('¿Son tuyas?')).toBeVisible()
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click()
  await expect(page.getByLabel('Usuario', { exact: true })).toHaveValue('')

  await fillSignIn(page, 'beto') // without reloading
  await expect(page.getByText('¿Son tuyas?')).toBeVisible()
  await page.getByRole('button', { name: 'No, dejarlas aparte' }).click()
  await entered(page, 'beto')
  expect(await activeDb(page)).not.toBe(GUEST)
  expect(await count(page, 'routines')).toBe(0)
  await page.goto('/rutinas')
  await expect(page.getByText(NO_ROUTINES)).toBeVisible()
  expect(await dump(page, GUEST)).toEqual(before)

  await leave(page)
  await expect(page.getByRole('region', { name: 'Datos sin cuenta' })).toBeVisible()
})
