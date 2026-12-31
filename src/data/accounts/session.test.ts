import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { installFakeLocks } from '../../test/fakeLocks'
import { GymDb } from '../db'
import { createReminderRepo } from '../dexie/reminders'
import { createRoutineRepo } from '../dexie/routines'
import { createSessionRepo } from '../dexie/sessions'
import { syncNow } from '../sync/engine'
import { CURSOR_KEY, SYNCED_TABLES } from '../sync/track'
import { sampleDraft } from '../testFixtures'
import { connectIfNeeded, finishPending, keepRetryingLogout, retryLogout } from './boot'
import { activeAccount, dbNameFor, GUEST_DB, pendingLogout, setActiveAccount, setPendingLogout, type Account } from './device'
import { createFakeCloud, type FakeCloud, type FakeDevice } from './fakeCloud'
import { answer, cancelQuestion, changePassword, enter, leave, reenter, type Context, type Entered } from './session'
import { questionOpen } from './turn'

const PASSWORD = 'una clave larga'
const QUESTION_ELSEWHERE = 'Hay una pregunta sin contestar en otra pestaña. Contestala primero.'
const OPEN_ENTER = 'Terminá o descartá el entrenamiento antes de entrar.'

let cloud: FakeCloud
let device: FakeDevice
let ana: Account
let beto: Account
let uninstall: () => void
const opened = new Set<GymDb>()

function open(name: string): GymDb {
  const db = new GymDb(name)
  opened.add(db)
  return db
}

/** Opening the app: the database and the requests come from the active account. */
function page(from: FakeDevice = device) {
  const account = activeAccount()
  const reload = vi.fn()
  return { ...from.page(account?.id), db: open(dbNameFor(account)), account, reload, openDb: open } satisfies Context
}

/** The app closes: the browser releases the page's turns. */
function closeApp() {
  uninstall()
  uninstall = installFakeLocks()
}

const settle = () => new Promise(resolve => setTimeout(resolve, 20))

beforeEach(() => {
  localStorage.clear()
  uninstall = installFakeLocks()
  cloud = createFakeCloud()
  device = cloud.device()
  ana = cloud.add('ana', PASSWORD)
  beto = cloud.add('beto', PASSWORD)
})
afterEach(async () => {
  await settle()
  Reflect.deleteProperty(document, 'visibilityState')
  for (const db of opened) db.close()
  for (const db of opened) await db.delete()
  opened.clear()
  uninstall()
})

/** A routine with a finished session and one set. */
async function workout(db: GymDb, name: string) {
  const routines = createRoutineRepo(db)
  const sessions = createSessionRepo(db)
  const routine = await routines.importDraft(sampleDraft(), name)
  const tree = (await routines.getTree(routine.id))!
  const session = await sessions.start(routine.id, tree.days[0].id)
  const item = tree.days[0].items[0]
  await sessions.logSet({ sessionId: session.id, itemId: item.id, exerciseName: item.name, setNumber: 1, reps: 5, doneAt: new Date().toISOString() })
  await sessions.finish(session.id, {})
  return { routine, tree, session }
}

async function startSession(db: GymDb) {
  const routines = createRoutineRepo(db)
  const routine = (await routines.list())[0] ?? (await routines.importDraft(sampleDraft(), 'Abierta'))
  const tree = (await routines.getTree(routine.id))!
  return createSessionRepo(db).start(routine.id, tree.days[0].id)
}

const names = async (name: string) => (await open(name).routines.toArray()).map(r => r.name).sort()
const onServer = (account: Account) => cloud.server(account.id).live('routines').map(r => (r as unknown as { name: string }).name).sort()
const rowsOf = async (db: GymDb) => (await Promise.all(SYNCED_TABLES.map(t => db.table(t).count()))).reduce((a, b) => a + b, 0)

const enterAs = (username: string, c: Context = page()) => enter(c, username, PASSWORD)
/** Signs in from the empty guest space and returns the page already on the account. */
async function enteredAs(username: string) {
  expect(await enterAs(username)).toEqual({ kind: 'entered' })
  await settle()
  return page()
}
const textOf = (result: Entered | { kind: 'left' }) => (result.kind === 'failed' ? result.text : result.kind)

