/**
 * The main safety net for the synchronizer: random runs with a fixed seed. Each one mixes operations from both
 * devices through the real repositories, with skewed clocks, cuts at any point and changes while a request is in
 * flight; the devices disconnect and restore backups (connected or not), and the server database is emptied or goes
 * back. At the end they have to be equal and **with the last thing written in each row**: matching is not enough,
 * because two devices can agree on having lost something. If it fails, it prints the seed and the sequence. To
 * explore: `FUZZ_RUNS=5000 FUZZ_SEED=1000 npx vitest run src/data/sync/random.test.ts`.
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { exportBackup, importBackup } from '../backupService'
import { sampleDraft } from '../testFixtures'
import type { BackupV1 } from '../../domain/backup'
import type { SetLog } from '../../domain/types'
import { syncNow } from './engine'
import { createFakeServer, type FakeServer } from './fakeServer'
import { clearDevice, connect, createDevice, disconnect, snapshot, type Device } from './testDevices'
import { CURSOR_KEY, SERVER_KEY, SYNCED_TABLES, type SyncedTable } from './track'
import { labData } from '../labs/testLabs'

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}
const RUNS = Number(env.FUZZ_RUNS ?? 200)
const FIRST_SEED = Number(env.FUZZ_SEED ?? 1)
const MIN = 60_000

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Times a device uploaded, with the same date, content different from what the server already had: both
 * made the same automatic fix (+1 ms) with different data. The runs have to go through that case.
 */
let ties = 0
/** Open sessions without a routine because of a rollback (see the exception at the end of the run). */
let strandedCases = 0
/** The tables added after the workout ones: nothing fixes or revives them on its own. */
const ADDED: ReadonlySet<string> = new Set([
  'exerciseMaxes', 'reminders', 'reminderLogs', 'foodEntries', 'customFoods', 'calorieGoals', 'exerciseAliases', 'reminderPlans', 'stockEvents',
  'waterLogs', 'waterGoals', 'injuries', 'bodyWeights', 'bodyweightExercises',
  'dietDays', 'dietNotes', 'foodMarks', 'runs', 'labReports',
])
/**
 * That the runs go through what is specific to 1RMs: those that got deleted and backups without their table restored.
 */
const maxCases = { removed: 0, oldBackups: 0 }
/** Weeks chosen, cuts, sessions finished with their week and those that received it from an automatic fix. */
const weekCases = { chosen: 0, cuts: 0, finished: 0, closedBySync: 0 }
/** And for names: changes with "Sí" and names split. */
const nameCases = { renamed: 0, separated: 0, lostWithAliases: 0, rolledBackWithAliases: 0, beforeBreak: 0, afterBreak: 0 }
/** And for runs. */
const runCases = { added: 0, removed: 0 }
/** And for lab reports. */
const labCases = { added: 0, edited: 0, removed: 0 }
/** And for what is specific to the profile. */
const profileCases = { injuriesRemoved: 0, weightsRemoved: 0, weightsAgain: 0, answered: 0 }
/** And for what is specific to food. */
const foodCases = { removed: 0, goalsAgain: 0, oldBackups: 0 }
/** And for water. */
const waterCases = { removed: 0, settingsAgain: 0, oldBackups: 0 }

const content = (row: object) => JSON.stringify(Object.entries(row).sort(([x], [y]) => (x < y ? -1 : 1)))

/** A write made on purpose by someone: what is required at the end. */
type Write = {
  stamp: number
  device: Device
  /** The row as it was left; without it, it is a deletion. */
  row?: Record<string, unknown>
  /** A deletion that cannot be undone: unticking a set or deleting a single exercise. */
  strict?: boolean
}

/** The content that matters: without the modification date or what automatic fixes may touch. */
function sameValue(table: string, written: Record<string, unknown>, found: Record<string, unknown>): boolean {
  const clean = ({ updatedAt: _u, ...row }: Record<string, unknown>) => {
    if (table === 'routines') delete row.isActive // only one stays active
    // "Empezar" sets week 1 by itself, like an automatic fix
    if (table === 'routines' && written.currentWeek === undefined) delete row.currentWeek
    if (table === 'sessions' && written.finishedAt === undefined) { // only one stays open, with its week
      delete row.finishedAt
      delete row.week
    }
    return content(row)
  }
  return clean(written) === clean(found)
}

const iphoneDb = 'azar-iphone'
const computerDb = 'azar-compu'
let devices: [Device, Device]

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }))
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

