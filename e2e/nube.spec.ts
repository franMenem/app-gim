import { devices, expect, test, type Browser, type Page } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

/*
 * La nube de punta a punta: la API en Python con un Postgres temporal (`scripts/servidor_prueba.py`) y dos
 * navegadores con el build de producción. Cada uno tiene su propio `vite preview`, así "quedarse sin señal" es
 * apagar el suyo: la app sale del service worker y `/api` no responde. Las dos pruebas del mismo archivo comparten
 * puertos, por eso van en serie, y cada una arranca con una base vacía.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(90_000)

const ROUTINE_CSV = resolve('data/rutina-demo.csv')
const API = 'http://127.0.0.1:8790'
const CODE = 'PRUEBA-E2E' // el de scripts/servidor_prueba.py
const TABLES = ['routines', 'routineDays', 'routineItems', 'sessions', 'setLogs'] as const

type Dump = Record<(typeof TABLES)[number], Array<Record<string, unknown>>>

const isUp = (url: string) => fetch(url).then((r) => r.ok, () => false)
const exited = (child: ChildProcess) =>
  child.exitCode !== null || child.signalCode !== null
    ? Promise.resolve()
    : new Promise<void>((done) => child.once('exit', () => done()))

async function kill(child: ChildProcess | undefined): Promise<void> {
  if (!child) return
  child.kill('SIGTERM')
  await exited(child)
}

let api: ChildProcess | undefined
const devicesInUse: Device[] = []

class Device {
  private server: ChildProcess | undefined
  page!: Page
  private readonly port: number

  private constructor(port: number) {
    this.port = port
  }

  get origin(): string {
    return `http://localhost:${this.port}`
  }

  static async open(browser: Browser, kind: 'iphone' | 'compu'): Promise<Device> {
    const device = new Device(kind === 'iphone' ? 4181 : 4182)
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
      { stdio: 'ignore', env: { ...process.env, API_TARGET: API } },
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

test.beforeEach(async () => {
  expect(await isUp(`${API}/api/health`), 'el puerto 8790 ya está ocupado').toBe(false)
  api = spawn('uv', ['run', 'python', '-m', 'scripts.servidor_prueba'], { stdio: ['pipe', 'ignore', 'inherit'] })
  await expect.poll(() => isUp(`${API}/api/health`), { timeout: 30_000 }).toBe(true)
})

test.afterEach(async () => {
  await Promise.all(devicesInUse.splice(0).map((d) => d.close()))
  await kill(api)
})

/** Las filas de una tabla, leídas directo de la base del navegador. */
async function rows(page: Page, table: string): Promise<Array<Record<string, unknown>>> {
  return page.evaluate(
    (name) =>
      new Promise<Array<Record<string, unknown>>>((done, reject) => {
        const open = indexedDB.open('app-gimnasio')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const request = db.transaction(name).objectStore(name).getAll()
          request.onsuccess = () => { db.close(); done(request.result) }
          request.onerror = () => { db.close(); reject(request.error) }
        }
      }),
    table,
  )
}

const count = async (page: Page, table: string) => (await rows(page, table)).length

/** Las cinco tablas enteras, ordenadas por id para poder compararlas. */
async function dump(page: Page): Promise<Dump> {
  const entries = await Promise.all(
    TABLES.map(async (t) => [t, (await rows(page, t)).sort((a, b) => String(a.id).localeCompare(String(b.id)))] as const),
  )
  return Object.fromEntries(entries) as Dump
}

const activeRoutine = async (page: Page) => (await rows(page, 'routines')).filter((r) => r.isActive).map((r) => r.name)

/** No queda nada por subir (tampoco nada rechazado). */
const uploaded = (page: Page) => expect.poll(() => count(page, 'outbox'), { timeout: 20_000 }).toBe(0)

async function allSaved(page: Page): Promise<void> {
  await expect(page.getByText(/^Todo guardado/)).toBeVisible({ timeout: 20_000 })
  await uploaded(page)
}

async function importRoutine(page: Page, file: Parameters<ReturnType<Page['getByLabel']>['setInputFiles']>[0]): Promise<void> {
  await page.goto('/rutinas')
  const input = page.getByLabel('Archivo CSV de la rutina')
  await expect(input).toBeEnabled()
  await input.setInputFiles(file)
  await page.getByRole('button', { name: 'Guardar rutina' }).click()
  await expect(page.getByText('Rutina guardada. Ahora es tu rutina activa.')).toBeVisible()
}

async function connect(page: Page): Promise<void> {
  await page.goto('/rutinas')
  await page.getByLabel('Tu código').fill(CODE)
  await page.getByRole('button', { name: 'Conectar', exact: true }).click()
  await allSaved(page)
}

