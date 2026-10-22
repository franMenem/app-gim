import { expect, test, type Page } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { resolve } from 'node:path'

// La rutina de demostración: 5 días, el primero es el lunes.
const ROUTINE_CSV = resolve('data/rutina-demo.csv')

/*
 * Este recorrido necesita cortar la conexión de verdad. `context.setOffline` en WebKit también bloquea lo que
 * responde el service worker, así que la app se sirve con su propio `vite preview` (el build de producción) y
 * "perder la conexión" es apagar ese servidor: lo que abra después sale solo del service worker.
 */
const PORT = 4180
const ORIGIN = `http://localhost:${PORT}`
let server: ChildProcess | undefined

async function isUp(): Promise<boolean> {
  return fetch(ORIGIN).then(() => true, () => false)
}

async function startServer(): Promise<void> {
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' })
  await expect.poll(isUp, { timeout: 20_000 }).toBe(true)
}

async function stopServer(): Promise<void> {
  server?.kill()
  server = undefined
  await expect.poll(isUp, { timeout: 10_000 }).toBe(false)
}

test.afterEach(() => { server?.kill() })

/** Cantidad de series registradas, leída directo de la base del navegador (Dexie → IndexedDB). */
async function loggedSets(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolveCount, reject) => {
        const open = indexedDB.open('app-gimnasio')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const request = open.result.transaction('setLogs').objectStore('setLogs').count()
          request.onsuccess = () => resolveCount(request.result)
          request.onerror = () => reject(request.error)
        }
      }),
  )
}

/** Tilda la serie que sigue y, si arrancó el descanso, lo saltea. */
async function tickNext(page: Page, expectedTotal: number): Promise<void> {
  await page.getByRole('button', { name: /la que sigue/ }).click()
  await expect.poll(() => loggedSets(page)).toBe(expectedTotal)
  // el descanso arranca justo después de guardar la serie; si el ejercicio no tiene descanso, no llega a abrirse
  const rest = await page.waitForURL(/\/descanso$/, { timeout: 2000 }).then(() => true, () => false)
  if (rest) await page.getByRole('button', { name: 'Saltar' }).click()
  await expect(page).toHaveURL(/\/dia\//)
}

test('una sesión completa sobrevive a perder la conexión', async ({ page }) => {
  await startServer()
  await page.goto(`${ORIGIN}/rutinas`)
  const fileInput = page.getByLabel('Archivo CSV de la rutina')
  await expect(fileInput).toBeEnabled()
  await fileInput.setInputFiles(ROUTINE_CSV)
  await expect(page.getByText('Vista previa')).toBeVisible()
  await page.getByRole('button', { name: 'Guardar rutina' }).click()
  await expect(page.getByText('Rutina guardada. Ahora es tu rutina activa.')).toBeVisible()

  // el service worker tiene que estar activo (con todo guardado) antes de cortar la conexión
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))

  await page.goto(`${ORIGIN}/`)
  await page.getByRole('button', { name: 'Empezar lunes' }).click()
  await expect(page.getByRole('heading', { name: /Lunes/ })).toBeVisible()
  for (const total of [1, 2, 3]) await tickNext(page, total)

  await stopServer()
  await page.reload()
  await expect(page.getByRole('heading', { name: /Lunes/ })).toBeVisible()
  expect(await loggedSets(page)).toBe(3)
  await expect(page.getByRole('button', { name: /Serie \d+ hecha/ }).first()).toBeVisible()

  await tickNext(page, 4)
  await page.getByRole('link', { name: 'Terminar sesión' }).click()
  await page.getByRole('button', { name: 'Terminar sin responder' }).click()

  // la sesión terminada también queda guardada sin conexión
  await expect(page.getByText('Te toca')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Martes' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Empezar martes' })).toBeVisible()

  // cualquier ruta abre sin conexión, no solo la que estaba abierta
  await page.goto(`${ORIGIN}/rutinas`)
  await expect(page.getByRole('heading', { name: 'Mis rutinas' })).toBeVisible()
})
