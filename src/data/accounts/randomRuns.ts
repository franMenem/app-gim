/**
 * The main safety net for accounts: random runs with a fixed seed. Two devices, two accounts and the guest
 * space; data is entered, edited and deleted, one signs in, answers, signs out, syncs with cuts, and the app closes at
 * any step of a transfer. Each row records who wrote it (in the name too). At each step no
 * server has another person's rows, except those the guest space handed over with a "yes", and no question
 * counts a row that is already in an account. At the end each undeleted row is in a single place: its account or the
 * guest space. If it fails, it prints the seed and the sequence.
 * The seeds are split across `random1.test.ts` to `random4.test.ts`, which run at the same time.
 * To explore: `FUZZ_RUNS=2000 FUZZ_SEED=1000 npx vitest run src/data/accounts/random`.
 */
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest'
import { dietWritten } from '../../domain/food/diet'
import type { DietDay, DietNote } from '../../domain/types'
import { installFakeLocks } from '../../test/fakeLocks'
import { GymDb } from '../db'
import { createDietRepo } from '../dexie/diet'
import { createFoodRepo } from '../dexie/food'
import { createMaxRepo } from '../dexie/maxes'
import { createReminderRepo } from '../dexie/reminders'
import { createRoutineRepo } from '../dexie/routines'
import { createSessionRepo } from '../dexie/sessions'
import { createWaterRepo } from '../dexie/water'
import { sampleDraft } from '../testFixtures'
import { syncNow } from '../sync/engine'
import type { Fault } from '../sync/fakeServer'
import { SYNCED_TABLES, TRANSFER_PREFIX, type SyncedTable } from '../sync/track'
import { cleanGuest, finishPending, retryLogout } from './boot'
import { ACTIVE_ACCOUNT_KEY, activeAccount, dbNameFor, GUEST_DB, type Account } from './device'
import { createFakeCloud, type FakeCloud, type FakeDevice } from './fakeCloud'
import { answer, cancelQuestion, enter, leave, type Context, type Entered } from './session'
import type { Offer, Reserve } from './transfer'

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}
const RUNS = Number(env.FUZZ_RUNS ?? 200)
const FIRST_SEED = Number(env.FUZZ_SEED ?? 1)
const PASSWORD = 'una clave larga'
const NOBODY = 'nadie'
/**
 * Runs that also start from a script (a cut transfer, the other account in between and a "no" with one's own data
 * changed), so that those two paths do not depend on the random sequence. Afterwards they go on at random.
 */
const DIRECTED = 10
/** Across how many files the seeds are split. */
const SHARDS = 4

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Row = { id: string; updatedAt: string } & Record<string, unknown>
type Rows = Map<string, Row> // by `table:id`

/** Which row each one hangs from. */
const PARENT: Partial<Record<SyncedTable, [SyncedTable, string]>> = {
  routineDays: ['routines', 'routineId'], routineItems: ['routineDays', 'dayId'], setLogs: ['sessions', 'sessionId'],
  reminderLogs: ['reminders', 'reminderId'],
}
/** The row or one of those it hangs from is in `keys`. */
function within(keys: Set<string>, rows: Rows, key: string): boolean {
  if (keys.has(key)) return true
  const [table] = key.split(':') as [SyncedTable]
  const up = PARENT[table]
  const row = rows.get(key)
  return up !== undefined && row !== undefined && within(keys, rows, `${up[0]}:${row[up[1]] as string}`)
}

/** What is edited in each table: with that it is checked that the last change was not lost. */
const EDITED: Partial<Record<SyncedTable, string>> = {
  routines: 'name', routineItems: 'name', setLogs: 'weightKg', reminders: 'name', foodEntries: 'grams', customFoods: 'name',
  calorieGoals: 'kcal', waterLogs: 'ml', waterGoals: 'ml', dietDays: 'name', dietNotes: 'text', foodMarks: 'name',
}

/** A device: its `localStorage`, its turns, its databases and the open page. */
type Phone = {
  label: string
  storage: Storage
  locks: LockManager
  dbs: Map<string, GymDb>
  net: FakeDevice
  page: Context
  asked?: Account
  /** The rows that already belonged to that account when the question appeared, as they were. */
  askedOwn: string
  reloaded: boolean
  /** Closes right when saving the active account: with everything copied and not activated. */
  cutActivation?: boolean
  /** The app closed: the old page no longer writes or requests anything. */
  dead: boolean
  /** How many writes are left until it closes, or until just one fails. */
  crashIn?: number
  failIn?: number
}

