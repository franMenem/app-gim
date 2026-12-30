/*
 * Lo común de los recorridos con servidor: la API en Python con un Postgres
 * temporal (`scripts/servidor_prueba.py`) y navegadores con el build de producción. Cada uno tiene su propio
 * `vite preview`, así "quedarse sin señal" es apagar el suyo: la app sale del service worker y `/api` no responde.
 */
import { devices, expect, type Browser, type BrowserContextOptions, type Page } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { createServer, request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'

export const ROUTINE_CSV = resolve('data/rutina-demo.csv')
export const rutinaB = {
  name: 'rutina-b.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from('dia,bloque,ejercicio,series,reps\nViernes,Fuerza,Remo con mancuerna,3,10\n'),
}
export const PASSWORD = 'prueba-local-1' // la de scripts/servidor_prueba.py
export const GUEST = 'app-gimnasio'
export const NO_ROUTINES = 'Todavía no tenés rutinas.'
export const TABLES = [
  'routines', 'routineDays', 'routineItems', 'sessions', 'setLogs', 'exerciseMaxes', 'reminders', 'reminderLogs',
  'foodEntries', 'customFoods', 'calorieGoals', 'exerciseAliases', 'reminderPlans', 'stockEvents',
  'waterLogs', 'waterGoals',
  'injuries', 'bodyWeights', 'bodyweightExercises',
  'dietDays', 'dietNotes', 'foodMarks',
  'runs',
  'labReports',
] as const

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
export async function startApi(port: number, env: Record<string, string> = {}): Promise<ChildProcess> {
  const health = `http://127.0.0.1:${port}/api/health`
  expect(await isUp(health), `el puerto ${port} ya está ocupado`).toBe(false)
  const api = spawn('uv', ['run', 'python', '-m', 'scripts.servidor_prueba'], {
    stdio: ['pipe', 'ignore', 'inherit'],
    env: { ...process.env, ...env, PORT: String(port) },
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
const proxiesInUse: Server[] = []

export async function closeDevices(): Promise<void> {
  await Promise.all(devicesInUse.splice(0).map((d) => d.close()))
  for (const proxy of proxiesInUse.splice(0)) {
    proxy.closeAllConnections()
    proxy.close()
  }
}

/**
 * Un paso entre `vite preview` y la API. Con `hold`, el servidor atiende la sincronización pero la respuesta, con su
 * cookie, queda en camino hasta que se llama a `send`. Con `cut`, `/api/sync` no llega (`page.route` no sirve: con un
 * service worker activo puede no interceptar).
 */
export async function slowSync(apiPort: number) {
  type Held = { cookie: string; send(): Promise<void> }
  const state = { url: '', hold: false, held: [] as Held[], cut: false, cuts: 0 }
  const proxy = createServer((incoming, outgoing) => {
    const { url, method, headers } = incoming
    if (state.cut && url === '/api/sync') {
      state.cuts++
      outgoing.destroy()
      return
    }
    const upstream = request({ host: '127.0.0.1', port: apiPort, path: url, method, headers }, (reply) => {
      const chunks: Buffer[] = []
      reply.on('data', (chunk: Buffer) => chunks.push(chunk))
      reply.on('end', () => {
        const send = () => new Promise<void>((done) => {
          if (outgoing.destroyed) return done()
          outgoing.writeHead(reply.statusCode!, reply.headers)
          outgoing.end(Buffer.concat(chunks), () => done())
        })
        if (state.hold && url === '/api/sync') state.held.push({ cookie: String(reply.headers['set-cookie']), send })
        else send()
      })
    })
    upstream.on('error', () => outgoing.destroy())
    incoming.pipe(upstream)
  })
  proxiesInUse.push(proxy)
  await new Promise<void>((done) => proxy.listen(0, '127.0.0.1', done))
  state.url = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`
  return state
}

export class Device {
  private server: ChildProcess | undefined
  page!: Page

  private readonly port: number
  private readonly api: string
  private readonly outDir: string | undefined

  private constructor(port: number, api: string, outDir?: string) {
    this.port = port
    this.api = api
    this.outDir = outDir
  }

  get origin(): string {
    return `http://localhost:${this.port}`
  }

  /** `api` es a dónde manda `/api` su `vite preview`; `outDir`, qué carpeta sirve en lugar de `dist`. */
  static async open(
    browser: Browser, kind: 'iphone' | 'compu', port: number, api: string, outDir?: string, options?: BrowserContextOptions,
  ): Promise<Device> {
    const device = new Device(port, api, outDir)
    devicesInUse.push(device)
    await device.online()
    const context = await browser.newContext({
      ...(kind === 'iphone' ? devices['iPhone 13'] : devices['Desktop Safari']),
      baseURL: device.origin,
      acceptDownloads: true,
      ...options,
    })
    // sin la hoja de compartir del sistema, el respaldo se descarga
    await context.addInitScript(() => Object.defineProperty(navigator, 'canShare', { value: undefined }))
    // en el WebKit de Linux de Playwright 1.65, getSubscription() deja la página congelada
    await context.addInitScript(() => {
      if ('PushManager' in window) PushManager.prototype.getSubscription = () => Promise.resolve(null)
    })
    device.page = await context.newPage()
    // la app queda instalada antes de empezar: el WebKit de Playwright deja el service worker clavado en "installing"
    // si la página se recarga apenas dibuja
    await device.page.goto('/')
    await device.page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
    return device
  }

  async online(): Promise<void> {
    this.server = spawn(
      process.execPath,
      ['node_modules/vite/bin/vite.js', 'preview', '--port', String(this.port), '--strictPort',
        ...(this.outDir ? ['--outDir', this.outDir] : [])],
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

/** Las tablas que se sincronizan (`TABLES`), enteras y ordenadas por id para poder compararlas. */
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

/** Completa usuario y contraseña en Entrar. No espera a cómo sale. */
export async function signIn(page: Page, username: string, password = PASSWORD): Promise<void> {
  await page.goto('/')
  await fillSignIn(page, username, password)
}

/** Lo mismo, en la pantalla de Entrar que ya está abierta. */
export async function fillSignIn(page: Page, username: string, password = PASSWORD): Promise<void> {
  await page.getByLabel('Usuario', { exact: true }).fill(username)
  await page.getByLabel('Contraseña', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
}

export const sections = (page: Page) => page.getByRole('navigation', { name: 'Secciones' })

/** Adentro: la página ya se recargó en la base de la cuenta, está en Hoy y no queda nada por subir. Termina en Cuenta. */
export async function entered(page: Page, username: string): Promise<void> {
  await expect(sections(page)).toBeVisible({ timeout: 20_000 })
  await expect(page).toHaveURL(/:\d+\/$/)
  // sin recargar, para no cortar la primera sincronización
  await sections(page).getByRole('link', { name: 'Mis rutinas' }).click()
  await page.getByRole('link', { name: 'Tu cuenta' }).click()
  await expect(page.getByText(username, { exact: true })).toBeVisible()
  await allSaved(page)
}

export async function enterAs(page: Page, username: string, password = PASSWORD): Promise<void> {
  await signIn(page, username, password)
  await entered(page, username)
}

/** Entrar, ya recargada, sin barra y sobre el espacio sin cuenta. */
export async function signedOut(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeVisible()
  await expect(sections(page)).toHaveCount(0)
  expect(await activeDb(page)).toBe(GUEST)
}

export async function confirmLeave(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Sí, salir' }).click()
  await signedOut(page)
}

export async function leave(page: Page): Promise<void> {
  await page.goto('/cuenta')
  await page.getByRole('button', { name: 'Salir', exact: true }).click()
  await confirmLeave(page)
}

export async function importRoutine(page: Page, file: Parameters<ReturnType<Page['getByLabel']>['setInputFiles']>[0]): Promise<void> {
  await page.goto('/rutinas/agregar')
  const input = page.getByLabel('Archivo CSV de la rutina')
  await expect(input).toBeEnabled()
  await input.setInputFiles(file)
  await page.getByRole('button', { name: 'Guardar rutina' }).click()
  await expect(page.getByText('Rutina guardada. Ya está en uso.')).toBeVisible()
}

const SEED = { id: 'siembra', username: 'siembra', isOwner: false }

/**
 * Deja datos en el espacio sin cuenta, donde ya no se puede usar la app: `steps` corre con una cuenta de mentira (la
 * app anda igual con el acceso vencido) y sus filas se suman a `app-gimnasio`, así son las que arma la app de verdad.
 * Termina en Entrar, recargada: lo escrito por fuera de Dexie no se ve hasta entonces.
 */
export async function seedGuest(page: Page, steps: () => Promise<unknown>): Promise<void> {
  const signInButton = page.getByRole('button', { name: 'Entrar', exact: true })
  await page.goto('/') // carga limpia, por si la prueba dejó `localStorage` pisado
  await expect(signInButton).toBeVisible()
  // la tiene que haber creado la app: abrirla desde acá la dejaría sin tablas
  await expect.poll(() => page.evaluate(async (name) => (await indexedDB.databases()).some((d) => d.name === name), GUEST)).toBe(true)
  await page.evaluate((account) => localStorage.setItem('cuentaActiva', JSON.stringify(account)), SEED)
  await page.reload()
  await steps()
  await page.evaluate(() => localStorage.removeItem('cuentaActiva'))
  await page.goto('/')
  await expect(signInButton).toBeVisible()
  await page.evaluate(
    async ({ from, to, tables }) => {
      const request = <T>(r: IDBRequest<T>) =>
        new Promise<T>((done, reject) => {
          r.onsuccess = () => done(r.result)
          r.onerror = () => reject(r.error)
        })
      const source = await request(indexedDB.open(from))
      const target = await request(indexedDB.open(to))
      for (const table of tables) {
        const found = await request(source.transaction(table).objectStore(table).getAll())
        const tx = target.transaction(table, 'readwrite')
        for (const row of found) tx.objectStore(table).put(row)
        await new Promise<void>((done, reject) => {
          tx.oncomplete = () => done()
          tx.onerror = () => reject(tx.error)
        })
      }
      source.close()
      target.close()
      await request(indexedDB.deleteDatabase(from))
    },
    { from: `${GUEST}:${SEED.id}`, to: GUEST, tables: [...TABLES] },
  )
  await page.reload()
  await expect(signInButton).toBeVisible()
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

/**
 * Opciones para que un teléfono nazca con ese tamaño. No se achica ni se agranda con la app abierta: en Linux, WebKit
 * deja la página con el zoom del ancho anterior (`innerWidth` 475 con la página a 320) y recargar no siempre lo arregla.
 */
export const sized = (width: number, height: number) => ({ viewport: { width, height }, screen: { width, height } })

/** La pantalla no se corre de costado, medido contra el ancho del teléfono y no contra el que informe la página. */
export async function noSideScroll(page: Page, where?: string): Promise<void> {
  const { width } = page.viewportSize()!
  expect(await page.evaluate(() => [window.innerWidth, document.documentElement.scrollWidth]), where).toEqual([width, width])
}

export async function startDay(page: Page, day: 'lunes' | 'martes' | 'viernes'): Promise<void> {
  await page.goto('/')
  await page.getByRole('button', { name: `Empezar ${day}` }).click()
  await expect(page.getByRole('button', { name: /la que sigue/ })).toBeVisible()
}

export async function finishSession(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Terminar sesión' }).click()
  await page.getByRole('button', { name: 'Guardar y terminar' }).click()
  await expect(page.getByText('Te toca')).toBeVisible()
}
