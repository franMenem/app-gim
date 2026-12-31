import { expect, test, type Browser, type Page, type Request } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import {
  activeDb, allSaved, closeDevices, confirmLeave, count, Device, dump, enterAs, entered, finishSession, GUEST,
  importRoutine, kill, leave, NO_ROUTINES, PASSWORD, ROUTINE_CSV, rows, routineB, sections, seedGuest, signedOut, signIn,
  slowSync, startApi, startDay, TABLES, tickNext, uploaded, type Dump,
} from './support'
import { DOUBLE_TAP_MS } from '../src/lib/touch'

/*
 * Las cuentas de punta a punta: `duenia`, `ana` y `beto` son las de prueba (cómo se arma, en `support.ts`). Van en serie
 * porque comparten puertos, propios para poder correr a la par de `cloud.spec.ts`; cada una arranca con una base vacía.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

const API_PORT = 8791
const API = `http://127.0.0.1:${API_PORT}`

let api: ChildProcess | undefined

const open = (browser: Browser, kind: 'iphone' | 'computer', target = API) =>
  Device.open(browser, kind, kind === 'iphone' ? 4183 : 4184, target)

test.beforeEach(async () => {
  api = await startApi(API_PORT)
})

test.afterEach(async () => {
  await closeDevices()
  await kill(api)
})

/**
 * En qué orden, en cualquier pestaña, el navegador da por cortada una sincronización (esa respuesta ya no le llega) y
 * pide la salida.
 */
function cutsAndLogouts(page: Page): string[] {
  const seen: string[] = []
  const path = (r: Request) => new URL(r.url()).pathname
  page.context().on('requestfailed', (r) => { if (path(r) === '/api/sync') seen.push('corte') })
  page.context().on('request', (r) => { if (path(r) === '/api/logout') seen.push('salida') })
  return seen
}

/** Recarga la página, que al arrancar sincroniza, y deja esa respuesta en camino. */
async function hangSync(slow: Awaited<ReturnType<typeof slowSync>>, page: Page) {
  slow.held.length = 0
  slow.hold = true
  await page.reload()
  await expect.poll(() => slow.held.length).toBe(1)
  slow.hold = false
  expect(slow.held[0].cookie).toMatch(/^gym=[^;]+;/) // la respuesta retenida repondría la cookie
  return slow.held[0]
}

const sessionCookie = async (page: Page) => (await page.context().cookies()).find((c) => c.name === 'gym')
const pendingLogout = (page: Page) => page.evaluate(() => localStorage.getItem('salidaPendiente'))
const routineNames = async (page: Page, db?: string) => (await rows(page, 'routines', db)).map((r) => r.name).sort()
const idsOf = (tables: Dump) => TABLES.flatMap((t) => tables[t].map((r) => String(r.id)))
const EMPTY: Dump = {
  routines: [], routineDays: [], routineItems: [], sessions: [], setLogs: [], exerciseMaxes: [], reminders: [], reminderLogs: [],
  foodEntries: [], customFoods: [], calorieGoals: [], exerciseAliases: [], reminderPlans: [], stockEvents: [], waterLogs: [], waterGoals: [],
  injuries: [], bodyWeights: [], bodyweightExercises: [],
  dietDays: [], dietNotes: [], foodMarks: [],
  runs: [],
  labReports: [],
}

/** Un aviso ya marcado como tomado, para que las dos tablas de avisos tengan filas. */
async function addTakenReminder(page: Page): Promise<void> {
  await page.goto('/avisos/nuevo')
  await page.getByRole('button', { name: 'Creatina' }).click()
  await page.getByRole('button', { name: 'Guardar' }).click()
  await page.getByRole('link', { name: 'Volver a Hoy' }).click()
  await page.getByRole('button', { name: 'Tomado', exact: true }).click()
  await expect.poll(() => count(page, 'reminderLogs')).toBe(1)
}