/** Tilda la serie que sigue y, si ese ejercicio tiene descanso, lo saltea. */
async function tickNext(page: Page): Promise<void> {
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

async function startDay(page: Page, day: 'lunes' | 'martes'): Promise<void> {
  await page.goto('/')
  await page.getByRole('button', { name: `Empezar ${day}` }).click()
  await expect(page.getByRole('button', { name: /la que sigue/ })).toBeVisible()
}

async function finishSession(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Terminar sesión' }).click()
  await page.getByRole('button', { name: 'Terminar sin responder' }).click()
  await expect(page.getByText('Te toca')).toBeVisible()
}

test('una sesión sin señal en el iPhone aparece completa en la compu', async ({ browser }) => {
  const iphone = await Device.open(browser, 'iphone')
  const compu = await Device.open(browser, 'compu')
  await importRoutine(iphone.page, ROUTINE_CSV)
  await connect(iphone.page)
  await connect(compu.page)
  expect(await dump(compu.page)).toEqual(await dump(iphone.page))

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
  await iphone.page.goto('/rutinas')
  await expect(iphone.page.getByText('Sin conexión. Se sube solo cuando vuelva.')).toBeVisible()
  await expect(iphone.page.getByText(/cambios? sin subir/)).toBeVisible()
  await compu.page.reload()
  await allSaved(compu.page)
  expect(await count(compu.page, 'sessions')).toBe(0)

  await iphone.online()
  await iphone.page.reload()
  await allSaved(iphone.page)

  await compu.page.goto('/')
  await expect.poll(() => count(compu.page, 'setLogs'), { timeout: 20_000 }).toBe(4)
  await expect(compu.page.getByRole('heading', { name: 'Martes' })).toBeVisible()
  const synced = await dump(compu.page)
  expect(synced).toEqual(await dump(iphone.page))
  expect(synced.sessions).toEqual([expect.objectContaining({ notes: 'Hecha sin señal', finishedAt: expect.any(String) })])
  expect(synced.setLogs).toHaveLength(4)
  expect(synced.setLogs.filter((l) => l.weightKg !== undefined)).toEqual([expect.objectContaining({ weightKg: 12.5 })])

  await compu.page.goto(`/historial/${encodeURIComponent('clamshell con banda')}`)
  await expect(compu.page.getByText('Historial · 1 sesión')).toBeVisible()
  await expect(compu.page.getByRole('list', { name: 'Sesiones' })).toContainText('12,5 kg · 15')
})

test('restaurar en la compu un respaldo hecho en el iPhone deja a los dos iguales', async ({ browser }) => {
  const iphone = await Device.open(browser, 'iphone')
  const compu = await Device.open(browser, 'compu')
  await importRoutine(iphone.page, ROUTINE_CSV)
  await connect(iphone.page)
  await startDay(iphone.page, 'lunes')
  await tickNext(iphone.page)
  await tickNext(iphone.page)
  await finishSession(iphone.page)

  await iphone.page.goto('/rutinas')
  await allSaved(iphone.page)
  const download = iphone.page.waitForEvent('download')
  await iphone.page.getByRole('button', { name: 'Hacer respaldo' }).click()
  const backup = await readFile(await (await download).path())

  // después del respaldo hay una sesión más y otra rutina: restaurar tiene que sacarlas de los dos
  await startDay(iphone.page, 'martes')
  await tickNext(iphone.page)
  await finishSession(iphone.page)
  await uploaded(iphone.page)
  await connect(compu.page)
  await importRoutine(compu.page, rutinaB)
  await uploaded(compu.page)
  expect(await count(compu.page, 'setLogs')).toBe(3)

  await compu.page.getByLabel('Archivo de respaldo').setInputFiles({ name: 'respaldo.json', mimeType: 'application/json', buffer: backup })
  await compu.page.getByRole('button', { name: 'Reemplazar todos mis datos' }).click()
  await expect(compu.page.getByText('Listo: se restauraron tus datos.')).toBeVisible()
  await allSaved(compu.page)

  await iphone.page.goto('/rutinas')
  await expect.poll(() => count(iphone.page, 'setLogs'), { timeout: 20_000 }).toBe(2)
  await expect.poll(() => activeRoutine(iphone.page)).toEqual(['Rutina demo'])
  const restored = await dump(compu.page)
  expect(await dump(iphone.page)).toEqual(restored)

  // y es el respaldo: lo único que cambia es la fecha de cambio
  const file = JSON.parse(backup.toString('utf8')) as Dump
  const withoutStamp = (list: Array<Record<string, unknown>>) =>
    list.map(({ updatedAt: _, ...row }) => row).sort((a, b) => String(a.id).localeCompare(String(b.id)))
  for (const table of TABLES) expect(withoutStamp(restored[table]), table).toEqual(withoutStamp(file[table]))
})

const rutinaB = {
  name: 'rutina-b.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from('dia,bloque,ejercicio,series,reps\nViernes,Fuerza,Remo con mancuerna,3,10\n'),
}

test('activar otra rutina en la compu no corta la sesión en curso del iPhone', async ({ browser }) => {
  const iphone = await Device.open(browser, 'iphone')
  const compu = await Device.open(browser, 'compu')
  await importRoutine(iphone.page, rutinaB)
  await importRoutine(iphone.page, ROUTINE_CSV) // la última importada queda activa
  await connect(iphone.page)
  await connect(compu.page)

  // sin señal: la compu no se entera de que hay una sesión, así que deja activar la otra
  await iphone.offline()
  await startDay(iphone.page, 'lunes')
  await tickNext(iphone.page)
  await tickNext(iphone.page)

  await compu.page.getByRole('button', { name: 'Activar' }).click()
  await expect.poll(() => activeRoutine(compu.page)).toEqual(['Rutina b'])
  await uploaded(compu.page)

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

  await compu.page.goto('/')
  await expect.poll(() => count(compu.page, 'setLogs'), { timeout: 20_000 }).toBe(4)
  await expect.poll(async () => (await rows(compu.page, 'sessions'))[0]?.finishedAt).toBeTruthy()
  const synced = await dump(compu.page)
  expect(synced).toEqual(await dump(iphone.page))
  expect(synced.sessions).toHaveLength(1)
  const routineA = synced.routines.find((r) => r.name === 'Rutina demo')!
  expect(synced.sessions[0].routineId).toBe(routineA.id)
  expect(await activeRoutine(compu.page)).toEqual(['Rutina b'])
})