/** Before each write (a database or `localStorage`): here the app closes, or just that one fails. */
function step(phone: Phone): void {
  if (!phone.dead && phone.crashIn !== undefined && --phone.crashIn === 0) phone.dead = true
  if (phone.dead) throw new Error('la app se cerró')
  if (phone.failIn !== undefined && --phone.failIn === 0) throw new Error('no se pudo escribir')
}

function createPhone(label: string): Phone {
  const stored = new Map<string, string>()
  const phone = { label, dbs: new Map(), reloaded: false, dead: false } as unknown as Phone
  phone.storage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (phone.cutActivation && key === ACTIVE_ACCOUNT_KEY) phone.dead = true
      step(phone)
      stored.set(key, value)
    },
    removeItem: (key: string) => { step(phone); stored.delete(key) },
    clear: () => stored.clear(),
  } as Storage
  return phone
}

function openDb(phone: Phone, name: string): GymDb {
  const full = name.startsWith(`${phone.label}|`) ? name : `${phone.label}|${name}`
  let db = phone.dbs.get(full)
  if (!db) {
    db = new GymDb(full)
    db.use({
      stack: 'dbcore',
      name: 'corte',
      create: core => ({
        ...core,
        transaction(stores, mode, options) {
          if (mode === 'readwrite') step(phone)
          return core.transaction(stores, mode, options)
        },
      }),
    })
    phone.dbs.set(full, db)
  }
  // the databases are reused between runs: `close` would leave them closed
  db.close = () => undefined
  return db
}

const phones = [createPhone('azar-1'), createPhone('azar-2')]
let uninstall: (() => void) | undefined

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }))
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  uninstall?.()
})
afterAll(async () => {
  for (const phone of phones) {
    for (const db of phone.dbs.values()) {
      Reflect.deleteProperty(db, 'close')
      db.close()
      await db.delete()
    }
  }
})

/** A new device has its own turns. */
function newLocks(): LockManager {
  uninstall = installFakeLocks()
  return navigator.locks
}
const use = (phone: Phone) => Object.defineProperty(navigator, 'locks', { configurable: true, value: phone.locks })

let seen = { asks: 0, crashes: 0, delivered: 0, changedOwn: 0, others: 0, food: 0, water: 0, diet: 0 }