/** El link que muestra Personas, sin el origen: cada dispositivo lo abre en el suyo. */
async function shownLink(page: Page, title: string): Promise<string> {
  const box = page.getByRole('group', { name: title })
  await expect(box).toBeVisible()
  const url = new URL(await box.getByRole('textbox', { name: 'Link' }).inputValue())
  return url.pathname + url.hash
}

test('invitar, crear la cuenta, entrar, sumar lo cargado y verlo igual en otro navegador', async ({ browser }) => {
  const computer = await open(browser, 'computer')
  await enterAs(computer.page, 'duenia')
  await computer.page.getByRole('button', { name: 'Personas' }).click()
  await computer.page.getByRole('button', { name: 'Link de contraseña para ana' }).click()
  const resetPath = await shownLink(computer.page, 'Link de contraseña para ana')
  await computer.page.getByRole('button', { name: 'Invitar a alguien' }).click()
  const invitePath = await shownLink(computer.page, 'Invitación')

  // la persona invitada ya venía usando la app sin cuenta
  const iphone = await open(browser, 'iphone')
  const page = iphone.page
  await seedGuest(page, async () => {
    await importRoutine(page, ROUTINE_CSV)
    await startDay(page, 'lunes')
    await tickNext(page)
    await tickNext(page)
    await finishSession(page)
  })
  // recién ahora: la siembra usa una cuenta, que sí intenta sincronizar
  const syncs: string[] = []
  page.context().on('request', (r) => { if (new URL(r.url()).pathname === '/api/sync') syncs.push(r.method()) })
  await page.evaluate(() => {
    window.dispatchEvent(new Event('online'))
    document.dispatchEvent(new Event('visibilitychange'))
  })

  // el token se va de la dirección; otro link con la página abierta (sin recargar) toma el nuevo
  await page.goto(resetPath)
  await expect(page.getByRole('heading', { name: 'Elegí una contraseña nueva' })).toBeVisible()
  await expect(page).toHaveURL(`${iphone.origin}/cuenta/link`)
  await page.evaluate(() => Object.assign(window, { samePage: true }))
  await page.goto(invitePath)
  await expect(page.getByRole('heading', { name: 'Creá tu cuenta' })).toBeVisible()
  await expect(page).toHaveURL(`${iphone.origin}/cuenta/link`)
  expect(await page.evaluate(() => 'samePage' in window)).toBe(true)

  await page.getByLabel('Usuario').fill('carla')
  await page.getByLabel('Contraseña').fill(PASSWORD)
  await page.getByRole('button', { name: 'Crear cuenta' }).click()
  await expect(page.getByRole('heading', { name: 'Tu cuenta está lista' })).toBeVisible()
  expect(await sessionCookie(page)).toBeUndefined() // crear la cuenta no entra

  await page.getByRole('link', { name: 'Entrar acá' }).click()
  await page.getByLabel('Usuario').fill('carla')
  await page.getByLabel('Contraseña').fill(PASSWORD)
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await expect(page.getByText('En este teléfono hay 1 rutina y 1 sesión sin cuenta.')).toBeVisible()
  await expect(page.getByText('¿Son tuyas?')).toBeVisible()
  const before = await dump(page, GUEST)
  expect(before.setLogs).toHaveLength(2)
  expect(syncs, 'sin cuenta no se sincroniza').toEqual([])

  await page.getByRole('button', { name: 'Sí, sumarlas a mi cuenta' }).click()
  await entered(page, 'carla')
  expect(syncs.length).toBeGreaterThan(0) // lo que miraba los pedidos sí ve los de la cuenta
  expect(await dump(page)).toEqual(before)
  expect(await dump(page, GUEST)).toEqual(EMPTY)

  await leave(computer.page)
  await enterAs(computer.page, 'carla')
  expect(await dump(computer.page)).toEqual(before)
})

