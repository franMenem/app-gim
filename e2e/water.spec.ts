import { expect, test, type Browser, type Page } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import { allSaved, closeDevices, count, Device, dump, enterAs, kill, startApi, uploaded } from './support'

/* Water end to end: production build, real server and two devices (the setup is in `support.ts`). */
test.describe.configure({ mode: 'serial' })
test.setTimeout(90_000)

const API_PORT = 8350
const APP_PORTS = { iphone: 4350, computer: 4351 } as const
const USER = 'duenia'

let api: ChildProcess | undefined
let timezoneId: string

/** A time zone where it is now about noon: the run never crosses midnight, whatever time it is. */
const noonZone = (now = new Date()): string => {
  const behind = now.getUTCHours() - 12
  return `Etc/GMT${behind < 0 ? behind : `+${behind}`}` // in `Etc`, the sign is reversed
}

test.beforeEach(async () => {
  timezoneId = noonZone()
  api = await startApi(API_PORT)
})

test.afterEach(async () => {
  await closeDevices()
  await kill(api)
})

/** A device already signed in to the account, looking at "Hoy". */
async function connected(browser: Browser, kind: keyof typeof APP_PORTS): Promise<Device> {
  const device = await Device.open(browser, kind, APP_PORTS[kind], `http://127.0.0.1:${API_PORT}`, undefined, { timezoneId })
  await enterAs(device.page, USER)
  await device.page.goto('/') // signing in leaves you on "Cuenta"
  return device
}

const card = (page: Page) => page.getByRole('region', { name: 'Agua' })
/** The total at zero: without the anchor, "0 ml" is also inside "250 ml". */
const NOTHING = /(?<![\d.])0 ml de 2\.000/
const glass = (page: Page) => page.getByRole('button', { name: 'Sumar un vaso, 250 ml' })
const bottle = (page: Page) => page.getByRole('button', { name: 'Sumar una botella, 500 ml' })

async function setGoal(page: Page, ml: string): Promise<void> {
  await page.getByRole('link', { name: 'Poner un objetivo' }).click()
  await page.getByRole('textbox', { name: 'Objetivo por día (ml)' }).fill(ml)
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(card(page)).toContainText(`de ${Number(ml).toLocaleString('es-AR', { useGrouping: 'always' })}`)
}

test('goal, add, undo and delete, and the same on the other device', async ({ browser }) => {
  const iphone = await connected(browser, 'iphone')
  await setGoal(iphone.page, '2000')

  const height = async () => (await card(iphone.page).boundingBox())!.height
  const empty = await height()
  await glass(iphone.page).click()
  await bottle(iphone.page).click()
  await expect(card(iphone.page)).toContainText('750 ml de 2.000')
  expect(await height()).toBe(empty) // "Deshacer" does not shift what is below
  await iphone.page.getByRole('button', { name: 'Deshacer último: 500 ml' }).click()
  await expect(card(iphone.page)).toContainText('250 ml de 2.000')

  await iphone.page.getByRole('link', { name: 'Ver más' }).click()
  const remove = iphone.page.getByRole('button', { name: /^Borrar/ })
  await remove.click()
  await iphone.page.waitForTimeout(700) // a second tap right away is the same gesture
  await iphone.page.getByRole('button', { name: /^Tocá otra vez para borrar/ }).click()
  await expect(card(iphone.page)).toContainText(NOTHING)
  await expect.poll(() => count(iphone.page, 'waterLogs')).toBe(0)
  await uploaded(iphone.page)

  const computer = await connected(browser, 'computer')
  await expect(card(computer.page)).toContainText(NOTHING)
})

test('a glass on each device offline: back online both remain and the total is the same', async ({ browser }) => {
  const iphone = await connected(browser, 'iphone')
  const computer = await connected(browser, 'computer')
  await iphone.page.goto('/cuenta')
  await allSaved(iphone.page)
  await iphone.page.goto('/')
  await iphone.offline()
  await computer.offline()

  await glass(iphone.page).click()
  await bottle(computer.page).click()
  await expect(card(iphone.page)).toContainText('250 ml hoy')
  await expect(card(computer.page)).toContainText('500 ml hoy')

  await iphone.online()
  await computer.online()
  await uploaded(iphone.page)
  await uploaded(computer.page)
  await iphone.page.reload()

  await expect(card(iphone.page)).toContainText('750 ml hoy')
  await expect(card(computer.page)).toContainText('750 ml hoy')
  expect((await dump(iphone.page)).waterLogs).toEqual((await dump(computer.page)).waterLogs)
})

test('screenshots at 390 and 320 px with reminders, buy notice and water, no horizontal scrollbar', async ({ browser }, info) => {
  const iphone = await connected(browser, 'iphone')
  const { page } = iphone
  await setGoal(page, '2000')
  await glass(page).click()

  await page.goto('/avisos')
  await page.getByRole('link', { name: 'Agregar aviso' }).click()
  await page.getByLabel('Qué te recuerdo').fill('Creatina')
  await page.getByRole('switch', { name: 'Llevar la cuenta' }).click()
  await page.getByLabel('Cuánto tomo cada vez').fill('5')
  await page.getByLabel('Cuánto tengo ahora').fill('15')
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByRole('region', { name: 'Mis avisos' })).toContainText('Creatina')
  await page.goto('/')
  await expect(page.getByText(/Te queda Creatina para .* Comprá más\./)).toBeVisible()
  await expect(card(page)).toBeVisible()

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    for (const path of ['/', '/agua', '/agua/ajustes']) {
      await page.goto(path)
      await expect(page.getByRole('main')).toBeVisible()
      if (path === '/') {
        // the purchase notice is last: on reaching the end it has to be entirely above the bar
        const buy = page.getByText(/Te queda Creatina para .* Comprá más\./)
        await expect(buy).toBeVisible()
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
        const nav = (await page.getByRole('navigation').boundingBox())!
        const box = (await buy.boundingBox())!
        expect(box.y + box.height, `purchase notice at ${width}`).toBeLessThanOrEqual(nav.y)
        await page.screenshot({ path: info.outputPath(`today-bottom-${width}.png`) })
        await page.evaluate(() => window.scrollTo(0, 0))
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${path} at ${width}`).toBeLessThanOrEqual(width)
      await page.screenshot({ path: info.outputPath(`water${path.replaceAll('/', '-')}-${width}.png`), fullPage: true })
    }
  }
})
