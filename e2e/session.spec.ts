import { expect, test } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import {
  closeDevices, count, Device, enterAs, finishSession, importRoutine, kill, ROUTINE_CSV, startApi, startDay, tickNext,
  uploaded,
} from './support'

/*
 * Este recorrido necesita cortar la conexión de verdad. `context.setOffline` en WebKit también bloquea lo que
 * responde el service worker, así que "perder la conexión" es apagar su `vite preview` (ver `support.ts`): lo que abra
 * después sale solo del service worker.
 */
test.setTimeout(120_000)

const PORT = 4185
const API_PORT = 8792

let api: ChildProcess | undefined

test.beforeEach(async () => {
  api = await startApi(API_PORT)
})

test.afterEach(async () => {
  await closeDevices()
  await kill(api)
})

test('una sesión completa sobrevive a perder la conexión', async ({ browser }) => {
  const iphone = await Device.open(browser, 'iphone', PORT, `http://127.0.0.1:${API_PORT}`)
  const page = iphone.page
  await enterAs(page, 'ana')
  await importRoutine(page, ROUTINE_CSV) // la rutina de demostración: 5 días, el primero es el lunes
  await uploaded(page)

  await startDay(page, 'lunes')
  await expect(page.getByRole('heading', { name: /Lunes/ })).toBeVisible()
  for (let i = 0; i < 3; i++) await tickNext(page)

  await iphone.offline()
  await page.reload()
  await expect(page.getByRole('heading', { name: /Lunes/ })).toBeVisible()
  expect(await count(page, 'setLogs')).toBe(3)
  await expect(page.getByRole('button', { name: /Serie \d+ hecha/ }).first()).toBeVisible()

  await tickNext(page)
  expect(await count(page, 'setLogs')).toBe(4)

  // la sesión terminada también queda guardada sin conexión
  await finishSession(page)
  await expect(page.getByRole('heading', { name: 'Martes' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Empezar martes' })).toBeVisible()

  // cualquier ruta abre sin conexión, no solo la que estaba abierta
  await page.goto('/rutinas')
  await expect(page.getByRole('heading', { name: 'Mis rutinas' })).toBeVisible()
})