test('dos personas en el mismo navegador: cada una ve solo lo suyo, también sin señal y con cambios sin subir', async ({ browser }) => {
  const iphone = await open(browser, 'iphone')
  const page = iphone.page

  /** Sin señal: entrena, sale con cambios sin subir, y la otra persona no ve nada ni puede entrar. */
  async function trainAndLeaveOffline(day: 'lunes' | 'viernes', other: string): Promise<void> {
    await iphone.offline()
    await startDay(page, day)
    await tickNext(page)
    await tickNext(page)
    await finishSession(page)
    await page.goto('/cuenta')
    const pending = await count(page, 'outbox')
    expect(pending).toBeGreaterThan(1)
    await page.getByRole('button', { name: 'Salir', exact: true }).click()
    await expect(page.getByText(`Hay ${pending} cambios sin subir.`)).toBeVisible()
    await confirmLeave(page)
    // afuera no se ve ninguna rutina y en el espacio sin cuenta no quedó nada
    await expect(page.getByText(/Rutina (demo|b)/)).toHaveCount(0)
    expect(await dump(page, GUEST)).toEqual(EMPTY)
    await signIn(page, other)
    await expect(page.getByRole('alert')).toHaveText('Sin conexión. Entrá cuando tengas señal.')
    await signedOut(page)
    await iphone.online()
  }

  await enterAs(page, 'ana')
  await importRoutine(page, ROUTINE_CSV)
  await uploaded(page)
  await trainAndLeaveOffline('lunes', 'beto')

  await enterAs(page, 'beto') // entra sin preguntas: en el espacio sin cuenta no hay nada
  await page.goto('/rutinas')
  await expect(page.getByText(NO_ROUTINES)).toBeVisible()
  await importRoutine(page, routineB)
  await uploaded(page)
  expect(await routineNames(page)).toEqual(['Rutina b'])
  expect(await count(page, 'sessions')).toBe(0)
  await trainAndLeaveOffline('viernes', 'ana')

  await enterAs(page, 'ana') // sube lo que había quedado
  expect(await routineNames(page)).toEqual(['Rutina demo'])
  expect(await count(page, 'setLogs')).toBe(2)
  const ofAna = await dump(page)
  await leave(page)
  await enterAs(page, 'beto')
  expect(await routineNames(page)).toEqual(['Rutina b'])
  expect(await count(page, 'setLogs')).toBe(2)
  const ofBeto = await dump(page)
  expect(idsOf(ofBeto).filter((id) => idsOf(ofAna).includes(id))).toEqual([])
  expect(await dump(page, GUEST)).toEqual(EMPTY)

  // y en el servidor quedó cada cosa en su cuenta
  const computer = await open(browser, 'computer')
  await enterAs(computer.page, 'ana')
  expect(await dump(computer.page)).toEqual(ofAna)
  await leave(computer.page)
  await enterAs(computer.page, 'beto')
  expect(await dump(computer.page)).toEqual(ofBeto)
})