test('signing in with no previous data activates, connects and reloads', async () => {
  const c = page()
  expect(await enter(c, 'Ana', PASSWORD)).toEqual({ kind: 'entered' })
  expect(c.reload).toHaveBeenCalledTimes(1)
  expect(activeAccount()).toEqual(ana)
  expect(pendingLogout()).toBeUndefined()
  expect(device.cookie?.id).toBe(ana.id)
  await settle()
  expect(await questionOpen()).toBe(false)
  const inside = page()
  expect(await inside.db.meta.get('cloudConnectedAt')).toBeDefined()
  expect(await syncNow(inside.db, inside.api)).toBe('ok')
})

test('signing in with a wrong password records nothing and shows what the server says', async () => {
  const c = page()
  expect(await enter(c, 'ana', 'otra cosa')).toEqual({ kind: 'failed', text: 'Usuario o contraseña incorrectos.' })
  expect([activeAccount(), pendingLogout(), device.cookie]).toEqual([undefined, undefined, undefined])
  device.online = false
  expect(await enterAs('ana')).toEqual({ kind: 'failed', text: 'Sin conexión. Entrá cuando tengas señal.' })
  expect(c.reload).not.toHaveBeenCalled()
})

test('with a session open one can neither sign in nor out, and no request is sent', async () => {
  const c = page()
  await startSession(c.db)
  expect(textOf(await enterAs('ana', c))).toBe(OPEN_ENTER)
  expect(device.requests).toEqual([])
  setActiveAccount(ana)
  const inside = page()
  await startSession(inside.db)
  expect(textOf(await leave(inside))).toBe('Terminá o descartá el entrenamiento antes de salir.')
  expect(activeAccount()).toEqual(ana)
  expect(pendingLogout()).toBeUndefined()
})

test.each([true, false])('with data it asks; yes moves it, no leaves it; either way it signs in (%s)', async join => {
  const c = page()
  await workout(c.db, 'Mía')
  const asked = await enterAs('ana', c)
  expect(asked).toEqual({ kind: 'ask', account: ana, counts: { routines: 1, sessions: 1, sets: 1 } })
  expect(activeAccount()).toBeUndefined()
  expect(pendingLogout()).toBe(ana.id)
  expect(await questionOpen()).toBe(true)
  expect(await answer(c, ana, join)).toEqual({ kind: 'entered' })
  await settle()
  expect(await questionOpen()).toBe(false)
  expect(activeAccount()).toEqual(ana)
  expect(pendingLogout()).toBeUndefined()
  expect(c.reload).toHaveBeenCalledTimes(1)
  expect(await names(dbNameFor(ana))).toEqual(join ? ['Mía'] : [])
  expect(await names(GUEST_DB)).toEqual(join ? [] : ['Mía'])
  const inside = page()
  expect(await syncNow(inside.db, inside.api)).toBe('ok')
  expect(onServer(ana)).toEqual(join ? ['Mía'] : [])
})

test('closing the app at the question changes nothing and leaves the sign-out pending', async () => {
  const c = page()
  await workout(c.db, 'Mía')
  const before = await rowsOf(c.db)
  expect((await enterAs('ana', c)).kind).toBe('ask')
  closeApp()
  expect(activeAccount()).toBeUndefined()
  expect(pendingLogout()).toBe(ana.id)
  expect(await rowsOf(open(GUEST_DB))).toBe(before)
  expect(await rowsOf(open(dbNameFor(ana)))).toBe(0)
  await retryLogout(page().accounts)
  expect(pendingLogout()).toBeUndefined()
  expect(device.cookie).toBeUndefined()
})

test('leaving without answering releases the question and sends the sign-out', async () => {
  const c = page()
  await workout(c.db, 'Mía')
  await enterAs('ana', c)
  await cancelQuestion(c)
  await settle()
  expect(await questionOpen()).toBe(false)
  expect(pendingLogout()).toBeUndefined()
  expect(device.cookie).toBeUndefined()
  expect(textOf(await answer(c, ana, true))).toBe('Volvé a entrar con tu contraseña.')
  expect(activeAccount()).toBeUndefined()
  expect(await names(GUEST_DB)).toEqual(['Mía'])
  // with no question, cancelling does nothing
  setPendingLogout('otra')
  await cancelQuestion(c)
  expect(pendingLogout()).toBe('otra')
})

test('with the question open, `online` and becoming visible do not end the session; answering "yes" signs in and syncs', async () => {
  const c = page()
  await workout(c.db, 'Mía')
  const stop = keepRetryingLogout(c.accounts)
  await enterAs('ana', c)
  window.dispatchEvent(new Event('online'))
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
  document.dispatchEvent(new Event('visibilitychange'))
  await settle()
  expect(device.requests.map(r => r.path)).toEqual(['/api/login'])
  expect(device.cookie?.id).toBe(ana.id)
  expect(await answer(c, ana, true)).toEqual({ kind: 'entered' })
  stop()
  const inside = page()
  expect(await syncNow(inside.db, inside.api)).toBe('ok')
  expect(onServer(ana)).toEqual(['Mía'])
})