async function run(seed: number): Promise<void> {
  const random = mulberry32(seed)
  // identifiers also come from the seed: the order in which rows travel and are read depends on them
  const idRandom = mulberry32(seed ^ 0x5eed)
  const hex = (n: number) => Array.from({ length: n }, () => Math.floor(idRandom() * 16).toString(16)).join('')
  vi.spyOn(crypto, 'randomUUID').mockImplementation(() => `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`)
  const int = (n: number) => Math.floor(random() * n)
  const chance = (p: number) => random() < p
  const pick = <T>(list: T[]): T | undefined => (list.length ? list[int(list.length)] : undefined)
  const trace: string[] = []
  // names come from another sequence: adding them does not change what each seed does with the rest
  const nameRandom = mulberry32(seed ^ 0x4e4d)
  const nameChance = (p: number) => nameRandom() < p
  const nameInt = (n: number) => Math.floor(nameRandom() * n)
  const nameOf = <T>(list: T[]): T | undefined => (list.length ? list[nameInt(list.length)] : undefined)
  // and water, from yet another
  const waterRandom = mulberry32(seed ^ 0x4147)
  const waterChance = (p: number) => waterRandom() < p
  const waterInt = (n: number) => Math.floor(waterRandom() * n)
  const runRandom = mulberry32(seed ^ 0x52554e)
  const runChance = (p: number) => runRandom() < p
  const runInt = (n: number) => Math.floor(runRandom() * n)
  const labRandom = mulberry32(seed ^ 0x4c4142)
  const labChance = (p: number) => labRandom() < p
  const labInt = (n: number) => Math.floor(labRandom() * n)
  const log = (text: string) => trace.push(text)
  // the profile stuff also comes from its own sequence
  const bodyRandom = mulberry32(seed ^ 0x50f1)
  const bodyInt = (n: number) => Math.floor(bodyRandom() * n)
  const bodyOfRun = <T>(list: T[]): T | undefined => (list.length ? list[bodyInt(list.length)] : undefined)

  const server: FakeServer = createFakeServer({ pageSize: 2 + int(12) })
  const writes = new Map<string, Write[]>() // by `table:id`
  // The exceptions to "the last thing written stays". Each one is a loss that no fix can avoid:
  const delivered = new Set<string>() // `table:id@date` that the server applied; serves to bound the other two
  const ghosts = new Set<string>() // the deletion arrived before the creation: it leaves no tombstone (a known limit)
  const reset = new Set<Write>() // the tombstone was on a database that was emptied or went back
  const points: Array<ReturnType<FakeServer['checkpoint']>> = []
  const orphaned = new Set<string>() // sets the server came to have with the session deleted
  const handle = server.handle
  server.handle = request => {
    const stored = new Map(server.rows)
    const response = handle(request)
    if (response.reset) return response // nothing was applied
    for (const change of request.changes) {
      const id = change.op === 'put' ? change.row.id : change.id
      const stamp = Date.parse(change.op === 'put' ? change.row.updatedAt : change.updatedAt)
      delivered.add(`${change.table}:${id}@${stamp}`)
      const before = stored.get(`${change.table}:${id}`)
      if (change.op === 'delete') {
        if (!before) ghosts.add(`${change.table}:${id}@${stamp}`)
      // ties in tables without automatic fixes do not count
      } else if (before && !before.deleted && stamp === before.updatedAt && content(change.row) !== content(before.row) && !ADDED.has(change.table)) ties++
    }
    // the server alone, without help from the devices: checked after each request
    for (const s of server.live('setLogs') as unknown as SetLog[]) if (server.rows.get(`sessions:${s.sessionId}`)?.deleted) orphaned.add(s.id)
    return response
  }
  devices = [createDevice(iphoneDb, server), createDevice(computerDb, server)]
  for (const device of devices) await clearDevice(device)
  const [a, b] = devices
  const name = (d: Device) => (d === a ? 'iphone' : 'computer')
  const batchSize = chance(0.5) ? 3 + int(10) : 200

  let real = Date.parse('2026-12-26T12:00:00.000Z')
  const skew = new Map<Device, number>(devices.map(d => [d, (int(31) - 15) * MIN]))
  log(`relojes: iphone ${skew.get(a)! / MIN} min, compu ${skew.get(b)! / MIN} min; envíos de ${batchSize}`)
  const at = (d: Device) => vi.setSystemTime(new Date(real + skew.get(d)!))
  /** Time advances in jumps; sometimes not at all, so that there are tied dates. */
  const pass = () => {
    real += chance(0.3) ? 0 : chance(0.5) ? int(5) : int(5 * MIN)
  }

  /** Makes a deliberate write and records which rows it changed. `automatic` is a table the action fixes on its own. */
  async function write<T>(d: Device, action: () => Promise<T>, strict = false, automatic?: SyncedTable): Promise<T> {
    const before = new Map((await d.db.outbox.toArray()).map(o => [o.key, o.token]))
    const result = await action()
    for (const o of await d.db.outbox.toArray()) {
      if (before.get(o.key) === o.token || o.table === automatic) continue
      const row = o.op === 'put' ? await d.db.table(o.table).get(o.id) : undefined
      const list = writes.get(o.key) ?? []
      // nothing revives what was deleted from a table without automatic fixes
      list.push({ stamp: Date.parse(o.updatedAt), device: d, row, strict: strict || o.table === 'setLogs' || ADDED.has(o.table) })
      writes.set(o.key, list)
    }
    return result
  }

  const backups: BackupV1[] = []

  async function operate(d: Device): Promise<void> {
    pass()
    at(d)
    const routines = await d.routines.list()
    const open = await d.sessions.getOpen()
    const items = await d.db.routineItems.toArray()
    const logs = await d.db.setLogs.toArray()
    const kind = int(33)
    const say = (text: string) => log(`${name(d)}: ${text}`)

    if (kind > 23 && kind < 30) {
      await useReminders(d, kind - 24)
    } else if (routines.length === 0 || kind === 0) {
      if (routines.length >= 3) return
      say('importa una rutina')
      await write(d, () => d.routines.importDraft(sampleDraft(), `R${int(1000)}`, chance(0.5) ? 1 + int(6) : undefined))
    } else if (kind === 1) {
      const routine = pick(routines)!
      say(`activa ${routine.name}`)
      await write(d, () => d.routines.activate(routine.id))
    } else if (kind === 2) {
      const routine = pick(routines)!
      say(`duración de ${routine.name}`)
      await write(d, () => d.routines.setDuration(routine.id, 1 + int(12)))
    } else if (kind === 3) {
      const item = pick(items)
      if (!item) return
      const which = int(4)
      say(`${['renombra', 'agrega junto a', 'borra', 'mueve'][which]} el ejercicio ${item.id.slice(0, 4)}`)
      if (which === 0) await write(d, () => d.routines.updateItem({ ...item, name: `E${int(100)}` }))
      else if (which === 1 && (await d.db.routineDays.get(item.dayId))) {
        await write(d, () => d.routines.addItem(item.dayId, { block: 'F', name: `E${int(100)}`, sets: 3, reps: '5', alternatives: [] }, int(4)))
      } else if (which === 2) await write(d, () => d.routines.removeItem(item.id), true)
      else await write(d, () => d.routines.moveItem(item.id, int(4)))
    } else if (kind === 4 && !open && chance(0.2)) { // like the screen: with an open session it does not allow deleting
      const routine = pick(routines)!
      say(`borra la rutina ${routine.name}`)
      await write(d, () => d.routines.remove(routine.id))
    } else if (kind <= 6) {
      if (open) return
      const routine = pick(routines)!
      const tree = (await d.routines.getTree(routine.id))!
      const day = pick(tree.days)
      if (!day) return
      say(`empieza ${day.name} de ${routine.name}`)
      const session = await write(d, () => d.sessions.start(routine.id, day.id), false, 'routines')
      say(`  sesión ${session.id.slice(0, 4)}`)
    } else if (kind <= 10) {
      if (!open) return
      const set = await tickSome(d, open.id, open.dayId)
      // sometimes has second thoughts right away: a deletion of something the server never got to know
      if (set && chance(0.15)) {
        say(`  y la destilda`)
        await write(d, () => d.sessions.removeSet(set.id))
      }
    } else if (kind === 11) {
      const set = pick(logs)
      if (!set) return
      say(`destilda ${set.id.slice(0, 4)}:…#${set.setNumber}`)
      await write(d, () => d.sessions.removeSet(set.id))
    } else if (kind === 12) {
      const set: SetLog | undefined = pick(logs)
      if (!set) return
      say(`edita ${set.id.slice(0, 4)}:…#${set.setNumber}`)
      await write(d, () => d.sessions.updateSet({ ...set, weightKg: 20 + int(80) }))
    } else if (kind === 13) {
      if (!open) return
      say(`cambia ejercicios en la sesión ${open.id.slice(0, 4)}`)
      await write(d, () => d.sessions.setOverrides(open.id, { swaps: { [pick(items)?.id ?? 'x']: `A${int(10)}` }, joins: [] }))
    } else if (kind <= 15) {
      if (!open) return
      say(`termina la sesión ${open.id.slice(0, 4)}`)
      const closing: Parameters<Device['sessions']['finish']>[1] = chance(0.5) ? { heelPain: int(11), notes: `n${int(100)}` } : {}
      const injury = bodyOfRun((await d.profile.injuries()).filter((i) => i.id !== 'heel' && i.id !== 'knee'))
      if (injury && bodyRandom() < 0.6) {
        closing.pains = { [injury.id]: bodyInt(11) }
        profileCases.answered++
      }
      await write(d, () => d.sessions.finish(open.id, closing))
      if ((await d.db.sessions.get(open.id))?.week !== undefined) weekCases.finished++
    } else if (kind === 16) {
      if (!open || logs.some(l => l.sessionId === open.id)) return
      say(`descarta la sesión ${open.id.slice(0, 4)}`)
      await write(d, () => d.sessions.discard(open.id))
    } else if (kind === 17) {
      say('hace un respaldo')
      const backup = await exportBackup(d.db)
      // sometimes like the old ones, without the tables added later
      if (chance(0.3)) delete backup.exerciseMaxes
      if (chance(0.3)) {
        delete backup.reminders
        delete backup.reminderLogs
        delete backup.reminderPlans
        delete backup.stockEvents
      }
      if (chance(0.4)) delete backup.foodEntries
      if (chance(0.4)) delete backup.customFoods
      if (chance(0.4)) delete backup.calorieGoals
      if (nameChance(0.3)) delete backup.exerciseAliases
      if (waterChance(0.3)) delete backup.waterLogs
      if (waterChance(0.3)) delete backup.waterGoals
      if (runChance(0.3)) delete backup.runs
      if (labChance(0.3)) delete backup.labReports
      backups.push(backup)
    } else if (kind === 18 && chance(0.5)) {
      await restore(d)
    } else if (kind === 20) {
      await crossedSessions()
    } else if (kind === 19 && chance(0.5)) {
      if (await d.meta.get('cloudConnectedAt')) {
        say('se desconecta')
        await disconnect(d)
        // sometimes restores something old before connecting again
        if (chance(0.6)) await restore(d)
      } else if (!running.has(d)) await reconnect(d) // with a run of its own in progress, connecting would wait for it forever
    } else if (kind === 21 || kind === 22) {
      const exerciseName = `E${int(3)}`
      const weightKg = 20 + int(80)
      say(`carga un RM de ${weightKg} en ${exerciseName}`)
      await write(d, () => d.maxes.add({ exerciseName, weightKg, source: chance(0.5) ? 'manual' : 'estimated' }))
    } else if (kind === 23) {
      const max = pick(await d.db.exerciseMaxes.toArray())
      if (!max) return
      say(`borra el RM ${max.id.slice(0, 4)} de ${max.exerciseName}`)
      maxCases.removed++
      await write(d, () => d.maxes.remove(max.id), true)
    } else if (kind >= 30) {
      const routine = pick(routines)!
      const week = 1 + int(6)
      // like the cards on "Hoy": sometimes it repeats the week or the cycle, with a cut
      const cut = chance(0.3) ? new Date(Date.now() - int(60 * MIN)).toISOString() : undefined
      say(`semana ${week} de ${routine.name}${cut ? ' con corte' : ''}`)
      weekCases.chosen++
      if (cut) weekCases.cuts++
      await write(d, () => d.routines.setWeek(routine.id, week, cut))
    }
  }

  /** Few reminders and few days, so that the two devices step on each other. */
  async function useReminders(d: Device, which: number): Promise<void> {
    const list = await d.reminders.list()
    const reminder = pick(list)
    const day = pick(['2026-12-26', '2026-12-27'])!
    const say = (text: string) => log(`${name(d)}: ${text}`)
    if (!reminder || which === 0) {
      if (list.length >= 3) return
      say('crea un aviso')
      const extra = chance(0.5) ? { times: [{ time: '09:00' }, { time: '21:00' }] } : {}
      const stock = chance(0.5) ? { stock: { unit: 'g', dose: 5, warnDays: 3, count: int(100) } } : {}
      await write(d, () => d.reminders.create({ name: `A${int(1000)}`, timeOfDay: '09:00', days: [1, 2], ...extra, ...stock }))
    } else if (which === 1) {
      say(`cambia el aviso ${reminder.id.slice(0, 4)}`)
      const timeOfDay = `1${int(10)}:00`
      // sometimes removes or adds times, or turns the count on or off
      const current = (await d.reminders.view(reminder.id))!.times
      const times = !chance(0.4) ? {} : { times: chance(0.5) ? [...current.slice(1), { time: `0${int(10)}:30` }] : current.slice(0, 1) }
      const stock = !chance(0.3) ? {} : { stock: chance(0.3) ? null : { unit: chance(0.8) ? 'g' : 'ml', dose: 1 + int(9), warnDays: 3, count: int(100) } }
      if (times.times && times.times.length > 6) return
      await write(d, () => d.reminders.update(reminder.id, { name: `A${int(1000)}`, timeOfDay, days: [1 + int(7)], ...times, ...stock }))
    } else if (which === 2) {
      say(`pausa o activa ${reminder.id.slice(0, 4)}`)
      await write(d, () => d.reminders.setActive(reminder.id, !reminder.isActive))
    } else if (which === 3 && chance(0.4)) {
      say(`borra el aviso ${reminder.id.slice(0, 4)}`)
      await write(d, () => d.reminders.remove(reminder.id))
    } else {
      const view = (await d.reminders.view(reminder.id))!
      const { slot } = pick(view.times)!
      if (view.plan?.unit !== undefined && chance(0.3)) {
        const event = pick(await d.reminders.stockEvents(reminder.id))
        if (event && chance(0.3)) {
          say(`borra un movimiento de ${reminder.id.slice(0, 4)}`)
          await write(d, () => d.reminders.removeStockEvent(event.id))
        } else {
          say(`anota una compra de ${reminder.id.slice(0, 4)}`)
          await write(d, () => d.reminders.addStock(reminder.id, int(100)))
        }
      } else if (which === 4) {
        say(`toma ${reminder.id.slice(0, 4)} el ${day}`)
        await write(d, () => d.reminders.markTaken(reminder.id, day, slot))
      } else {
        say(`deshace ${reminder.id.slice(0, 4)} el ${day}`)
        await write(d, () => d.reminders.undoTaken(reminder.id, day, slot))
      }
    }
  }

  /** Injuries, weights and marks, over few names and days so that the two step on each other. */
  async function profile(d: Device): Promise<void> {
    if (bodyRandom() >= 0.2) return
    pass()
    at(d)
    const say = (text: string) => log(`${name(d)}: ${text}`)
    const injury = bodyOfRun(await d.profile.injuries())
    const weight = bodyOfRun(await d.profile.weights())
    const day = `2026-12-2${5 + bodyInt(3)}`
    const kind = bodyInt(9)
    if (kind === 0) {
      say('agrega una lesión')
      await write(d, () => d.profile.addInjury(`L${bodyInt(4)}`))
    } else if (kind === 1 && injury) {
      say(`renombra la lesión ${injury.id.slice(0, 4)}`)
      await write(d, () => d.profile.renameInjury(injury.id, `L${bodyInt(8)}`))
    } else if (kind === 2 && injury) {
      say(`pregunta o no la lesión ${injury.id.slice(0, 4)}`)
      await write(d, () => d.profile.setInjuryActive(injury.id, !injury.isActive))
    } else if (kind === 3 && injury) {
      say(`borra la lesión ${injury.id.slice(0, 4)}`)
      profileCases.injuriesRemoved++
      await write(d, () => d.profile.removeInjury(injury.id))
    } else if (kind === 4) {
      if (await d.db.bodyWeights.get(day)) profileCases.weightsAgain++
      say(`peso del ${day}`)
      await write(d, () => d.profile.setWeight(day, 70 + bodyInt(20)))
    } else if (kind === 5 && weight) {
      say(`borra el peso del ${weight.day}`)
      profileCases.weightsRemoved++
      await write(d, () => d.profile.removeWeight(weight.day))
    } else if (kind === 6 && bodyRandom() < 0.3) {
      say('borra todos los pesos')
      await write(d, () => d.profile.removeAllWeights())
    } else if (kind >= 7) {
      say(`${kind === 7 ? 'marca' : 'desmarca'} un ejercicio`)
      await write(d, () => d.profile.setMarked(`E${bodyInt(3)}`, kind === 7))
    }
  }

  /**
   * Food: added to what `operate` does (takes no steps from it), over few days and rows so the two step on each
   * other.
   */
  async function eat(d: Device): Promise<void> {
    if (!chance(0.3)) return
    pass()
    at(d)
    const kind = int(7)
    const entry = pick(await d.db.foodEntries.toArray())
    const own = pick(await d.db.customFoods.toArray())
    const day = `2026-12-2${5 + int(3)}`
    const data = { foodId: 'arroz', name: `A${int(100)}`, grams: 1 + int(500), kcalPer100: 130, measure: 'g' as const }
    const say = (text: string) => log(`${name(d)}: ${text}`)
    if (kind <= 1) {
      say(`anota ${data.name} el ${day}`)
      await write(d, () => d.food.addEntry({ ...data, day, meal: 'lunch' }))
    } else if (kind === 2 && entry) {
      say(`cambia lo anotado ${entry.id.slice(0, 4)}`)
      await write(d, () => d.food.updateEntry(entry.id, data))
    } else if (kind === 3 && entry) {
      say(`borra lo anotado ${entry.id.slice(0, 4)}`)
      foodCases.removed++
      await write(d, () => d.food.removeEntry(entry.id))
    } else if (kind === 4) {
      const id = chance(0.5) ? own?.id : undefined
      say(`${id ? 'cambia' : 'crea'} un alimento propio`)
      await write(d, () => d.food.saveCustomFood({ name: data.name, basis: 'hundred', kcal: int(900), measure: 'g' }, id))
    } else if (kind === 5 && own) {
      say(`borra el alimento ${own.id.slice(0, 4)}`)
      await write(d, () => d.food.removeCustomFood(own.id))
    } else if (kind === 6) {
      if (await d.db.calorieGoals.get(day)) foodCases.goalsAgain++
      say(`objetivo del ${day}`)
      await write(d, () => d.food.setGoal(day, chance(0.7) ? 1200 + 50 * int(20) : undefined))
    }
  }

  /** Runs: another sequence, so it does not change what each seed does with the rest. */
  async function jog(d: Device): Promise<void> {
    if (!runChance(0.15)) return
    at(d)
    const say = (text: string) => log(`${name(d)}: ${text}`)
    const list = await d.db.runs.toArray()
    const found = list.length ? list[runInt(list.length)] : undefined
    const data = { day: `2026-12-2${5 + runInt(3)}`, name: `C${runInt(3)}`, intervals: [{ distanceMeters: 100 * (1 + runInt(9)) }, {}], restSeconds: runInt(90) }
    const kind = runInt(4)
    if (kind >= 2 || !found) {
      const open = await d.sessions.getOpen()
      const items = open ? await d.db.routineItems.where('dayId').equals(open.dayId).toArray() : []
      const item = items.length ? items[runInt(items.length)] : undefined
      say(`anota la carrera ${data.name}${open && item ? ' desde el día' : ''}`)
      runCases.added++
      await write(d, () => d.runs.save(data, open && item && kind === 3 ? { sessionId: open.id, itemId: item.id } : undefined))
    } else if (kind === 0) {
      say(`cambia la carrera ${found.id.slice(0, 4)}`)
      await write(d, () => d.runs.update(found.id, data))
    } else {
      say(`borra la carrera ${found.id.slice(0, 4)}`)
      runCases.removed++
      await write(d, () => d.runs.remove(found.id))
    }
  }

  /** Lab reports: save, correct and delete, also with another sequence. */
  async function analyze(d: Device): Promise<void> {
    if (!labChance(0.15)) return
    at(d)
    const say = (text: string) => log(`${name(d)}: ${text}`)
    const list = await d.db.labReports.toArray()
    const found = list.length ? list[labInt(list.length)] : undefined
    const data = labData({ day: `2026-12-2${5 + labInt(3)}`, lab: `L${labInt(3)}` })
    const kind = labInt(4)
    if (kind >= 2 || !found) {
      say('carga un análisis')
      labCases.added++
      await write(d, () => d.labs.save(data))
    } else if (kind === 0) {
      say(`corrige el análisis ${found.id.slice(0, 4)}`)
      labCases.edited++
      await write(d, () => d.labs.update(found.id, data, found.updatedAt))
    } else {
      say(`borra el análisis ${found.id.slice(0, 4)}`)
      labCases.removed++
      await write(d, () => d.labs.remove(found.id))
    }
  }

  /** Rename and split, over few names so that they cross and form cycles between the two devices. */
  async function rename(d: Device, share = 0.15): Promise<void> {
    if (!nameChance(share)) return
    at(d)
    const say = (text: string) => log(`${name(d)}: ${text}`)
    const alias = nameOf(await d.db.exerciseAliases.toArray())
    if (alias && nameChance(0.3)) {
      say(`separa ${alias.fromName}`)
      nameCases.separated++
      await write(d, () => d.aliases.separate(alias.id))
      return
    }
    const item = nameOf(await d.db.routineItems.toArray())
    if (!item) return
    const changed = { ...item, name: `E${nameInt(6)}` }
    const edit = { name: { openedWith: item.name }, keepAlternatives: true }
    say(`cambia el nombre ${item.name} por ${changed.name}`)
    await write(d, async () => {
      const result = await d.routines.updateItem(changed, edit)
      if (result.status !== 'question') return
      nameCases.renamed++
      await d.routines.updateItem(changed, { ...edit, name: { openedWith: item.name, answer: { kind: result.question.kind, same: true, current: result.question.current } } })
    })
  }

  /** Ticks one of the first sets of the day, so the two devices step on each other often. */
  async function tickSome(d: Device, sessionId: string, dayId: string) {
    at(d)
    const items = (await d.db.routineItems.where('dayId').equals(dayId).toArray()).sort((x, y) => x.position - y.position)
    const item = pick(items.slice(0, 2))
    if (!item) return undefined
    const setNumber = 1 + int(2)
    log(`${name(d)}: tilda ${item.id.slice(0, 4)}#${setNumber} de la sesión ${sessionId.slice(0, 4)}`)
    return write(d, () => d.sessions.logSet({
      sessionId, itemId: item.id, exerciseName: item.name, setNumber, reps: 1 + int(9), doneAt: new Date().toISOString(),
    }))
  }

  /**
   * Each one starts a session without seeing the other's and they tick it; then they find out one at a time. Both
   * end up closing the older one on their own, with the sets each one knows.
   */
  async function crossedSessions(): Promise<void> {
    if (running.size > 0) return
    const [one, two] = chance(0.5) ? [a, b] : [b, a]
    for (const d of devices) if (await d.sessions.getOpen()) return
    const started: Array<{ id: string; dayId: string }> = []
    for (const d of [one, two]) {
      pass()
      at(d)
      const tree = await d.routines.getActiveTree()
      const day = tree && pick(tree.days)
      if (!tree || !day || (await d.sessions.getOpen())) return // meanwhile the other's may have arrived
      log(`${name(d)}: empieza ${day.name} sin ver la del otro`)
      const session = await write(d, () => d.sessions.start(tree.routine.id, day.id), false, 'routines')
      started.push(session)
      await tickSome(d, session.id, session.dayId)
      if (d === one) {
        await sync(one, chance(0.2))
        pass()
        // during that send they may have unticked and discarded it (here or on the other): without a session no ticking
        if (await one.db.sessions.get(session.id)) {
          await tickSome(one, session.id, session.dayId) // the other one does not get to see this set before closing
        } else {
          expect(writes.get(`sessions:${session.id}`)?.some(w => w.row === undefined), 'la sesión desapareció sin que nadie la borrara').toBe(true)
        }
      }
    }
    await sync(two, chance(0.2))
    await sync(one, chance(0.2))
  }

  async function reconnect(d: Device): Promise<void> {
    at(d)
    log(`${name(d)}: conecta`)
    await connect(d)
  }

  /** Water: glasses, undo and settings, over few days so that the two step on each other. */
  async function drink(d: Device): Promise<void> {
    if (!waterChance(0.2)) return
    at(d)
    const say = (text: string) => log(`${name(d)}: ${text}`)
    const day = `2026-12-2${5 + waterInt(3)}`
    const logs = await d.db.waterLogs.toArray()
    const glass = logs.length ? logs[waterInt(logs.length)] : undefined
    const kind = waterInt(5)
    if (kind <= 1) {
      say(`toma agua el ${day}`)
      await write(d, () => d.water.add(day, 250 + 250 * waterInt(2)))
    } else if (kind === 2 && glass) {
      say(`borra el vaso ${glass.id.slice(0, 4)}`)
      waterCases.removed++
      await write(d, () => d.water.remove(glass.id))
    } else if (kind === 3) {
      if (await d.db.waterGoals.get(day)) waterCases.settingsAgain++
      say(`objetivo de agua del ${day}`)
      await write(d, () => d.water.saveSettings(day, { goal: waterChance(0.7) ? 1000 + 250 * waterInt(8) : null }))
    } else if (kind === 4) {
      say('cambia el vaso y la botella')
      await write(d, () => d.water.saveSettings(day, { sizes: { glassMl: 100 + 50 * waterInt(8), bottleMl: 500 + 50 * waterInt(8) } }))
    }
  }
  const running = new Set<Device>()
  async function sync(d: Device, faulty: boolean): Promise<string> {
    if (running.has(d)) return 'ocupado'
    running.add(d)
    pass()
    at(d)
    d.api.faults = faulty ? Array.from({ length: 4 }, () => (chance(0.15) ? (chance(0.5) ? 'before' : 'after') : undefined)) : []
    const midway = async (when: string) => {
      if (!faulty || !chance(0.2)) return
      const who = pick(devices)!
      log(`  (${when} del pedido de ${name(d)})`)
      if (who !== d && chance(0.5)) await sync(who, false)
      else {
        await operate(who)
        await eat(who)
        await jog(who)
        await profile(who)
      }
      at(d)
    }
    d.api.beforeServer = () => midway('antes de llegar al servidor')
    d.api.afterServer = () => midway('antes de recibir la respuesta')
    const outcome = await syncNow(d.db, d.api, { batchSize })
    d.api.faults = []
    d.api.beforeServer = d.api.afterServer = undefined
    running.delete(d)
    log(`${name(d)}: sincroniza → ${outcome}`)
    return outcome
  }

  /**
   * Exception: the writes whose only copy (on the server or on a device) `event` destroys are no longer
   * required, because there is nowhere left to get them from. What was already missing before is still required.
   */
  async function losing(event: () => Promise<void>) {
    const holders = async () => {
      const held: Array<{ key: string; row: Record<string, unknown> }> = []
      for (const [key, stored] of server.rows) if (!stored.deleted) held.push({ key, row: stored.row })
      for (const d of devices) {
        for (const table of SYNCED_TABLES) for (const row of await d.db.table(table).toArray()) held.push({ key: `${table}:${row.id}`, row })
      }
      return {
        row: (key: string) => held.some(h => h.key === key),
        // with its value and a date that is not earlier: an old copy, even with the same value, is not enough for it
        // to win again
        value: (key: string, w: Write) =>
          held.some(h => h.key === key && Date.parse(h.row.updatedAt as string) >= w.stamp && sameValue(key.split(':')[0], w.row!, h.row)),
      }
    }
    const before = await holders()
    await event()
    const after = await holders()
    for (const [key, list] of writes) {
      const gone = before.row(key) && !after.row(key)
      // a value is also kept if what was written on top of it afterwards is still there
      const kept = (holds: (key: string, w: Write) => boolean, w: Write) => list.some(v => v.row !== undefined && v.stamp >= w.stamp && holds(key, v))
      writes.set(key, list.filter(w => w.row === undefined || (!gone && (!kept(before.value, w) || kept(after.value, w)))))
    }
    return after
  }

  /**
   * As on the screen: connected, it first syncs, then replaces and syncs again; it is a deliberate change.
   * Without connecting it does not count as deleting anything: it only stops requiring what was only on this
   * device (the file replaces it) and the deletions that had not yet left it (they are discarded).
   */
  async function restore(d: Device): Promise<void> {
    const backup = pick(backups)
    if (!backup || running.has(d)) return
    const connected = (await d.meta.get('cloudConnectedAt')) !== undefined
    if (connected && (await sync(d, false)) !== 'ok') return
    if (await d.sessions.getOpen()) return
    at(d)
    if (backup.exerciseMaxes === undefined) maxCases.oldBackups++
    if (backup.foodEntries === undefined) foodCases.oldBackups++
    if (backup.waterLogs === undefined) waterCases.oldBackups++
    log(`${name(d)}: restaura ${connected ? 'conectado' : 'sin conectar'} un respaldo de ${backup.sessions.length} sesiones y ${backup.setLogs.length} series`)
    if (connected) {
      await write(d, () => importBackup(backup, d.db, { isOwner: true }))
      await sync(d, true)
      return
    }
    const after = await losing(async () => void await importBackup(backup, d.db, { isOwner: true }))
    for (const [key, list] of writes) {
      // a backup without one of the tables does not touch it, nor what it has pending
      if (backup[key.split(':')[0] as keyof BackupV1] === undefined) continue
      // what never left here (even if another change had already overwritten it) is discarded, unless it is what the
      // file has; with a discarded deletion, the row also goes if besides it is nowhere
      const kept = list.filter(w => w.device !== d || delivered.has(`${key}@${w.stamp}`) || (w.row !== undefined && after.value(key, w)))
      writes.set(key, kept.length < list.length && !after.row(key) ? [] : kept)
    }
  }

  /** The database is emptied, or goes back to an earlier point; the tombstones of earlier deletions are lost. */
  async function breakServer(): Promise<void> {
    const point = pick(points)
    // a rollback is only noticed if someone connected had already received something later
    let ahead: Device | undefined
    for (const d of devices) {
      // (and from this same database: otherwise, it is asked to start from scratch without anyone noticing the rollback)
      // without its own mark the rollback is noticed anyway, through the cursor and the common mark
      const same = point?.id === server.id && ((await d.meta.get(SERVER_KEY)) ?? (await d.meta.get('serverId'))) === server.id
      if (point && same && (await d.meta.get('cloudConnectedAt')) && Number(await d.meta.get(CURSOR_KEY)) > point.rev) ahead = d
    }
    points.length = 0
    const back = ahead !== undefined && chance(0.6)
    // a rename not uploaded right before the database breaks, and another right after
    const changes = () => nameCases.renamed + nameCases.separated
    const around = async () => {
      const before = changes()
      await rename(devices[nameInt(devices.length)]!, 0.5)
      return changes() > before ? 1 : 0
    }
    nameCases.beforeBreak += await around()
    if ([...server.rows.keys()].some(key => key.startsWith('exerciseAliases:'))) nameCases[back ? 'rolledBackWithAliases' : 'lostWithAliases']++
    log(back ? '--- la base vuelve a un punto anterior ---' : '--- la base se vacía ---')
    await losing(async () => (back ? server.rollback(point!) : server.wipe()))
    // only the deletions that had already arrived lose their tombstone; the pending ones are still required
    for (const [key, list] of writes) for (const w of list) if (w.row === undefined && delivered.has(`${key}@${w.stamp}`)) reset.add(w)
    // outside `losing`: what the sync that finds out loses has no excuse
    if (back) await sync(ahead!, false)
    nameCases.afterBreak += await around()
  }

  /** Each row has to have been left as the last time someone wrote it. */
  async function expectLastWrites(d: Device): Promise<void> {
    const wrong: string[] = []
    for (const [key, list] of writes) {
      if (list.length === 0) continue
      const [table, ...id] = key.split(':')
      const last = Math.max(...list.map(w => w.stamp))
      const candidates = list.filter(w => w.stamp === last)
      const found = await d.db.table(table).get(id.join(':'))
      // if on that last date someone also wrote it, the creation wins
      if (candidates.every(w => w.row === undefined)) {
        // a routine in use or a session with sets can come back; what was unticked and what was deleted on its own, not
        const stays = candidates.every(w => w.strict && !reset.has(w)) && !ghosts.has(`${key}@${last}`)
        if (stays && found) wrong.push(`${key} se había borrado y volvió`)
        continue
      }
      if (!found) wrong.push(`${key} se perdió: ${content(candidates.find(w => w.row)!.row!)}`)
      else if (!candidates.some(w => w.row && sameValue(table, w.row, found))) wrong.push(`${key} quedó ${content(found)} y lo último fue ${content(candidates.find(w => w.row)!.row!)}\n  historia: ${list.map(w => `${w.device.db.name} ${new Date(w.stamp).toISOString().slice(11, 23)}${w.row ? '' : ' borrado'}`).join(', ')}`)
    }
    if (wrong.length) throw new Error(`filas que no quedaron como se escribieron por última vez:\n${wrong.slice(0, 12).join('\n')}`)
  }

  try {
    await reconnect(a)
    if (chance(0.7)) await reconnect(b)

    // each added feature splits the turns among more cases: more steps, so that none is left untested
    const steps = 22 + int(50)
    for (let step = 0; step < steps; step++) {
      const d = pick(devices)!
      if (chance(0.03)) await breakServer()
      else if (chance(0.25)) {
        await sync(d, true)
        if (chance(0.15)) points.push(server.checkpoint())
      } else {
        await operate(d)
        await eat(d)
        await profile(d)
        await rename(d)
        await drink(d)
        await jog(d)
        await analyze(d)
      }
    }

    log('--- se calma: sincronizan sin cortes ---')
    for (const d of devices) if (!(await d.meta.get('cloudConnectedAt'))) await reconnect(d)
    const settled = async () => {
      const newest = Math.max(0, ...[...server.rows.values()].map(s => s.rev))
      for (const d of devices) {
        if ((await d.db.outbox.count()) > 0) return false
        if (Number(await d.meta.get(CURSOR_KEY)) < newest) return false
      }
      return true
    }
    let rounds = 0
    do {
      expect(++rounds, 'rondas para estabilizarse').toBeLessThanOrEqual(6)
      for (const d of devices) expect(await sync(d, false)).toBe('ok')
    } while (!(await settled()))

    const automatic = (await a.db.sessions.toArray()).filter(s => s.week !== undefined && !writes.get(`sessions:${s.id}`)?.some(w => w.row?.week !== undefined))
    weekCases.closedBySync += automatic.length
    const [one, two] = [await snapshot(a), await snapshot(b)]
    expect(one).toEqual(two)
    for (const table of SYNCED_TABLES) expect(one[table], table).toEqual(server.live(table))

    expect([...orphaned], 'series sin sesión en el servidor').toEqual([])
    await expectLastWrites(a)
    for (const s of await a.db.sessions.toArray()) {
      if (s.week === undefined) continue
      expect(s.finishedAt, 'semana en una sesión sin terminar').toBeDefined()
      expect(s.week).toBeGreaterThanOrEqual(1)
    }
    const setLogs = await a.db.setLogs.toArray()
    const sessions = await a.db.sessions.toArray()
    const sessionIds = new Set(sessions.map(s => s.id))
    expect(setLogs.filter(l => !sessionIds.has(l.sessionId)).map(l => l.id), 'series sin sesión').toEqual([])
    expect(sessions.filter(s => !s.finishedAt).length, 'sesiones abiertas').toBeLessThanOrEqual(1)
    const routines = await a.db.routines.toArray()
    if (routines.length) expect(routines.filter(r => r.isActive).length, 'rutinas activas').toBe(1)
    const days = await a.db.routineDays.toArray()
    expect(routines.filter(r => !days.some(d => d.routineId === r.id)).map(r => r.id), 'rutinas sin días').toEqual([])
    const open = sessions.find(s => !s.finishedAt)
    // Exception: the database went back and lost the discarding of a session whose routine was deleted afterwards. It
    // comes back open and nobody has the routine any more: the app offers "Cerrar esta sesión".
    const stranded = open !== undefined
      && (writes.get(`sessions:${open.id}`) ?? []).some(w => w.row === undefined && reset.has(w))
      && (writes.get(`routines:${open.routineId}`) ?? []).some(w => w.row === undefined)
      && !routines.some(r => r.id === open.routineId)
    if (stranded) strandedCases++
    if (open && !stranded) {
      expect(routines.map(r => r.id), 'rutina de la sesión abierta').toContain(open.routineId)
      expect(days.map(d => d.id), 'día de la sesión abierta').toContain(open.dayId)
    }
  } catch (error) {
    throw new Error(`Semilla ${seed}\n${trace.join('\n')}\n\n${(error as Error).stack}`)
  }
}