test('un traspaso cortado retiene sus filas: otra cuenta suma lo suyo sin tocarlas', async ({ browser }) => {
  const { page } = await open(browser, 'iphone')
  await seedGuest(page, async () => {
    await importRoutine(page, ROUTINE_CSV)
    await startDay(page, 'lunes')
    await tickNext(page)
    await finishSession(page)
    await page.goto('/historial/back%20squat')
    await page.getByRole('button', { name: 'Cargar RM' }).click()
    await page.getByLabel('RM (kg)').fill('100')
    await page.waitForTimeout(DOUBLE_TAP_MS) // recién abierta la hoja ignora "Guardar RM"
    await page.getByRole('button', { name: 'Guardar RM' }).click()
    await expect.poll(() => count(page, 'exerciseMaxes')).toBe(1)
    await addTakenReminder(page)
  })
  const ofAna = await dump(page, GUEST)

  // el traspaso de ana se corta justo antes de activar su cuenta: ya copió, y el espacio sin cuenta anotó sus filas
  await page.getByLabel('Usuario').fill('ana')
  await page.getByLabel('Contraseña').fill(PASSWORD)
  await page.evaluate(() => {
    const real = Storage.prototype.setItem
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === 'cuentaActiva') throw new DOMException('sin lugar', 'QuotaExceededError')
      real.call(this, key, value)
    }
  })
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await page.getByRole('button', { name: 'Sí, sumarlas a mi cuenta' }).click()
  await expect(page.getByRole('alert')).toHaveText('No se pudo entrar. Probá de nuevo.')

  // la rutina reservada cambia después del corte, como cuando se importaba otra sin cuenta
  await page.evaluate(
    (name) =>
      new Promise<void>((done, reject) => {
        const open = indexedDB.open(name)
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const tx = db.transaction('routines', 'readwrite')
          const store = tx.objectStore('routines')
          const all = store.getAll()
          all.onsuccess = () => {
            for (const row of all.result) store.put({ ...row, isActive: false, updatedAt: new Date().toISOString() })
          }
          tx.oncomplete = () => { db.close(); done() }
          tx.onerror = () => { db.close(); reject(tx.error) }
        }
      }),
    GUEST,
  )
  await seedGuest(page, () => importRoutine(page, routineB)) // empieza recargando: `localStorage` vuelve a andar
  await signIn(page, 'beto')
  await expect(page.getByText('En este teléfono hay 1 rutina sin cuenta.')).toBeVisible()
  const guest = await dump(page, GUEST)
  await page.getByRole('button', { name: 'Sí, sumarlas a mi cuenta' }).click()
  await entered(page, 'beto')
  expect(await routineNames(page)).toEqual(['Rutina b'])
  expect(await count(page, 'sessions')).toBe(0)
  const ofBeto = await dump(page)
  const left = await dump(page, GUEST)
  // sin cuenta no hay Comida: sus tablas están vacías
  for (const table of ['routines', 'routineDays', 'routineItems', 'sessions', 'setLogs'] as const) {
    // cuáles son de ana sale de lo que había antes de todo traspaso, no de lo que hizo el de beto
    const anas = new Set(ofAna[table].map((r) => r.id))
    expect(anas.size, table).toBeGreaterThan(0)
    expect(ofBeto[table].filter((r) => anas.has(r.id)), `${table}: beto se llevó filas de ana`).toEqual([])
    expect(left[table].map((r) => r.id), table).toEqual(ofAna[table].map((r) => r.id))
    expect(left[table], table).toEqual(guest[table].filter((r) => anas.has(r.id)))
  }
  const betoDb = await activeDb(page)

  await leave(page)
  await enterAs(page, 'ana') // sin preguntar: ya había dicho que sí
  expect(await routineNames(page)).toEqual(['Rutina demo'])
  const moved = await dump(page)
  for (const table of TABLES.filter((t) => t !== 'routines')) expect(moved[table], table).toEqual(ofAna[table])
  expect(await dump(page, GUEST)).toEqual(EMPTY)
  expect(await dump(page, betoDb)).toEqual(ofBeto)
})

test('salir con una sincronización en camino no repone la cookie', async ({ browser }) => {
  const slow = await slowSync(API_PORT)
  const { page } = await open(browser, 'iphone', slow.url)
  await enterAs(page, 'ana')

  // la medida sirve: si la página sigue esperando, la respuesta retenida pone la cookie de nuevo
  const waited = await hangSync(slow, page)
  await page.context().clearCookies()
  await waited.send()
  await expect.poll(() => sessionCookie(page)).toBeDefined()
  await allSaved(page)

  const inFlight = await hangSync(slow, page)
  const seen = cutsAndLogouts(page)
  await page.getByRole('button', { name: 'Salir', exact: true }).click()
  await confirmLeave(page)
  await expect.poll(() => pendingLogout(page)).toBeNull() // el servidor ya contestó la salida
  // primero la recarga corta el pedido y recién después sale la salida
  await expect.poll(() => seen).toEqual(['corte', 'salida'])
  await inFlight.send()
  await page.reload()
  await signedOut(page)
  expect(await sessionCookie(page)).toBeUndefined()
})