test("with the question open in another tab, signing in fails right away, asks the server nothing and the first one's answer works", async () => {
  const first = page()
  await workout(first.db, 'Mía')
  await enterAs('ana', first)
  const second = page()
  expect(await enterAs('beto', second)).toEqual({ kind: 'failed', text: QUESTION_ELSEWHERE })
  expect(textOf(await leave({ ...second, account: undefined }))).toBe(QUESTION_ELSEWHERE)
  expect(textOf(await reenter(second, PASSWORD))).toBe(QUESTION_ELSEWHERE)
  expect(device.requests.map(r => r.path)).toEqual(['/api/login'])
  expect(pendingLogout()).toBe(ana.id)
  expect(await answer(first, ana, true)).toEqual({ kind: 'entered' })
  expect(activeAccount()).toEqual(ana)
})

test('starting with an active account empties a transfer cut after activating', async () => {
  const c = page()
  await workout(c.db, 'Mía')
  await enterAs('ana', c)
  // the app closes as soon as it saves the active account: the source is left unemptied
  let calls = 0
  const crash: Context = { ...c, openDb: name => {
    // the first two are the destination (copy and activate); the third, the source
    if (++calls <= 2) return open(name)
    throw new Error('closed')
  } }
  await answer(crash, ana, true)
  closeApp()
  expect(activeAccount()).toEqual(ana)
  expect(await names(GUEST_DB)).toEqual(['Mía'])
  await finishPending(page().db, ana)
  expect(await names(GUEST_DB)).toEqual([])
  expect(await names(dbNameFor(ana))).toEqual(['Mía'])
})

test('a transfer to a recreated account, cut before copying, goes through whole when repeated', async () => {
  let c = await enteredAs('ana')
  await workout(c.db, 'Vieja')
  const before = await rowsOf(c.db)
  const next = cloud.recreate(ana.id)
  expect(await reenter(c, PASSWORD)).toEqual({ kind: 'recreated', account: next })
  // cut with the reserve made and nothing copied
  const crash: Context = { ...c, openDb: () => { closeApp(); throw new Error('closed') } }
  await answer(crash, next, true)
  expect(activeAccount()).toEqual(ana)
  c = page()
  await retryLogout(c.accounts)
  expect(await reenter(c, PASSWORD)).toEqual({ kind: 'recreated', account: next })
  expect(await answer(c, next, true)).toEqual({ kind: 'entered' })
  expect(await rowsOf(open(dbNameFor(next)))).toBe(before)
  expect(await rowsOf(open(dbNameFor(ana)))).toBe(0)
})

test('if the login response is lost, retrying signs in anyway', async () => {
  device.faults = ['after']
  expect(textOf(await enterAs('ana'))).toBe('Sin conexión. Entrá cuando tengas señal.')
  expect([activeAccount(), pendingLogout()]).toEqual([undefined, undefined])
  expect(await enterAs('ana')).toEqual({ kind: 'entered' })
  expect(activeAccount()).toEqual(ana)
})

test('an interrupted transfer completes on signing in again, without asking, and is not offered to another account', async () => {
  const c = page()
  await workout(c.db, 'Mía')
  await enterAs('ana', c)
  // closes with everything copied and not activated
  const crash: Context = { ...c, storage: {
    getItem: (key: string) => localStorage.getItem(key),
    setItem: () => { throw new Error('closed') },
  } as unknown as Storage }
  await answer(crash, ana, true)
  closeApp()
  expect(activeAccount()).toBeUndefined()
  expect(await names(GUEST_DB)).toEqual(['Mía'])

  const other = page()
  expect(await enterAs('beto', other)).toEqual({ kind: 'entered' })
  expect(await names(dbNameFor(beto))).toEqual([])
  await settle()
  expect(await leave(page())).toEqual({ kind: 'left' })

  expect(await enterAs('ana')).toEqual({ kind: 'entered' })
  expect(await names(dbNameFor(ana))).toEqual(['Mía'])
  expect(await names(GUEST_DB)).toEqual([])
})