async function run(seed: number, directed = false): Promise<void> {
  const random = mulberry32(seed)
  const idRandom = mulberry32(seed ^ 0x5eed)
  const hex = (n: number) => Array.from({ length: n }, () => Math.floor(idRandom() * 16).toString(16)).join('')
  vi.spyOn(crypto, 'randomUUID').mockImplementation(() => `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`)
  const int = (n: number) => Math.floor(random() * n)
  const chance = (p: number) => random() < p
  const pick = <T>(list: T[]): T | undefined => (list.length ? list[int(list.length)] : undefined)
  const trace: string[] = []
  const log = (phone: Phone, text: string) => trace.push(`${phone.label.slice(-1)}: ${text}`)

  const cloud: FakeCloud = createFakeCloud()
  const accounts = [cloud.add('ana', PASSWORD), cloud.add('beto', PASSWORD)]
  const authors = new Map<string, string>()
  const alive = new Map<string, { value?: unknown }>()
  /** What the guest space handed over to each account with a "yes". */
  const delivered = new Map<string, Set<string>>(accounts.map(a => [a.id, new Set<string>()]))

  let now = Date.parse('2026-12-26T12:00:00.000Z')
  const pass = () => vi.setSystemTime(new Date((now += 1000)))
  pass()

  async function rowsOf(db: GymDb): Promise<Rows> {
    const rows: Rows = new Map()
    await db.transaction('r', SYNCED_TABLES.map(t => db.table(t)), async () => {
      for (const table of SYNCED_TABLES) for (const row of (await db.table(table).toArray()) as Row[]) rows.set(`${table}:${row.id}`, row)
    })
    return rows
  }
  const guestOf = (phone: Phone) => openDb(phone, GUEST_DB)
  const accountDb = (phone: Phone, account: Account) => openDb(phone, dbNameFor(account))

  /** Each account's reserved rows in the guest space, with what hangs from them. */
  async function reservedIn(phone: Phone): Promise<Map<string, Set<string>>> {
    const guest = guestOf(phone)
    const reserved = new Map<string, Set<string>>()
    const rows = await rowsOf(guest)
    for (const account of accounts) {
      const stored = await guest.meta.get(`${TRANSFER_PREFIX}${account.id}`)
      if (!stored) continue
      const listed = new Set((JSON.parse(stored.value) as Reserve).rows.map(([table, id]) => `${table}:${id}`))
      reserved.set(account.id, new Set([...listed, ...[...rows.keys()].filter(key => within(listed, rows, key))]))
    }
    return reserved
  }

  /** The app opens (or reloads): like `main.tsx`. */
  async function boot(phone: Phone): Promise<void> {
    use(phone)
    Object.assign(phone, { dead: false, crashIn: undefined, failIn: undefined, cutActivation: false, asked: undefined, reloaded: false, locks: newLocks() })
    const account = activeAccount(phone.storage)
    const db = openDb(phone, dbNameFor(account))
    phone.page = {
      ...phone.net.page(account?.id), db, account, storage: phone.storage,
      reload: () => { phone.reloaded = true }, openDb: name => openDb(phone, name),
    }
    if (account) await finishPending(db, account)
    else await cleanGuest(db)
    await retryLogout(phone.page.accounts, phone.storage)
  }

  /** Makes a deliberate write and records which rows it changed. */
  async function write(phone: Phone, action: (db: GymDb) => Promise<unknown>): Promise<void> {
    const db = phone.page.db
    const before = new Map((await db.outbox.toArray()).map(o => [o.key, o.token]))
    await action(db)
    for (const o of await db.outbox.toArray()) {
      if (before.get(o.key) === o.token) continue
      if (o.op === 'delete') {
        alive.delete(o.key)
        continue
      }
      const row = (await db.table(o.table).get(o.id)) as Row
      if (!authors.has(o.key)) authors.set(o.key, phone.page.account?.username ?? NOBODY)
      alive.set(o.key, { value: row[EDITED[o.table] ?? ''] })
    }
  }

  const who = (phone: Phone) => phone.page.account?.username ?? NOBODY

  async function importRoutine(phone: Phone): Promise<void> {
    if ((await phone.page.db.routines.count()) >= 3) return
    log(phone, `importa una rutina (${who(phone)})`)
    await write(phone, db => createRoutineRepo(db).importDraft(sampleDraft(), `${who(phone)}-${int(1000)}`))
  }

  async function fullSession(phone: Phone): Promise<void> {
    const db = phone.page.db
    const tree = await createRoutineRepo(db).getActiveTree()
    if (!tree) return importRoutine(phone)
    const day = pick(tree.days)
    const item = day && pick(day.items)
    if (!day || !item || (await createSessionRepo(db).getOpen())) return
    log(phone, `sesión completa (${who(phone)})`)
    await write(phone, async () => {
      const sessions = createSessionRepo(db)
      const session = await sessions.start(tree.routine.id, day.id)
      for (let setNumber = 1; setNumber <= 1 + int(2); setNumber++) {
        await sessions.logSet({ sessionId: session.id, itemId: item.id, exerciseName: `${who(phone)} ${item.name}`, setNumber, reps: 5, doneAt: new Date().toISOString() })
      }
      await sessions.finish(session.id, { notes: who(phone) })
    })
  }

  /** Something that hangs from a row that was already there: an exercise in a routine or a set in a session. */
  async function hang(phone: Phone): Promise<void> {
    const db = phone.page.db
    // a 1RM does not hang from anything nor is it offered on its own: it travels with the rest
    if (chance(0.3)) {
      log(phone, `carga un RM (${who(phone)})`)
      return write(phone, () => createMaxRepo(db).add({ exerciseName: `${who(phone)} E${int(5)}`, weightKg: 20 + int(80), source: 'manual' }))
    }
    if (chance(0.5)) {
      const day = pick(await db.routineDays.toArray())
      if (!day) return
      log(phone, `agrega un ejercicio al día ${day.id.slice(0, 4)}`)
      return write(phone, () => createRoutineRepo(db).addItem(day.id, { block: 'F', name: `${who(phone)} E${int(1000)}`, sets: 3, reps: '5', alternatives: [] }, int(4)))
    }
    const session = pick(await db.sessions.toArray())
    if (!session) return
    log(phone, `agrega una serie a la sesión ${session.id.slice(0, 4)}`)
    await write(phone, () => createSessionRepo(db).logSet({
      sessionId: session.id, exerciseName: who(phone), setNumber: 1 + int(9), reps: 5, doneAt: new Date().toISOString(),
    }))
  }

  async function useReminders(phone: Phone): Promise<void> {
    const db = phone.page.db
    const repo = createReminderRepo(db)
    const reminder = pick(await db.reminders.toArray())
    const day = pick(['2026-12-26', '2026-12-27'])!
    if (!reminder || ((await db.reminders.count()) < 3 && chance(0.3))) {
      log(phone, `crea un aviso (${who(phone)})`)
      await write(phone, () => repo.create({ name: `${who(phone)} A${int(1000)}`, timeOfDay: '09:00', days: [1] }))
    } else if (chance(0.3)) {
      log(phone, `renombra el aviso ${reminder.id.slice(0, 4)}`)
      await write(phone, () => repo.update(reminder.id, { name: `${who(phone)} A${int(1000)}`, timeOfDay: '10:00', days: [2] }))
    } else {
      log(phone, `toma ${reminder.id.slice(0, 4)} el ${day}`)
      // a taken log keeps the reminder's name: authorship belongs to whoever marks it
      await write(phone, () => repo.markTaken(reminder.id, day))
    }
  }

  async function edit(phone: Phone): Promise<void> {
    const db = phone.page.db
    const set = chance(0.5) ? pick(await db.setLogs.toArray()) : undefined
    if (set) {
      log(phone, `edita la serie ${set.id.slice(0, 4)}#${set.setNumber}`)
      return write(phone, () => createSessionRepo(db).updateSet({ ...set, weightKg: 20 + int(80) }))
    }
    const item = pick(await db.routineItems.toArray())
    if (!item) return
    log(phone, `renombra el ejercicio ${item.id.slice(0, 4)}`)
    await write(phone, () => createRoutineRepo(db).updateItem({ ...item, name: `${who(phone)} E${int(1000)}` }))
  }

  async function remove(phone: Phone): Promise<void> {
    const db = phone.page.db
    const kind = int(6)
    const row = pick<Record<string, string>>(await db.table(['routines', 'routineItems', 'setLogs', 'exerciseMaxes', 'reminders', 'reminderLogs'][kind]).toArray())
    if (!row) return
    log(phone, `borra ${['la rutina', 'el ejercicio', 'la serie', 'el RM', 'el aviso', 'lo tomado'][kind]} ${row.id.slice(0, 4)}`)
    await write(phone, () =>
      kind === 0 ? createRoutineRepo(db).remove(row.id)
        : kind === 1 ? createRoutineRepo(db).removeItem(row.id)
          : kind === 2 ? createSessionRepo(db).removeSet(row.id)
            : kind === 3 ? createMaxRepo(db).remove(row.id)
              : kind === 4 ? createReminderRepo(db).remove(row.id)
                : createReminderRepo(db).undoTaken(row.reminderId, row.day))
  }

  /**
   * Food: it does not hang from anything nor is it offered on its own, it travels with the rest. A goal's `id` is its
   * day: each account uses its own, and as a guest none is repeated, or two people would share the row.
   */
  let guestDays = 0
  async function eat(phone: Phone): Promise<void> {
    if (!chance(0.3)) return
    use(phone)
    pass()
    const db = phone.page.db
    const food = createFoodRepo(db)
    const account = phone.page.account
    const day = account ? `${account.username === 'ana' ? 2026 : 2027}-12-0${1 + int(3)}` : `${2000 + guestDays++}-01-01`
    const data = { foodId: 'arroz', name: `${who(phone)} A`, grams: 1 + int(500), kcalPer100: 130, measure: 'g' as const }
    const entry = pick(await db.foodEntries.toArray())
    const own = pick(await db.customFoods.toArray())
    const kind = int(7)
    log(phone, `comida ${kind} (${who(phone)})`)
    await write(phone, async () => {
      if (kind <= 1) await food.addEntry({ ...data, day, meal: 'lunch' })
      else if (kind === 2 && entry) await food.updateEntry(entry.id, { ...data, name: entry.name })
      else if (kind === 3 && entry) await food.removeEntry(entry.id)
      else if (kind === 4) await food.saveCustomFood({ name: `${who(phone)} ${int(1000)}`, basis: 'hundred', kcal: 100, measure: 'g' }, own?.id)
      else if (kind === 5 && own) await food.removeCustomFood(own.id)
      else if (kind === 6) await food.setGoal(day, 1200 + 50 * int(90))
    })
    seen.food++
  }

  /**
   * Water, like food and with its own sequence. The sizes row has the same `id` everywhere and the
   * owner check looks at `table:id`, so here only one person writes it.
   */
  const waterRandom = mulberry32(seed ^ 0x4147)
  const waterInt = (n: number) => Math.floor(waterRandom() * n)
  let guestWaterDays = 0
  async function drink(phone: Phone): Promise<void> {
    if (waterRandom() >= 0.2) return
    use(phone)
    pass()
    const db = phone.page.db
    const water = createWaterRepo(db)
    const account = phone.page.account
    const day = account ? `${account.username === 'ana' ? 2026 : 2027}-11-0${1 + waterInt(3)}` : `${3000 + guestWaterDays++}-01-01`
    const logs = await db.waterLogs.toArray()
    const glass = logs.length ? logs[waterInt(logs.length)] : undefined
    const kind = waterInt(account?.username === 'ana' ? 5 : 4)
    log(phone, `agua ${kind} (${who(phone)})`)
    await write(phone, async () => {
      if (kind <= 1) await water.add(day, 250)
      else if (kind === 2 && glass) await water.remove(glass.id)
      else if (kind === 3) await water.saveSettings(day, { goal: 1000 + 250 * waterInt(9) })
      else if (kind === 4) await water.saveSettings(day, { sizes: { glassMl: 100 + waterInt(400), bottleMl: 500 } })
    })
    seen.water++
  }

  /**
   * Diet, guidelines and entries without a quantity: they travel with the rest and the question counts them. With its
   * own randomness, so as not to shift the sequence of the rest. The guidelines are a single row for everyone: in
   * each run only Ana writes them, or only the guest space and once, or two people would share the row.
   */
  const dietRandom = mulberry32(seed ^ 0xd1e7)
  const dietInt = (n: number) => Math.floor(dietRandom() * n)
  const noteOwner = dietInt(2) === 0 ? NOBODY : 'ana'
  let guestNoted = false
  async function followDiet(phone: Phone): Promise<void> {
    if (dietRandom() >= 0.3) return
    use(phone)
    pass()
    const db = phone.page.db
    const repo = createDietRepo(db)
    const days = await db.dietDays.toArray()
    const own = days[dietInt(days.length || 1)]
    const first = own && Object.values(own.meals).flatMap((options) => options ?? [])[0]?.items[0]
    const name = `${who(phone)} D${dietInt(1000)}`
    const kind = dietInt(7)
    log(phone, `dieta ${kind} (${who(phone)})`)
    await write(phone, async () => {
      if (kind <= 1) await repo.addItems('new', 'lunch', 'new', [{ id: `${name}-r`, name }])
      else if (kind === 2) await (own && days.length < 3 ? repo.setName(own.id, name) : repo.create())
      else if (kind === 3 && first) await repo.removeItem(own.id, first.id)
      else if (kind === 4 && own) await repo.remove(own.id)
      else if (kind === 5) await createFoodRepo(db).addNoted([{ day: '2026-12-01', meal: 'lunch', name, itemId: name }])
      else if (kind === 6 && who(phone) === noteOwner && !(noteOwner === NOBODY && guestNoted)) {
        guestNoted = true
        await repo.setNote(name)
      }
    })
    seen.diet++
  }

  async function sync(phone: Phone, faulty: boolean): Promise<void> {
    if (!phone.page.account) return
    phone.net.faults = faulty ? Array.from({ length: 3 }, () => (chance(0.2) ? (chance(0.5) ? 'before' as const : 'after' as const) : undefined)) : []
    const outcome = await syncNow(phone.page.db, phone.page.api)
    phone.net.faults = []
    log(phone, `sincroniza → ${outcome}`)
    // with cuts it can fail for lack of connection; being left without a session would mean that the one just opened
    // had been closed
    expect(['ok', 'offline'], `sincronizar ${outcome}`).toContain(outcome)
  }

  /** An account step: sometimes with the connection cut or closing the app in the middle. */
  async function accountStep<T>(phone: Phone, faulty: boolean, text: string, action: () => Promise<T>): Promise<T> {
    if (faulty && chance(0.45)) phone[chance(0.7) ? 'crashIn' : 'failIn'] = 1 + int(chance(0.5) ? 4 : 10)
    if (faulty && chance(0.1)) phone.net.faults = [chance(0.5) ? 'before' : 'after'] as Fault[]
    const result = await action()
    phone.net.faults = []
    const closed = phone.dead
    phone.crashIn = phone.failIn = undefined
    if (closed) seen.crashes++
    log(phone, `${text} → ${JSON.stringify(result) ?? 'listo'}${closed ? ' (la app se cerró)' : ''}`)
    return result
  }

  /** The page learns of the reload, or the app was closed and is opened. */
  async function settle(phone: Phone): Promise<void> {
    if (phone.dead || phone.reloaded) await boot(phone)
  }

  async function enterAs(phone: Phone, account: Account, faulty: boolean): Promise<void> {
    // with the other account's transfer half done: here it shows whether anything of theirs is offered or handed over
    const others = [...(await reservedIn(phone)).keys()].some(id => id !== account.id)
    const result: Entered = await accountStep(phone, faulty, `entra ${account.username}`, () => enter(phone.page, account.username, PASSWORD))
    if (result.kind === 'ask' && !phone.dead) {
      seen.asks++
      phone.asked = result.account
      phone.askedOwn = await ownRows(phone, result.account)
      await checkQuestion(phone, result.counts)
    }
    if (others && (result.kind === 'ask' || result.kind === 'entered')) seen.others++
    await settle(phone)
  }

  /** The guest-space rows reserved for `account`, with their date. */
  async function ownRows(phone: Phone, account: Account): Promise<string> {
    const own = (await reservedIn(phone)).get(account.id) ?? new Set<string>()
    const rows = await rowsOf(guestOf(phone))
    return [...own].sort().map(key => `${key}@${rows.get(key)?.updatedAt}`).join()
  }

  async function reply(phone: Phone, join: boolean, faulty: boolean): Promise<void> {
    const account = phone.asked!
    const before = await rowsOf(guestOf(phone))
    // "no" with one's own data changed while being asked: the case that could leave rows free for another person
    if (!join && phone.askedOwn !== '' && (await ownRows(phone, account)) !== phone.askedOwn) seen.changedOwn++
    const others = new Set([...(await reservedIn(phone))].filter(([id]) => id !== account.id).flatMap(([, keys]) => [...keys]))
    const result = await accountStep(phone, faulty, `contesta ${join ? 'sí' : 'no'} a ${account.username}`, () => answer(phone.page, account, join))
    if (join) {
      // what was handed over is what really moved: it was reserved for this account or is already in its database
      const mine = (await reservedIn(phone)).get(account.id) ?? new Set<string>()
      const inside = await rowsOf(accountDb(phone, account))
      for (const key of before.keys()) {
        if (others.has(key) || !(mine.has(key) || inside.has(key))) continue
        delivered.get(account.id)!.add(key)
        seen.delivered++
      }
    }
    if (result.kind !== 'failed') phone.asked = undefined
    else if (!phone.dead) phone.asked = undefined // the question was released
    await settle(phone)
  }

  async function leaveAccount(phone: Phone, faulty: boolean): Promise<void> {
    await accountStep(phone, faulty, 'sale', () => leave(phone.page))
    await settle(phone)
  }

  async function checkQuestion(phone: Phone, counts: NonNullable<Offer['free']>): Promise<void> {
    const taken = new Set([...(await reservedIn(phone)).values()].flatMap(keys => [...keys]))
    const guest = await rowsOf(guestOf(phone))
    const free = [...guest.keys()].filter(key => !taken.has(key))
    const count = (table: SyncedTable) => free.filter(key => key.startsWith(`${table}:`)).length
    const rows = <T>(table: SyncedTable) => free.filter(key => key.startsWith(`${table}:`)).map(key => guest.get(key) as unknown as T)
    const diet = dietWritten(rows<DietDay>('dietDays'), rows<DietNote>('dietNotes')) > 0
    const marks = count('foodMarks')
    expect(counts, 'lo que cuenta la pregunta').toEqual({
      routines: count('routines'), sessions: count('sessions'), sets: count('setLogs'),
      ...(diet && { diet: true }), ...(marks > 0 && { marks }),
    })
    for (const account of accounts) {
      const held = new Set(cloud.server(account.id).rows.keys())
      for (const other of phones) for (const key of (await rowsOf(accountDb(other, account))).keys()) held.add(key)
      expect(free.filter(key => held.has(key)), `la pregunta cuenta filas que ya están en ${account.username}`).toEqual([])
    }
  }

  /** No place has another person's rows. */
  async function checkOwners(): Promise<void> {
    for (const account of accounts) {
      const places: Array<[string, Rows]> = [['el servidor', new Map([...cloud.server(account.id).rows].map(([key, s]) => [key, s.row as Row]))]]
      for (const phone of phones) places.push([phone.label, await rowsOf(accountDb(phone, account))])
      for (const [place, rows] of places) {
        const wrong = [...rows.keys()].filter(key =>
          authors.get(key) !== account.username && !(authors.get(key) === NOBODY && within(delivered.get(account.id)!, rows, key)))
        expect(wrong.map(key => `${key} de ${authors.get(key)}`), `${place}, cuenta de ${account.username}`).toEqual([])
      }
    }
    for (const phone of phones) {
      const guest = [...(await rowsOf(guestOf(phone))).keys()]
      expect(guest.filter(key => authors.get(key) !== NOBODY), `${phone.label}, sin cuenta`).toEqual([])
      // inside an account its transfer is already finished, even if the app closed while activating it
      const active = phone.page.account
      if (active) expect(await guestOf(phone).meta.get(`${TRANSFER_PREFIX}${active.id}`), `${phone.label}: sin terminar`).toBeUndefined()
    }
  }

  async function operate(phone: Phone): Promise<void> {
    use(phone)
    pass()
    if (phone.asked) {
      // with the question on screen: answer it, leave, or add and change things from another tab. The one thing not
      // done is deleting: deleting what was already copied is the accepted limit (it reappears in the account)
      const kind = int(29)
      if (kind >= 26) return useReminders(phone)
      if (kind < 9) return reply(phone, true, true)
      if (kind < 14) return reply(phone, false, true)
      if (kind < 16) {
        await accountStep(phone, false, 'se va sin contestar', () => cancelQuestion(phone.page))
        phone.asked = undefined
      } else if (kind < 17) {
        log(phone, 'cierra la app')
        await boot(phone)
      } else if (kind < 19) await importRoutine(phone)
      else if (kind < 20) await fullSession(phone)
      else if (kind < 23) await edit(phone)
      else await hang(phone)
      return
    }
    const kind = int(26)
    if (kind >= 22) return useReminders(phone)
    if (kind < 3) await importRoutine(phone)
    else if (kind < 6) await fullSession(phone)
    else if (kind < 8) await edit(phone)
    else if (kind === 8) await remove(phone)
    else if (kind < 11) await hang(phone)
    else if (kind < 17) {
      if (phone.page.account) await leaveAccount(phone, true)
      else await enterAs(phone, seed % 2 === 1 ? await nextToEnter(phone) : pick(accounts)!, true)
    } else if (kind < 20) await sync(phone, true)
    else {
      log(phone, 'cierra la app')
      phone.net.online = chance(0.7)
      await boot(phone)
      phone.net.online = true
    }
  }

  /** Almost always whoever left a transfer half done comes back; in the other half of the seeds anyone signs in. */
  async function nextToEnter(phone: Phone): Promise<Account> {
    const reserved = await reservedIn(phone)
    const cut = accounts.filter(a => reserved.has(a.id))
    return pick(cut.length && chance(0.8) ? cut : accounts)!
  }

  /** Leaves the device inside `account`, without cuts. */
  async function goTo(phone: Phone, account: Account): Promise<void> {
    use(phone)
    pass()
    if (phone.asked) await reply(phone, false, false)
    if (phone.page.account && phone.page.account.id !== account.id) await leaveAccount(phone, false)
    if (!phone.page.account) await enterAs(phone, account, false)
    if (phone.asked) await reply(phone, false, false)
    expect(phone.page.account?.id, `entrar en ${account.username}`).toBe(account.id)
  }

  /**
   * Ana's transfer gets cut, Beto signs in and answers anything, and Ana comes back, changes her own data with the
   * question on screen and answers "no".
   */
  async function cutAndCross(phone: Phone): Promise<void> {
    const [ana, beto] = accounts
    use(phone)
    pass()
    await importRoutine(phone)
    await fullSession(phone)
    await enterAs(phone, ana, false)
    phone.cutActivation = true
    await reply(phone, true, false)
    await importRoutine(phone)
    await enterAs(phone, beto, false)
    await reply(phone, chance(0.5), false)
    await checkOwners()
    await leaveAccount(phone, false)
    await importRoutine(phone)
    await enterAs(phone, ana, false)
    for (let i = 0; i < 20 && (await ownRows(phone, ana)) === phone.askedOwn; i++) {
      pass()
      await (chance(0.5) ? edit(phone) : hang(phone))
    }
    await reply(phone, false, false)
    await checkOwners()
  }

  try {
    for (const phone of phones) {
      for (const db of phone.dbs.values()) {
        await db.open()
        await db.transaction('rw', db.tables, () => Promise.all(db.tables.map(table => table.clear())))
      }
      phone.storage.clear()
      phone.net = cloud.device()
      phone.net.beforeServer = () => {
        if (phone.dead) throw new Error('la app se cerró')
      }
      await boot(phone)
    }

    if (directed) await cutAndCross(phones[0])
    const steps = 14 + int(20)
    for (let i = 0; i < steps; i++) {
      const phone = pick(phones)!
      await operate(phone)
      await eat(phone)
      await drink(phone)
      await followDiet(phone)
      await checkOwners()
    }

    trace.push('--- se calma ---')
    for (const phone of phones) {
      use(phone)
      if (phone.asked) await reply(phone, false, false)
    }
    // first each account that left a transfer half done signs back in
    for (const phone of phones) {
      for (const account of accounts) {
        if (await guestOf(phone).meta.get(`${TRANSFER_PREFIX}${account.id}`)) await goTo(phone, account)
      }
    }
    for (let round = 0; round < 2; round++) {
      for (const phone of phones) {
        for (const account of accounts) {
          await goTo(phone, account)
          await sync(phone, false)
          await checkOwners()
        }
      }
    }

    const places = new Map<string, Array<{ place: string; row: Row }>>()
    const found = (place: string, key: string, row: Row) => places.set(key, [...(places.get(key) ?? []), { place, row }])
    for (const account of accounts) {
      const live: Rows = new Map(SYNCED_TABLES.flatMap(t => cloud.server(account.id).live(t).map(row => [`${t}:${row.id}`, row as Row] as const)))
      for (const [key, row] of live) found(account.username, key, row)
      for (const phone of phones) {
        const inside = await rowsOf(accountDb(phone, account))
        expect([...inside.keys()].filter(key => !live.has(key)), `${phone.label}: sin subir a ${account.username}`).toEqual([])
      }
    }
    for (const phone of phones) {
      expect(await guestOf(phone).meta.where('key').startsWith(TRANSFER_PREFIX).count(), 'reservas sin vaciar').toBe(0)
      for (const [key, row] of await rowsOf(guestOf(phone))) found(`${phone.label} sin cuenta`, key, row)
    }
    const wrong: string[] = []
    for (const [key, last] of alive) {
      const where = places.get(key) ?? []
      const field = EDITED[key.split(':')[0] as SyncedTable]
      if (where.length !== 1) wrong.push(`${key} de ${authors.get(key)} está en: ${where.map(w => w.place).join(', ') || 'ningún lado'}`)
      else if (field && where[0].row[field] !== last.value) wrong.push(`${key} quedó ${String(where[0].row[field])} y lo último fue ${String(last.value)}`)
    }
    expect(wrong.slice(0, 12), 'cada fila en un solo lugar y con su último cambio').toEqual([])
  } catch (error) {
    throw new Error(`Semilla ${seed}\n${trace.join('\n')}\n\n${(error as Error).stack}`)
  }
}