test('con dos pestañas abiertas, salir en una vacía la otra', async ({ browser }) => {
  const slow = await slowSync(API_PORT)
  const { page } = await open(browser, 'iphone', slow.url)
  await enterAs(page, 'ana')
  await importRoutine(page, ROUTINE_CSV)
  await uploaded(page)
  // hasta Cuenta sin recargar: la primera no vuelve a sincronizar
  await page.getByRole('link', { name: 'Ver mis rutinas' }).click()
  await page.getByRole('link', { name: 'Tu cuenta' }).click()
  const second = await page.context().newPage()
  // la segunda sincroniza al abrir: sin esperar esa respuesta, `hangSync` puede retenerla justo antes de recargar
  // y después no queda ningún pedido en camino
  const opened = second.waitForEvent('requestfinished', (r) => new URL(r.url()).pathname === '/api/sync')
  await second.goto('/rutinas')
  await opened
  await expect(second.getByText('Rutina demo')).toBeVisible()
  // la primera no está sincronizando, así la que queda en camino es la de la segunda
  await expect(page.getByRole('button', { name: 'Sincronizar ahora' })).toBeEnabled()

  const inFlight = await hangSync(slow, second)
  const seen = cutsAndLogouts(page)
  await leave(page)
  await signedOut(second) // se recargó sola
  await expect(second.getByText('Rutina demo')).toHaveCount(0)
  await expect.poll(() => pendingLogout(page)).toBeNull()
  await expect.poll(() => seen).toEqual(['corte', 'salida'])
  await inFlight.send()
  await second.reload()
  await signedOut(second)
  expect(await sessionCookie(page)).toBeUndefined()
})

test('cambiar la contraseña deja afuera al otro dispositivo, que sigue entrenando y vuelve a entrar sin perder nada', async ({ browser }) => {
  const NEXT = 'otra-clave-de-prueba'
  const iphone = await open(browser, 'iphone')
  const computer = await open(browser, 'computer')
  await enterAs(iphone.page, 'ana')
  await importRoutine(iphone.page, ROUTINE_CSV)
  await uploaded(iphone.page)
  await enterAs(computer.page, 'ana')

  await computer.page.getByRole('button', { name: 'Cambiar contraseña' }).click()
  await computer.page.getByLabel('Contraseña actual').fill(PASSWORD)
  await computer.page.getByLabel('Contraseña nueva').fill(NEXT)
  await computer.page.getByRole('button', { name: 'Guardar contraseña' }).click()
  await expect(computer.page.getByText('Listo: cambiaste la contraseña.')).toBeVisible()

  const page = iphone.page
  const expired = page.getByText('Poné tu contraseña para seguir sincronizando.')
  await page.goto('/rutinas')
  await expect(expired).toBeVisible()
  await startDay(page, 'lunes')
  await tickNext(page)
  await tickNext(page)
  await finishSession(page)
  await sections(page).getByRole('link', { name: 'Mis rutinas' }).click()
  await expect(expired).toBeVisible()
  await page.getByRole('link', { name: 'Ver Cuenta' }).click()
  await expect(page.getByText(/cambios sin subir/)).toBeVisible()

  const password = page.getByLabel('Contraseña', { exact: true })
  const enter = page.getByRole('button', { name: 'Entrar', exact: true })
  await password.fill(PASSWORD)
  await enter.click()
  await expect(page.getByRole('alert')).toHaveText('Usuario o contraseña incorrectos.')
  await password.fill(NEXT)
  await enter.click()
  await expect(expired).toBeHidden()
  await allSaved(page)

  await computer.page.reload() // el que la cambió sigue adentro: le llega el entrenamiento
  await expect.poll(() => count(computer.page, 'setLogs'), { timeout: 20_000 }).toBe(2)
  const synced = await dump(computer.page)
  expect(synced).toEqual(await dump(page))
  expect(synced.sessions).toHaveLength(1)
})
