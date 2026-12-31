import { expect, test, type Browser, type Page } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import {
  allSaved, closeDevices, count, Device, dump, entered, finishSession, importRoutine, kill, ROUTINE_CSV, rows, routineB,
  seedGuest, signIn, startApi, startDay, TABLES, tickNext, uploaded, type Dump,
} from './support'

/*
 * La nube de punta a punta, con la cuenta dueña de prueba en dos dispositivos (cómo se arma, en `support.ts`). Las
 * pruebas del mismo archivo comparten puertos, por eso van en serie, y cada una arranca con una base vacía.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(90_000)

const API_PORT = 8790
const USER = 'duenia'

let api: ChildProcess | undefined

const open = (browser: Browser, kind: 'iphone' | 'computer') =>
  Device.open(browser, kind, kind === 'iphone' ? 4181 : 4182, `http://127.0.0.1:${API_PORT}`)

test.beforeEach(async () => {
  api = await startApi(API_PORT)
})

test.afterEach(async () => {
  await closeDevices()
  await kill(api)
})

const activeRoutine = async (page: Page) => (await rows(page, 'routines')).filter((r) => r.isActive).map((r) => r.name)

/** Entra con la cuenta. Con `join`, el dispositivo tiene datos sin cuenta y se suman a ella. */
async function connect(page: Page, { join = false } = {}): Promise<void> {
  await signIn(page, USER)
  if (join) await page.getByRole('button', { name: 'Sí, sumarlas a mi cuenta' }).click()
  await entered(page, USER)
}

test('una sesión sin señal en el iPhone aparece completa en la compu', async ({ browser }) => {
  const iphone = await open(browser, 'iphone')
  const computer = await open(browser, 'computer')
  await seedGuest(iphone.page, () => importRoutine(iphone.page, ROUTINE_CSV))
  await connect(iphone.page, { join: true })
  await connect(computer.page)
  expect(await dump(computer.page)).toEqual(await dump(iphone.page))

  await iphone.offline()
  await startDay(iphone.page, 'lunes')
  for (let i = 0; i < 3; i++) await tickNext(iphone.page)

  // mantener apretada la serie hecha abre el editor
  const card = iphone.page.getByRole('article', { name: 'Clamshell con banda' })
  await card.getByRole('button', { name: /Serie 1 hecha/ }).click({ delay: 700 })
  const editor = iphone.page.getByRole('dialog', { name: 'Serie 1 · Clamshell con banda' })
  await editor.getByLabel('Peso (kg)').fill('12,5')
  await editor.getByRole('button', { name: 'Guardar' }).click()
  await expect(card.getByRole('button', { name: /Serie 1 hecha: 12,5 kg/ })).toBeVisible()

  await tickNext(iphone.page)
  await iphone.page.getByRole('link', { name: 'Terminar sesión' }).click()
  await iphone.page.getByRole('textbox', { name: 'Nota de la sesión' }).fill('Hecha sin señal')
  await iphone.page.getByRole('button', { name: 'Guardar y terminar' }).click()
  await expect(iphone.page.getByRole('heading', { name: 'Martes' })).toBeVisible()

  // abre sin señal, avisa que no subió y la compu todavía no sabe nada
  await iphone.page.goto('/cuenta')
  await expect(iphone.page.getByText('Sin conexión. Se sube solo cuando vuelva.')).toBeVisible()
  await expect(iphone.page.getByText(/cambios? sin subir/)).toBeVisible()
  // se cuenta recién con la respuesta de esta carga aplicada: el "Guardado" de antes ya está en pantalla
  const since = new Date().toISOString()
  const answered = computer.page.waitForResponse((r) => new URL(r.url()).pathname === '/api/sync')
  await computer.page.reload()
  await (await answered).finished()
  await expect.poll(async () => String((await rows(computer.page, 'meta')).find((m) => m.key === 'lastSyncAt')?.value) > since).toBe(true)
  await allSaved(computer.page)
  expect(await count(computer.page, 'sessions')).toBe(0)

  await iphone.online()
  await iphone.page.reload()
  await allSaved(iphone.page)

  await computer.page.goto('/')
  await expect.poll(() => count(computer.page, 'setLogs'), { timeout: 20_000 }).toBe(4)
  await expect(computer.page.getByRole('heading', { name: 'Martes' })).toBeVisible()
  const synced = await dump(computer.page)
  expect(synced).toEqual(await dump(iphone.page))
  expect(synced.sessions).toEqual([expect.objectContaining({ notes: 'Hecha sin señal', finishedAt: expect.any(String) })])
  expect(synced.setLogs).toHaveLength(4)
  expect(synced.setLogs.filter((l) => l.weightKg !== undefined)).toEqual([expect.objectContaining({ weightKg: 12.5 })])

  await computer.page.goto(`/historial/${encodeURIComponent('clamshell con banda')}`)
  await expect(computer.page.getByText('Historial · 1 sesión')).toBeVisible()
  await expect(computer.page.getByRole('list', { name: 'Sesiones' })).toContainText('12,5 kg · 15')
})

