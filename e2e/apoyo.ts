/*
 * Lo común de los recorridos con servidor (`nube.spec.ts` y `cuentas.spec.ts`): la API en Python con un Postgres
 * temporal (`scripts/servidor_prueba.py`) y navegadores con el build de producción. Cada uno tiene su propio
 * `vite preview`, así "quedarse sin señal" es apagar el suyo: la app sale del service worker y `/api` no responde.
 */
import { devices, expect, type Browser, type Page } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { resolve } from 'node:path'

export const ROUTINE_CSV = resolve('data/rutina-demo.csv')
export const rutinaB = {
  name: 'rutina-b.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from('dia,bloque,ejercicio,series,reps\nViernes,Fuerza,Remo con mancuerna,3,10\n'),
}
export const PASSWORD = 'prueba-local-1' // la de scripts/servidor_prueba.py
export const TABLES = ['routines', 'routineDays', 'routineItems', 'sessions', 'setLogs'] as const

export type Dump = Record<(typeof TABLES)[number], Array<Record<string, unknown>>>

export const isUp = (url: string) => fetch(url).then((r) => r.ok, () => false)
const exited = (child: ChildProcess) =>
  child.exitCode !== null || child.signalCode !== null
    ? Promise.resolve()
    : new Promise<void>((done) => child.once('exit', () => done()))

export async function kill(child: ChildProcess | undefined): Promise<void> {
  if (!child) return
  child.kill('SIGTERM')
  await exited(child)
}

/** La API en `port`, con las cuentas de prueba y una base vacía. */
export async function startApi(port: number): Promise<ChildProcess> {
  const health = `http://127.0.0.1:${port}/api/health`
  expect(await isUp(health), `el puerto ${port} ya está ocupado`).toBe(false)
  const api = spawn('uv', ['run', 'python', '-m', 'scripts.servidor_prueba'], {
    stdio: ['pipe', 'ignore', 'inherit'],
    env: { ...process.env, PORT: String(port) },
  })
  try {
    await expect.poll(() => isUp(health), { timeout: 30_000 }).toBe(true)
  } catch (error) {
    await kill(api) // quien llama no lo recibió: no lo puede cerrar
    throw error
  }
  return api
}

const devicesInUse: Device[] = []

export const closeDevices = () => Promise.all(devicesInUse.splice(0).map((d) => d.close()))

export class Device {
  private server: ChildProcess | undefined
  page!: Page

  private readonly port: number
  private readonly api: string

  private constructor(port: number, api: string) {
    this.port = port
    this.api = api
  }

  get origin(): string {
    return `http://localhost:${this.port}`
  }

  /** `api` es a dónde manda `/api` su `vite preview`. */
  static async open(browser: Browser, kind: 'iphone' | 'compu', port: number, api: string): Promise<Device> {
    const device = new Device(port, api)
    devicesInUse.push(device)
    await device.online()
    const context = await browser.newContext({
      ...(kind === 'iphone' ? devices['iPhone 13'] : devices['Desktop Safari']),
      baseURL: device.origin,
      acceptDownloads: true,
    })
    // sin la hoja de compartir del sistema, el respaldo se descarga
    await context.addInitScript(() => Object.defineProperty(navigator, 'canShare', { value: undefined }))
    device.page = await context.newPage()
    return device
  }

  async online(): Promise<void> {
    this.server = spawn(
      process.execPath,
      ['node_modules/vite/bin/vite.js', 'preview', '--port', String(this.port), '--strictPort'],
      { stdio: 'ignore', env: { ...process.env, API_TARGET: this.api } },
    )
    await expect.poll(() => isUp(this.origin), { timeout: 20_000 }).toBe(true)
  }

  /** Sin señal. Antes, el service worker tiene que haber guardado la app. */
  async offline(): Promise<void> {
    await this.page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
    await kill(this.server)
    await expect.poll(() => isUp(this.origin), { timeout: 10_000 }).toBe(false)
  }

  async close(): Promise<void> {
    await this.page?.context().close()
    await kill(this.server)
  }
}