/** Ana had a transfer cut with everything copied and not activated, and then something that is nobody's was entered. */
async function cutThenMore() {
  const c = page()
  const own = await workout(c.db, 'De Ana')
  await enterAs('ana', c)
  const crash: Context = { ...c, storage: {
    getItem: (key: string) => localStorage.getItem(key),
    setItem: () => { throw new Error('closed') },
  } as unknown as Storage }
  await answer(crash, ana, true)
  closeApp()
  const guest = page()
  await retryLogout(guest.accounts)
  const routines = createRoutineRepo(guest.db)
  await routines.importDraft(sampleDraft(), 'Suelta')
  await routines.activate(own.routine.id)
  return { guest, own }
}

type Own = Awaited<ReturnType<typeof workout>>
const CHANGES: Array<[string, (db: GymDb, own: Own) => Promise<unknown>]> = [
  ['editing a set', async (db, own) => {
    const [set] = await createSessionRepo(db).logsForSession(own.session.id)
    await createSessionRepo(db).updateSet({ ...set, weightKg: 77 })
  }],
  ['adding a set to one of their sessions', (db, own) => createSessionRepo(db).logSet({
    sessionId: own.session.id, exerciseName: 'Otro', setNumber: 1, reps: 3, doneAt: new Date().toISOString(),
  })],
  ['tapping "Activar" on another routine', async (db, own) => {
    const other = (await createRoutineRepo(db).list()).find(r => r.id !== own.routine.id)!
    await createRoutineRepo(db).activate(other.id)
  }],
  ['importing another routine', db => createRoutineRepo(db).importDraft(sampleDraft(), 'Nueva')],
]

/** The rows of Ana's routine and session, with what hangs from them. */
async function anaRows(db: GymDb, own: Own) {
  const days = await db.routineDays.where('routineId').equals(own.routine.id).toArray()
  return [
    ...(await db.routines.where('id').equals(own.routine.id).toArray()),
    ...days,
    ...(await db.routineItems.where('dayId').anyOf(days.map(d => d.id)).toArray()),
    ...(await db.sessions.where('id').equals(own.session.id).toArray()),
    ...(await db.setLogs.where('sessionId').equals(own.session.id).toArray()),
  ].sort((a, b) => (a.id < b.id ? -1 : 1))
}

test.each(CHANGES)('answering "no" with one\'s own transfer half done finishes it with the latest change (%s)', async (_name, change) => {
  const { guest, own } = await cutThenMore()
  expect((await enterAs('ana', guest)).kind).toBe('ask')
  await change(guest.db, own)
  const last = await anaRows(guest.db, own)
  expect(await answer(guest, ana, false)).toEqual({ kind: 'entered' })
  await settle()
  // in her account it is the only routine and stays active (automatic fix, +1 ms): it cannot be an earlier copy
  const moved = await anaRows(open(dbNameFor(ana)), own)
  const content = (rows: object[]) => rows.map(row => (row.hasOwnProperty('isActive') ? { ...row, isActive: undefined, updatedAt: undefined } : row))
  expect(content(moved)).toEqual(content(last))
  moved.forEach((row, i) => expect(row.updatedAt >= last[i].updatedAt, row.id).toBe(true))
  expect(await anaRows(open(GUEST_DB), own)).toEqual([])
  expect(await names(GUEST_DB)).toContain('Suelta')

  await leave(page())
  const other = page()
  expect((await enterAs('beto', other)).kind).toBe('ask')
  expect(await answer(other, beto, true)).toEqual({ kind: 'entered' })
  const inside = page()
  expect(await syncNow(inside.db, inside.api)).toBe('ok')
  expect(await anaRows(inside.db, own)).toEqual([])
  const theirs = new Set(last.map(r => r.id))
  for (const table of SYNCED_TABLES) expect(cloud.server(beto.id).live(table).filter(r => theirs.has(r.id))).toEqual([])
  expect(onServer(beto)).toContain('Suelta')
})

/** Another tab never releases the `cuentas` turn: the wait times out. Returns how to go back. */
function takeTurn(): () => void {
  const locks = navigator.locks
  const request = locks.request
  locks.request = ((name: string, ...args: unknown[]) => name === 'cuentas'
    ? new Promise((_, reject) => (args[0] as LockOptions).signal!.addEventListener('abort', () => reject(new DOMException('', 'AbortError'))))
    : (request as (...all: unknown[]) => Promise<unknown>)(name, ...args)) as LockManager['request']
  return () => { locks.request = request }
}

async function waitingOut<T>(run: () => Promise<T>): Promise<T> {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    const result = run()
    await vi.advanceTimersByTimeAsync(45_000)
    return await result
  } finally {
    vi.useRealTimers()
  }
}