/**
 * Part `part` (1 to 4) of the runs. Each part requires its quota of each minimum and strictly exceeds it, so
 * the four together go over the total.
 */
export function randomShard(part: 1 | 2 | 3 | 4): void {
  /** The seeds of this part among the `total` that start at `FIRST_SEED`. */
  const seeds = (total: number) => {
    const at = (k: number) => FIRST_SEED + Math.floor((total * k) / SHARDS)
    return Array.from({ length: at(part) - at(part - 1) }, (_, i) => at(part - 1) + i)
  }
  const [random, directed] = [seeds(RUNS), seeds(DIRECTED)]
  const share = (total: number) => Math.floor(total / SHARDS)

  test(`corridas al azar (parte ${part} de ${SHARDS}: ${random.length} libres y ${directed.length} con guion) no mezclan datos entre personas ni pierden nada`, async () => {
    seen = { asks: 0, crashes: 0, delivered: 0, changedOwn: 0, others: 0, food: 0, water: 0, diet: 0 }
    for (const seed of random) await run(seed)
    for (const seed of directed) await run(seed, true)
    expect(seen.changedOwn, '"no" con lo propio cambiado durante la pregunta').toBeGreaterThanOrEqual(directed.length)
    expect(seen.others, 'ingresos con el traspaso de otra cuenta a medias').toBeGreaterThanOrEqual(directed.length)
    // that the runs go through what matters
    if (RUNS >= 200) {
      expect(seen.asks, 'preguntas').toBeGreaterThan(share(100))
      expect(seen.crashes, 'cierres en medio de un paso').toBeGreaterThan(share(100))
      expect(seen.delivered, 'filas entregadas').toBeGreaterThan(share(100))
      expect(seen.food, 'cambios de comida').toBeGreaterThan(share(500))
      expect(seen.water, 'cambios de agua').toBeGreaterThan(share(300))
      expect(seen.diet, 'cambios de la dieta').toBeGreaterThan(share(500))
    }
  }, 600_000)
}