/** El nombre de la base que usa la página: la de la cuenta activa o, sin cuenta, el espacio sin cuenta. */
export const activeDb = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const account = JSON.parse(localStorage.getItem('cuentaActiva') ?? 'null') as { id: string } | null
    return account ? `app-gimnasio:${account.id}` : 'app-gimnasio'
  })

/** Las filas de una tabla, leídas directo de una base del navegador. Sin `db`, la de la cuenta activa. */
export async function rows(page: Page, table: string, db?: string): Promise<Array<Record<string, unknown>>> {
  return page.evaluate(
    ({ dbName, name }) =>
      new Promise<Array<Record<string, unknown>>>((done, reject) => {
        const open = indexedDB.open(dbName)
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const request = db.transaction(name).objectStore(name).getAll()
          request.onsuccess = () => { db.close(); done(request.result) }
          request.onerror = () => { db.close(); reject(request.error) }
        }
      }),
    { dbName: db ?? (await activeDb(page)), name: table },
  )
}

export const count = async (page: Page, table: string, db?: string) => (await rows(page, table, db)).length

/** Las cinco tablas enteras, ordenadas por id para poder compararlas. */
export async function dump(page: Page, db?: string): Promise<Dump> {
  const entries = await Promise.all(
    TABLES.map(async (t) => [t, (await rows(page, t, db)).sort((a, b) => String(a.id).localeCompare(String(b.id)))] as const),
  )
  return Object.fromEntries(entries) as Dump
}

/** No queda nada por subir (tampoco nada rechazado). */
export const uploaded = (page: Page) => expect.poll(() => count(page, 'outbox'), { timeout: 20_000 }).toBe(0)

export async function allSaved(page: Page): Promise<void> {
  await expect(page.getByText('Guardado', { exact: true })).toBeVisible({ timeout: 20_000 })
  await uploaded(page)
}

/** Completa usuario y contraseña en Mis rutinas. No espera a cómo sale. */
export async function signIn(page: Page, username: string, password = PASSWORD): Promise<void> {
  await page.goto('/rutinas')
  await page.getByLabel('Usuario', { exact: true }).fill(username)
  await page.getByLabel('Contraseña', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
}

/** Adentro: la página ya se recargó en la base de la cuenta y no queda nada por subir. */
export async function entered(page: Page, username: string): Promise<void> {
  await expect(page.getByText(username, { exact: true })).toBeVisible({ timeout: 20_000 })
  await allSaved(page)
}

export async function importRoutine(page: Page, file: Parameters<ReturnType<Page['getByLabel']>['setInputFiles']>[0]): Promise<void> {
  await page.goto('/rutinas')
  const input = page.getByLabel('Archivo CSV de la rutina')
  await expect(input).toBeEnabled()
  await input.setInputFiles(file)
  await page.getByRole('button', { name: 'Guardar rutina' }).click()
  await expect(page.getByText('Rutina guardada. Ahora es tu rutina activa.')).toBeVisible()
}

/** Tilda la serie que sigue y, si ese ejercicio tiene descanso, lo saltea. */
export async function tickNext(page: Page): Promise<void> {
  const before = await count(page, 'setLogs')
  await page.getByRole('button', { name: /la que sigue/ }).click()
  await expect.poll(() => count(page, 'setLogs')).toBe(before + 1)
  const logs = await rows(page, 'setLogs')
  const last = logs.sort((a, b) => String(a.doneAt).localeCompare(String(b.doneAt))).at(-1)!
  const item = (await rows(page, 'routineItems')).find((i) => i.id === last.itemId)!
  if (Number(item.restSeconds ?? 0) > 0) {
    await expect(page).toHaveURL(/\/descanso$/)
    await page.getByRole('button', { name: 'Saltar' }).click()
  }
  await expect(page).toHaveURL(/\/dia\//)
}

export async function startDay(page: Page, day: 'lunes' | 'martes' | 'viernes'): Promise<void> {
  await page.goto('/')
  await page.getByRole('button', { name: `Empezar ${day}` }).click()
  await expect(page.getByRole('button', { name: /la que sigue/ })).toBeVisible()
}

export async function finishSession(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Terminar sesión' }).click()
  await page.getByRole('button', { name: 'Terminar sin responder' }).click()
  await expect(page.getByText('Te toca')).toBeVisible()
}