test('answering without getting the lock leaves the question open and says so', async () => {
  const c = page()
  await workout(c.db, 'Mía')
  await enterAs('ana', c)
  const release = takeTurn()
  expect(await waitingOut(() => answer(c, ana, true))).toEqual({
    kind: 'failed', text: 'La app está ocupada en otra pestaña. Probá de nuevo.', asking: true,
  })
  release()
  expect(await questionOpen()).toBe(true)
  expect(await answer(c, ana, true)).toEqual({ kind: 'entered' })
})

test('leaving without answering or getting the lock still releases the question; the sign-out goes later', async () => {
  const c = page()
  await workout(c.db, 'Mía')
  await enterAs('ana', c)
  const release = takeTurn()
  await waitingOut(() => cancelQuestion(c))
  release()
  await settle()
  expect(await questionOpen()).toBe(false)
  expect(pendingLogout()).toBe(ana.id)
  await retryLogout(c.accounts)
  expect([pendingLogout(), device.cookie]).toEqual([undefined, undefined])
})

test('if copying fails nothing is activated, the reserve is rolled back and it can be retried', async () => {
  const c = page()
  await workout(c.db, 'Mía')
  await enterAs('ana', c)
  const broken: Context = { ...c, openDb: name => {
    const db = open(name)
    db.snapshots.add = () => { throw new Error('no space') }
    return db
  } }
  expect(await answer(broken, ana, true)).toEqual({ kind: 'failed', text: 'No se pudieron sumar tus datos. No se cambió nada.' })
  await settle()
  expect(activeAccount()).toBeUndefined()
  expect(await questionOpen()).toBe(false)
  expect(await open(GUEST_DB).meta.get(`transfer:${ana.id}`)).toBeUndefined()
  expect(await names(GUEST_DB)).toEqual(['Mía'])
  opened.forEach(db => db.close())
  const again = page()
  expect((await enterAs('ana', again)).kind).toBe('ask')
})

test('signing out offline: account deactivated, pending changes kept, and the sign-out goes later with the right id', async () => {
  const c = await enteredAs('ana')
  await workout(c.db, 'Mía')
  const pending = await c.db.outbox.count()
  device.online = false
  device.requests.length = 0
  expect(await leave(c)).toEqual({ kind: 'left' })
  expect(c.reload).toHaveBeenCalledTimes(1)
  expect(activeAccount()).toBeUndefined()
  expect(device.requests).toEqual([])
  expect(await open(dbNameFor(ana)).outbox.count()).toBe(pending)
  const guest = page()
  await retryLogout(guest.accounts)
  expect(pendingLogout()).toBe(ana.id)
  device.online = true
  await retryLogout(guest.accounts)
  expect(pendingLogout()).toBeUndefined()
  expect(device.requests.slice(-1)[0]).toEqual({ path: '/api/logout', account: ana.id })
  expect(device.cookie).toBeUndefined()
})

test('an old sign-out on the way finishes before signing in', async () => {
  await leave(await enteredAs('ana'))
  let release!: () => void
  device.afterServer = path => (path === '/api/logout' ? new Promise<void>(resolve => { release = resolve }) : undefined)
  const guest = page()
  const logout = retryLogout(guest.accounts)
  await settle()
  const entering = enterAs('beto', guest)
  await settle()
  expect(device.requests.slice(-1)[0].path).toBe('/api/logout')
  release()
  await logout
  expect(await entering).toEqual({ kind: 'entered' })
  expect(device.cookie?.id).toBe(beto.id)
  expect(pendingLogout()).toBeUndefined()
})

test('A signs out with pending changes, B signs in and syncs, A comes back: each server has only its own data', async () => {
  let c = await enteredAs('ana')
  await workout(c.db, 'De Ana')
  await leave(c)
  c = await enteredAs('beto')
  await workout(c.db, 'De Beto')
  expect(await syncNow(c.db, c.api)).toBe('ok')
  await leave(c)
  c = await enteredAs('ana')
  expect(await syncNow(c.db, c.api)).toBe('ok')
  expect(onServer(ana)).toEqual(['De Ana'])
  expect(onServer(beto)).toEqual(['De Beto'])
  expect(await names(dbNameFor(ana))).toEqual(['De Ana'])
})