test(`${RUNS} corridas al azar terminan con los dos dispositivos iguales`, async () => {
  ties = 0
  Object.assign(maxCases, { removed: 0, oldBackups: 0 })
  Object.assign(weekCases, { chosen: 0, cuts: 0, finished: 0, closedBySync: 0 })
  Object.assign(foodCases, { removed: 0, goalsAgain: 0, oldBackups: 0 })
  Object.assign(nameCases, { renamed: 0, separated: 0, lostWithAliases: 0, rolledBackWithAliases: 0, beforeBreak: 0, afterBreak: 0 })
  Object.assign(waterCases, { removed: 0, settingsAgain: 0, oldBackups: 0 })
  for (let seed = FIRST_SEED; seed < FIRST_SEED + RUNS; seed++) await run(seed)
  if (RUNS >= 200) {
    expect(ties, 'arreglos empatados con distinto contenido').toBeGreaterThan(0)
    expect(maxCases.removed, 'RM borrados').toBeGreaterThan(0)
    expect(maxCases.oldBackups, 'respaldos sin RM restaurados').toBeGreaterThan(0)
    for (const [name, count] of Object.entries(weekCases)) expect(count, `semanas: ${name}`).toBeGreaterThan(0)
    expect(nameCases.renamed, 'nombres cambiados').toBeGreaterThan(50)
    expect(nameCases.separated, 'nombres separados').toBeGreaterThan(5)
    for (const [name, count] of Object.entries(nameCases)) expect(count, `nombres: ${name}`).toBeGreaterThan(0)
    expect(runCases.added, 'carreras anotadas').toBeGreaterThan(50)
    expect(runCases.removed, 'carreras borradas').toBeGreaterThan(10)
    expect(labCases.added, 'análisis cargados').toBeGreaterThan(50)
    expect(labCases.edited, 'análisis corregidos').toBeGreaterThan(10)
    expect(labCases.removed, 'análisis borrados').toBeGreaterThan(10)
    expect(foodCases.removed, 'comida borrada').toBeGreaterThan(50)
    expect(profileCases.injuriesRemoved, 'lesiones borradas').toBeGreaterThan(20)
    expect(profileCases.answered, 'lesiones respondidas').toBeGreaterThan(20)
    expect(profileCases.weightsRemoved, 'pesos borrados').toBeGreaterThan(20)
    expect(profileCases.weightsAgain, 'pesos puestos de nuevo en un día').toBeGreaterThan(10)
    expect(foodCases.goalsAgain, 'objetivos puestos de nuevo en un día').toBeGreaterThan(20)
    expect(foodCases.oldBackups, 'respaldos sin comida restaurados').toBeGreaterThan(5)
    expect(waterCases.removed, 'vasos borrados').toBeGreaterThan(50)
    expect(waterCases.settingsAgain, 'objetivos de agua puestos de nuevo en un día').toBeGreaterThan(20)
    expect(waterCases.oldBackups, 'respaldos sin agua restaurados').toBeGreaterThan(0)
  }
}, 600_000)