test('restaurar en la compu un respaldo hecho en el iPhone deja a los dos iguales', async ({ browser }) => {
  const iphone = await open(browser, 'iphone')
  const computer = await open(browser, 'computer')
  await seedGuest(iphone.page, () => importRoutine(iphone.page, ROUTINE_CSV))
  await connect(iphone.page, { join: true })
  await startDay(iphone.page, 'lunes')
  await tickNext(iphone.page)
  await tickNext(iphone.page)
  await finishSession(iphone.page)

  await iphone.page.goto('/cuenta')
  await allSaved(iphone.page)
  const download = iphone.page.waitForEvent('download')
  await iphone.page.getByRole('button', { name: 'Hacer respaldo' }).click()
  const backup = await readFile(await (await download).path())

  // después del respaldo hay una sesión más y otra rutina: restaurar tiene que sacarlas de los dos
  await startDay(iphone.page, 'martes')
  await tickNext(iphone.page)
  await finishSession(iphone.page)
  await uploaded(iphone.page)
  await connect(computer.page)
  await importRoutine(computer.page, routineB)
  await uploaded(computer.page)
  expect(await count(computer.page, 'setLogs')).toBe(3)

  await computer.page.goto('/cuenta')
  await expect(computer.page.getByLabel('Archivo de respaldo')).toBeEnabled()
  await computer.page.getByLabel('Archivo de respaldo').setInputFiles({ name: 'respaldo.json', mimeType: 'application/json', buffer: backup })
  await computer.page.getByRole('button', { name: 'Reemplazar todos mis datos' }).click()
  await expect(computer.page.getByText('Listo: se restauraron tus datos.')).toBeVisible()
  await allSaved(computer.page)

  await iphone.page.goto('/cuenta')
  await expect.poll(() => count(iphone.page, 'setLogs'), { timeout: 20_000 }).toBe(2)
  await expect.poll(() => activeRoutine(iphone.page)).toEqual(['Rutina demo'])
  const restored = await dump(computer.page)
  expect(await dump(iphone.page)).toEqual(restored)

  // y es el respaldo: lo único que cambia es la fecha de cambio
  const file = JSON.parse(backup.toString('utf8')) as Dump
  const withoutStamp = (list: Array<Record<string, unknown>>) =>
    list.map(({ updatedAt: _, ...row }) => row).sort((a, b) => String(a.id).localeCompare(String(b.id)))
  for (const table of TABLES) expect(withoutStamp(restored[table]), table).toEqual(withoutStamp(file[table]))
})

test('activar otra rutina en la compu no corta la sesión en curso del iPhone', async ({ browser }) => {
  const iphone = await open(browser, 'iphone')
  const computer = await open(browser, 'computer')
  await seedGuest(iphone.page, async () => {
    await importRoutine(iphone.page, routineB)
    await importRoutine(iphone.page, ROUTINE_CSV) // la última importada queda activa
  })
  await connect(iphone.page, { join: true })
  await connect(computer.page)

  // sin señal: la compu no se entera de que hay una sesión, así que deja activar la otra
  await iphone.offline()
  await startDay(iphone.page, 'lunes')
  await tickNext(iphone.page)
  await tickNext(iphone.page)

  await computer.page.goto('/rutinas')
  await computer.page.getByRole('button', { name: 'Usar Rutina b' }).click()
  await expect.poll(() => activeRoutine(computer.page)).toEqual(['Rutina b'])
  await uploaded(computer.page)

  await iphone.online()
  await iphone.page.reload()
  await expect.poll(() => activeRoutine(iphone.page), { timeout: 20_000 }).toEqual(['Rutina b'])
  await uploaded(iphone.page)

  await iphone.page.goto('/')
  await expect(iphone.page.getByRole('heading', { name: 'Rutina b' })).toBeVisible()
  await iphone.page.getByRole('button', { name: 'Seguir lunes' }).click()
  await tickNext(iphone.page)
  await tickNext(iphone.page)
  await finishSession(iphone.page)
  await uploaded(iphone.page)

  await computer.page.goto('/')
  await expect.poll(() => count(computer.page, 'setLogs'), { timeout: 20_000 }).toBe(4)
  await expect.poll(async () => (await rows(computer.page, 'sessions'))[0]?.finishedAt).toBeTruthy()
  const synced = await dump(computer.page)
  expect(synced).toEqual(await dump(iphone.page))
  expect(synced.sessions).toHaveLength(1)
  const routineA = synced.routines.find((r) => r.name === 'Rutina demo')!
  expect(synced.sessions[0].routineId).toBe(routineA.id)
  expect(await activeRoutine(computer.page)).toEqual(['Rutina b'])
})