test('reenter with the same account does not reload and keeps the cursor, also with a session open', async () => {
  const c = await enteredAs('ana')
  await workout(c.db, 'Mía')
  expect(await syncNow(c.db, c.api)).toBe('ok')
  const cursor = (await c.db.meta.get(CURSOR_KEY))!.value
  const connected = (await c.db.meta.get('cloudConnectedAt'))!.value
  cloud.account(ana.id).version++
  cloud.account(ana.id).account = { ...ana, isOwner: true }
  expect(await syncNow(c.db, c.api)).toBe('no_access')
  await startSession(c.db)
  await c.db.outbox.toCollection().modify({ blocked: 'rechazado' })
  setPendingLogout('otra')
  expect(await reenter(c, PASSWORD)).toEqual({ kind: 'same' })
  expect(c.reload).not.toHaveBeenCalled()
  expect(pendingLogout()).toBeUndefined()
  expect(activeAccount()).toEqual({ ...ana, isOwner: true })
  expect((await c.db.meta.get('cloudConnectedAt'))!.value).toBe(connected)
  await vi.waitFor(async () => expect(await c.db.outbox.count()).toBe(0))
  expect(Number((await c.db.meta.get(CURSOR_KEY))!.value)).toBeGreaterThanOrEqual(Number(cursor))
  expect(await c.db.meta.get('syncProblem')).toBeUndefined()
})

test('after reenter, `online` and becoming visible send no sign-out', async () => {
  const c = await enteredAs('ana')
  const stop = keepRetryingLogout(c.accounts)
  cloud.account(ana.id).version++
  await reenter(c, PASSWORD)
  await settle()
  window.dispatchEvent(new Event('online'))
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
  document.dispatchEvent(new Event('visibilitychange'))
  await settle()
  expect(device.requests.filter(r => r.path === '/api/logout')).toEqual([])
  expect(device.cookie?.id).toBe(ana.id)
  stop()
})

test('if a session was opened in the meantime, answering "¿Son tuyas?" warns and activates nothing', async () => {
  const c = page()
  await workout(c.db, 'Mía')
  await enterAs('ana', c)
  const session = await startSession(c.db)
  for (const join of [true, false]) expect(await answer(c, ana, join)).toEqual({ kind: 'failed', text: OPEN_ENTER, asking: true })
  expect(activeAccount()).toBeUndefined()
  expect(await questionOpen()).toBe(true)
  expect(await rowsOf(open(dbNameFor(ana)))).toBe(0)
  expect(await c.db.meta.get(`transfer:${ana.id}`)).toBeUndefined()
  await createSessionRepo(c.db).discard(session.id)
  expect(await answer(c, ana, true)).toEqual({ kind: 'entered' })
})

test('reenter with a recreated account: yes moves the history to the new one', async () => {
  const c = await enteredAs('ana')
  await workout(c.db, 'Vieja')
  const before = await rowsOf(c.db)
  const next = cloud.recreate(ana.id)
  expect(await reenter(c, PASSWORD)).toEqual({ kind: 'recreated', account: next })
  expect(pendingLogout()).toBe(next.id)
  expect(activeAccount()).toEqual(ana)
  expect(await answer(c, next, true)).toEqual({ kind: 'entered' })
  expect(c.reload).toHaveBeenCalled()
  expect(activeAccount()).toEqual(next)
  expect(pendingLogout()).toBeUndefined()
  expect(await rowsOf(open(dbNameFor(next)))).toBe(before)
  expect(await rowsOf(open(dbNameFor(ana)))).toBe(0)
  const inside = page()
  expect(await syncNow(inside.db, inside.api)).toBe('ok')
  expect(onServer(next)).toEqual(['Vieja'])
})

test('reenter with a recreated account: no changes nothing and signs out of the new one', async () => {
  const c = await enteredAs('ana')
  await workout(c.db, 'Vieja')
  const before = await rowsOf(c.db)
  const next = cloud.recreate(ana.id)
  await reenter(c, PASSWORD)
  device.requests.length = 0
  expect(await answer(c, next, false)).toEqual({ kind: 'unchanged' })
  await settle()
  expect(device.requests).toEqual([{ path: '/api/logout', account: next.id }])
  expect([device.cookie, pendingLogout()]).toEqual([undefined, undefined])
  expect(activeAccount()).toEqual(ana)
  expect(await questionOpen()).toBe(false)
  expect(await rowsOf(c.db)).toBe(before)
  expect(c.reload).not.toHaveBeenCalled()
})

test('reenter with a recreated account and a session open: "yes" warns and touches nothing', async () => {
  const c = await enteredAs('ana')
  await workout(c.db, 'Vieja')
  const next = cloud.recreate(ana.id)
  await reenter(c, PASSWORD)
  await startSession(c.db)
  const before = await rowsOf(c.db)
  expect(await answer(c, next, true)).toEqual({ kind: 'failed', text: OPEN_ENTER, asking: true })
  expect(await questionOpen()).toBe(true)
  expect(activeAccount()).toEqual(ana)
  expect(await rowsOf(c.db)).toBe(before)
  expect(await rowsOf(open(dbNameFor(next)))).toBe(0)
})

test('a tab left on another account changes nothing: it reloads', async () => {
  const stale = await enteredAs('ana')
  await leave(stale)
  await enteredAs('beto')
  stale.reload.mockClear()
  device.requests.length = 0
  for (const result of [await reenter(stale, PASSWORD), await leave(stale)]) expect(result.kind).toBe('failed')
  expect(stale.reload).toHaveBeenCalledTimes(2)
  expect(device.requests).toEqual([])
  expect(activeAccount()).toEqual(beto)
})

test.each(['with', 'without'])('changing the password waits for the sync in progress (%s Web Locks)', async locks => {
  if (locks === 'without') uninstall()
  const c = await enteredAs('ana')
  let release!: () => void
  device.afterServer = path => (path === '/api/sync' ? new Promise<void>(resolve => { release = resolve }) : undefined)
  const syncing = syncNow(c.db, c.api)
  await vi.waitFor(() => expect(release).toBeDefined())
  device.requests.length = 0
  const changing = changePassword(c, PASSWORD, 'otra clave larga')
  await settle()
  expect(device.requests).toEqual([])
  device.afterServer = undefined
  release()
  expect(await syncing).toBe('ok')
  expect(await changing).toEqual({ kind: 'changed' })
  expect(await syncNow(c.db, c.api)).toBe('ok')
})

test("changing the password: the server's error is shown, and with no response it says to try the new one", async () => {
  const c = await enteredAs('ana')
  expect(await changePassword(c, 'no es', 'otra clave larga')).toEqual({ kind: 'failed', text: 'La contraseña actual no es correcta.' })
  device.faults = ['after']
  expect(await changePassword(c, PASSWORD, 'otra clave larga')).toEqual({
    kind: 'failed', text: 'No se pudo confirmar el cambio. Si te pide la contraseña, probá primero con la nueva.',
  })
})

test("signing out with another tab's response on the way: the sign-out waits for it and the cookie does not come back", async () => {
  await enteredAs('ana')
  const other = page()
  let deliver!: () => void
  const onTheWay = new Promise<void>(resolve => { deliver = resolve })
  let served = false
  device.afterServer = path => {
    if (path !== '/api/sync') return
    served = true
    return onTheWay // the server already handled it; the response, with its cookie, has not arrived yet
  }
  const syncing = syncNow(other.db, other.api)
  await vi.waitFor(() => expect(served).toBe(true))

  expect(await leave(page())).toEqual({ kind: 'left' })
  const reloaded = page()
  const retrying = retryLogout(reloaded.accounts)
  await settle()
  deliver()
  await Promise.all([syncing, retrying])

  expect(device.cookie).toBeUndefined()
  expect(pendingLogout()).toBeUndefined()
})

test('changing the password without access syncs, so Account asks for the password right away', async () => {
  const c = await enteredAs('ana')
  device.cookie = undefined
  expect(await changePassword(c, PASSWORD, 'otra clave larga')).toEqual({
    kind: 'failed', text: 'Poné tu contraseña para seguir sincronizando.',
  })
  await vi.waitFor(async () => expect((await c.db.meta.get('syncProblem'))?.value).toBe('no_access'))
})

test("the browser deleted the database and left the account active: on startup it connects, pulls the server's data and uploads the local", async () => {
  let c = await enteredAs('ana')
  await workout(c.db, 'Del servidor')
  expect(await syncNow(c.db, c.api)).toBe('ok')
  c.db.close()
  await c.db.delete()
  c = page()
  await workout(c.db, 'Local')

  await connectIfNeeded(c.db)
  expect(await syncNow(c.db, c.api)).toBe('ok')

  expect(await names(dbNameFor(ana))).toEqual(['Del servidor', 'Local'])
  expect(onServer(ana)).toEqual(['Del servidor', 'Local'])
})

test('connecting on startup does not touch a database that was already connected', async () => {
  const c = await enteredAs('ana')
  await c.db.meta.put({ key: 'syncProblem', value: 'no_access' })
  const before = await c.db.meta.toArray()
  await connectIfNeeded(c.db)
  expect(await c.db.meta.toArray()).toEqual(before)
})

test('switching accounts on the same phone and back: each one sees only their reminders and what they marked', async () => {
  const day = '2026-12-28'
  const addTaken = async (db: GymDb, name: string) => {
    const repo = createReminderRepo(db)
    const reminder = await repo.create({ name, timeOfDay: '09:00', days: [1] })
    await repo.markTaken(reminder.id, day)
  }
  const mine = async (db: GymDb) => [(await db.reminders.toArray()).map(r => r.name), (await db.reminderLogs.toArray()).map(l => l.name)]
  const switchOut = async (c: ReturnType<typeof page>) => {
    expect(await syncNow(c.db, c.api)).toBe('ok')
    expect(await leave(c)).toEqual({ kind: 'left' })
    await settle()
  }

  let inside = await enteredAs('ana')
  await addTaken(inside.db, 'de ana')
  await switchOut(inside)
  expect(await mine(page().db)).toEqual([[], []])

  inside = await enteredAs('beto')
  expect(await syncNow(inside.db, inside.api)).toBe('ok')
  expect(await mine(inside.db)).toEqual([[], []])
  await addTaken(inside.db, 'de beto')
  await switchOut(inside)

  inside = await enteredAs('ana')
  expect(await syncNow(inside.db, inside.api)).toBe('ok')
  expect(await mine(inside.db)).toEqual([['de ana'], ['de ana']])
  for (const [account, name] of [[ana, 'de ana'], [beto, 'de beto']] as const) {
    expect(cloud.server(account.id).live('reminders').map(r => (r as unknown as { name: string }).name)).toEqual([name])
  }
})

test('answering "yes" moves the reminders and the taken log along with the rest', async () => {
  const c = page()
  await workout(c.db, 'Mía')
  const repo = createReminderRepo(c.db)
  const reminder = await repo.create({ name: 'Creatina', timeOfDay: '09:00', days: [1] })
  await repo.markTaken(reminder.id, '2026-12-28')
  expect((await enterAs('ana', c)).kind).toBe('ask')
  expect(await answer(c, ana, true)).toEqual({ kind: 'entered' })
  await settle()
  const inside = page()
  expect(await inside.db.reminders.count()).toBe(1)
  expect(await inside.db.reminderLogs.count()).toBe(1)
  expect(await c.db.reminders.count()).toBe(0)
  expect(await c.db.reminderLogs.count()).toBe(0)
})

/** A page's fake phone reminders. */
const phoneSpy = (leaving: () => Promise<void> = async () => undefined) => ({ leave: vi.fn(leaving), accessRenewed: vi.fn() })

test('signing out turns reminders off before switching accounts and reloading', async () => {
  const c = await enteredAs('ana')
  const seen: unknown[] = []
  const phone = phoneSpy(async () => void seen.push(activeAccount()?.id, c.reload.mock.calls.length))
  expect(await leave({ ...c, phone })).toEqual({ kind: 'left' })
  expect(seen).toEqual([ana.id, 0])
  expect(c.reload).toHaveBeenCalledTimes(1)
})

test('a failure in reminders does not prevent signing out, and if signing out is not possible they stay on', async () => {
  const c = await enteredAs('ana')
  await startSession(c.db)
  const phone = phoneSpy(() => Promise.reject(new Error('broken')))
  expect((await leave({ ...c, phone })).kind).toBe('failed')
  expect(phone.leave).not.toHaveBeenCalled()
  await c.db.sessions.clear()
  expect(await leave({ ...c, phone })).toEqual({ kind: 'left' })
  expect(activeAccount()).toBeUndefined()
})

test('changing the password and entering it again send the phone again', async () => {
  const c = await enteredAs('ana')
  const phone = phoneSpy()
  expect((await changePassword({ ...c, phone }, 'no es esta', 'otra clave larga')).kind).toBe('failed')
  expect((await reenter({ ...c, phone }, 'no es esta')).kind).toBe('failed')
  expect(phone.accessRenewed).not.toHaveBeenCalled()
  expect(await changePassword({ ...c, phone }, PASSWORD, 'otra clave larga')).toEqual({ kind: 'changed' })
  expect(phone.accessRenewed).toHaveBeenCalledTimes(1)
  expect(await reenter({ ...c, phone }, 'otra clave larga')).toEqual({ kind: 'same' })
  expect(phone.accessRenewed).toHaveBeenCalledTimes(2)
})
