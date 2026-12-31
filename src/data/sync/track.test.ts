import Dexie from 'dexie'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { db, GymDb } from '../db'
import { createRepos } from '../createRepos'
import { sampleDraft } from '../testFixtures'
import type { DietRepo, FoodRepo, MaxRepo, ReminderRepo, RoutineRepo, SessionRepo } from '../repositories'
import type { Routine, RoutineTree } from '../../domain/types'
import { CLOUD_META_KEYS, CURSOR_KEY, SERVER_KEY, nextStamp, sawStamp, setLogId, SYNCED_TABLES, type OutboxRow } from './track'

const repos = createRepos()
const { routines, sessions, maxes, meta, reminders, food, diet } = repos
let routine: Routine
let tree: RoutineTree

const FUTURE = '2030-01-01T00:00:00.000Z'

beforeEach(async () => {
  await db.delete()
  await db.open()
  routine = await routines.importDraft(sampleDraft(), 'Rutina')
  tree = (await routines.getTree(routine.id))!
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

type Row = { id: string; updatedAt: string }

/** Snapshot of the synced tables: `table:id` → row. */
async function photo(): Promise<Map<string, Row>> {
  const rows = new Map<string, Row>()
  for (const table of SYNCED_TABLES) {
    for (const row of await db.table<Row>(table).toArray()) rows.set(`${table}:${row.id}`, row)
  }
  return rows
}

/** What changed between two snapshots, with the operation that should be recorded. */
function changes(before: Map<string, Row>, after: Map<string, Row>): Record<string, 'put' | 'delete'> {
  const result: Record<string, 'put' | 'delete'> = {}
  for (const [key, row] of after) if (JSON.stringify(before.get(key)) !== JSON.stringify(row)) result[key] = 'put'
  for (const key of before.keys()) if (!after.has(key)) result[key] = 'delete'
  return result
}

const outboxOps = async () => Object.fromEntries((await db.outbox.toArray()).map(o => [o.key, o.op]))

const open = () => sessions.start(routine.id, tree.days[0].id)
const aSet = async (sessionId: string, setNumber = 1) =>
  sessions.logSet({ sessionId, itemId: tree.days[0].items[0].id, exerciseName: 'Back Squat', setNumber, reps: 5, doneAt: new Date().toISOString() })
const item = (i = 0) => tree.days[0].items[i]

/** Each case prepares what it needs and returns the call that is measured. */
type Case = () => Promise<() => Promise<unknown>>

const ROUTINE_CASES: Record<keyof RoutineRepo, Case[]> = {
  importDraft: [async () => () => routines.importDraft(sampleDraft(), 'Otra')],
  list: [async () => () => routines.list()],
  getActiveTree: [async () => () => routines.getActiveTree()],
  getTree: [async () => () => routines.getTree(routine.id)],
  activate: [
    async () => {
      await routines.importDraft(sampleDraft(), 'Otra')
      return () => routines.activate(routine.id)
    },
    async () => () => routines.activate(routine.id), // already active: nothing changes
  ],
  setDuration: [
    async () => () => routines.setDuration(routine.id, 8),
    async () => {
      await routines.setDuration(routine.id, 8)
      return () => routines.setDuration(routine.id, undefined)
    },
  ],
  setWeek: [async () => () => routines.setWeek(routine.id, 2)],
  remove: [async () => () => routines.remove(routine.id), async () => () => routines.remove('no-existe')],
  removeSaved: [
    async () => {
      await routines.importDraft(sampleDraft(), 'Otra') // the first one stops being in use
      return () => routines.removeSaved(routine.id)
    },
    async () => () => routines.removeSaved(routine.id), // the one in use: nothing changes
  ],
  countDays: [async () => () => routines.countDays()],
  getItem: [async () => () => routines.getItem(item().id)],
  updateItem: [async () => () => routines.updateItem({ ...item(), name: 'Sentadilla' })],
  addItem: [
    async () => () => routines.addItem(tree.days[0].id, { block: 'Fuerza', name: 'Remo', sets: 3, reps: '5', alternatives: [] }, 1),
    async () => () => routines.addItem(tree.days[0].id, { block: 'Fuerza', name: 'Remo', sets: 3, reps: '5', alternatives: [] }, 99),
  ],
  removeItem: [async () => () => routines.removeItem(item().id), async () => () => routines.removeItem('no-existe')],
  moveItem: [async () => () => routines.moveItem(item().id, 2), async () => () => routines.moveItem(item().id, 0)],
}

const SESSION_CASES: Record<keyof SessionRepo, Case[]> = {
  getOpen: [async () => () => sessions.getOpen()],
  start: [
    async () => () => open(),
    async () => {
      await routines.setDuration(routine.id, 6)
      return () => open() // with no sessions done, it also leaves week 1 chosen
    },
  ],
  setOverrides: [async () => {
    const s = await open()
    return () => sessions.setOverrides(s.id, { swaps: { [item().id]: 'Front Squat' }, joins: [] })
  }],
  finish: [
    async () => {
      const s = await open()
      await aSet(s.id)
      return () => sessions.finish(s.id, { heelPain: 2 })
    },
    async () => {
      const s = await open()
      await sessions.finish(s.id, {})
      return () => sessions.finish(s.id, { heelPain: 9 }) // already finished: nothing changes
    },
  ],
  discard: [
    async () => {
      const s = await open()
      return () => sessions.discard(s.id)
    },
    async () => {
      const s = await open()
      await aSet(s.id)
      return () => sessions.discard(s.id, { withSets: true })
    },
  ],
  listFinished: [async () => () => sessions.listFinished()],
  logSet: [
    async () => {
      const s = await open()
      return () => aSet(s.id)
    },
    async () => {
      const s = await open()
      return () => sessions.logSet({ sessionId: s.id, exerciseName: 'Remo', setNumber: 1, reps: 5, doneAt: new Date().toISOString() })
    },
    async () => {
      const s = await open()
      await aSet(s.id)
      return () => aSet(s.id) // replaces it
    },
  ],
  updateSet: [async () => {
    const s = await open()
    const log = await aSet(s.id)
    return () => sessions.updateSet({ ...log, weightKg: 80 })
  }],
  removeSet: [
    async () => {
      const s = await open()
      const log = await aSet(s.id)
      return () => sessions.removeSet(log.id)
    },
    async () => () => sessions.removeSet('no-existe'),
  ],
  logsForSession: [async () => () => sessions.logsForSession('no-existe')],
}

const aMax = () => maxes.add({ exerciseName: 'Back Squat', weightKg: 100, source: 'manual' })

const MAX_CASES: Record<keyof MaxRepo, Case[]> = {
  list: [async () => () => maxes.list()],
  forExercise: [async () => () => maxes.forExercise('back squat')],
  add: [
    async () => () => aMax(),
    async () => {
      await aMax()
      return () => aMax() // does not replace the previous one: adds a row
    },
  ],
  remove: [
    async () => {
      const row = await aMax()
      return () => maxes.remove(row.id)
    },
    async () => () => maxes.remove('no-existe'),
  ],
}

const DAY = '2026-12-28'
const aReminder = () => reminders.create({ name: 'Creatina', timeOfDay: '09:00', days: [1] })

const aTracked = () => reminders.create({
  name: 'Creatina', timeOfDay: '09:00', days: [1], times: [{ time: '09:00' }, { time: '21:00' }], stock: { unit: 'g', dose: 5, warnDays: 3, count: 30 },
})

const REMINDER_CASES: Record<keyof ReminderRepo, Case[]> = {
  list: [async () => () => reminders.list()],
  get: [async () => () => reminders.get('no-existe')],
  create: [async () => () => aReminder(), async () => () => aTracked()],
  update: [async () => {
    const r = await aTracked()
    return () => reminders.update(r.id, { name: 'Zinc', timeOfDay: '10:00', days: [2], stock: null })
  }, async () => {
    const r = await aReminder()
    return () => reminders.update(r.id, { name: 'Zinc', timeOfDay: '10:00', days: [2] })
  }],
  setActive: [
    async () => {
      const r = await aReminder()
      return () => reminders.setActive(r.id, false)
    },
    async () => {
      const r = await aReminder()
      return () => reminders.setActive(r.id, true) // already active: nothing changes
    },
  ],
  remove: [
    async () => {
      const r = await aReminder()
      await reminders.markTaken(r.id, DAY)
      return () => reminders.remove(r.id)
    },
    async () => () => reminders.remove('no-existe'),
    async () => {
      const r = await aTracked()
      return () => reminders.remove(r.id)
    },
  ],
  markTaken: [
    async () => {
      const r = await aReminder()
      return () => reminders.markTaken(r.id, DAY)
    },
    async () => {
      const r = await aReminder()
      await reminders.markTaken(r.id, DAY)
      return () => reminders.markTaken(r.id, DAY) // it was already there
    },
  ],
  undoTaken: [
    async () => {
      const r = await aReminder()
      await reminders.markTaken(r.id, DAY)
      return () => reminders.undoTaken(r.id, DAY)
    },
    async () => () => reminders.undoTaken('no-existe', DAY),
  ],
  views: [async () => () => reminders.views()],
  view: [async () => () => reminders.view('no-existe')],
  addStock: [async () => {
    const r = await aTracked()
    return () => reminders.addStock(r.id, 10)
  }],
  countStock: [async () => {
    const r = await aTracked()
    return () => reminders.countStock(r.id, 10)
  }],
  stockEvents: [async () => () => reminders.stockEvents('no-existe')],
  removeStockEvent: [
    async () => {
      const r = await aTracked()
      const event = await reminders.addStock(r.id, 10)
      return () => reminders.removeStockEvent(event.id)
    },
    async () => () => reminders.removeStockEvent('no-existe'),
  ],
  logsForDay: [async () => () => reminders.logsForDay(DAY)],
  logsForMonth: [async () => () => reminders.logsForMonth('2026-12')],
  unsyncedIds: [async () => () => reminders.unsyncedIds()],
}

const RICE = { foodId: 'arroz', name: 'Arroz', grams: 100, kcalPer100: 130, measure: 'g' as const }
const anEntry = () => food.addEntry({ ...RICE, day: '2026-12-28', meal: 'lunch' })
const aFood = () => food.saveCustomFood({ name: 'Barrita', basis: 'hundred', kcal: 400, measure: 'g' })

const FOOD_CASES: Record<keyof FoodRepo, Case[]> = {
  entriesForDay: [async () => () => food.entriesForDay('2026-12-28')],
  entriesBetween: [async () => () => food.entriesBetween('2026-12-01', '2026-12-28')],
  entry: [async () => () => food.entry('no-existe')],
  recentEntries: [async () => () => food.recentEntries('2026-12-28')],
  entriesOf: [async () => {
    await anEntry()
    return () => food.entriesOf(['arroz'])
  }],
  hasEntries: [async () => () => food.hasEntries()],
  addEntry: [async () => () => anEntry()],
  updateEntry: [async () => {
    const row = await anEntry()
    return () => food.updateEntry(row.id, { ...RICE, grams: 200 })
  }],
  removeEntry: [
    async () => {
      const row = await anEntry()
      return () => food.removeEntry(row.id)
    },
    async () => () => food.removeEntry('no-existe'),
  ],
  customFoods: [async () => () => food.customFoods()],
  customFood: [async () => () => food.customFood('no-existe')],
  saveCustomFood: [
    async () => () => aFood(),
    async () => {
      const row = await aFood()
      return () => food.saveCustomFood({ name: 'Barra', basis: 'hundred', kcal: 410, measure: 'g' }, row.id)
    },
  ],
  saveFoodForCode: [
    async () => () => food.saveFoodForCode({ name: 'Barrita', basis: 'hundred', kcal: 400, measure: 'g' }, '96385074'),
    async () => {
      await food.saveFoodForCode({ name: 'Barrita', basis: 'hundred', kcal: 400, measure: 'g' }, '96385074')
      return () => food.saveFoodForCode({ name: 'Barra', basis: 'hundred', kcal: 410, measure: 'g' }, '96385074')
    },
  ],
  removeCustomFood: [
    async () => {
      const row = await aFood()
      return () => food.removeCustomFood(row.id)
    },
    async () => () => food.removeCustomFood('no-existe'),
  ],
  goals: [async () => () => food.goals()],
  setGoal: [
    async () => () => food.setGoal('2026-12-28', 2200),
    async () => {
      await food.setGoal('2026-12-28', 2200)
      return () => food.setGoal('2026-12-28')
    },
  ],
  marksForDay: [async () => () => food.marksForDay('2026-12-28')],
  marksBetween: [async () => () => food.marksBetween('2026-12-01', '2026-12-28')],
  mark: [async () => () => food.mark('no-existe')],
  removeMark: [
    async () => {
      await aMark()
      const [row] = await food.marksForDay('2026-12-28')
      return () => food.removeMark(row.id)
    },
    async () => () => food.removeMark('no-existe'),
  ],
  addNoted: [async () => () => food.addNoted([{ ...RICE, day: '2026-12-28', meal: 'lunch' }, { day: '2026-12-28', meal: 'lunch', name: 'Fruta', itemId: 'x' }])],
}

const aMark = () => food.addNoted([{ day: '2026-12-28', meal: 'lunch', name: 'Fruta', itemId: 'x' }])
const aDiet = async () => {
  const id = await diet.addItems('new', 'lunch', 'new', [{ id: 'x', name: 'Fruta' }])
  return { id, option: (await diet.get(id))!.meals.lunch![0].id }
}
/** Builds a diet and leaves the call ready. */
const onDiet = (call: (id: string, option: string) => Promise<unknown>): Case => async () => {
  const { id, option } = await aDiet()
  return () => call(id, option)
}

const DIET_CASES: Record<keyof DietRepo, Case[]> = {
  list: [async () => () => diet.list()],
  get: [async () => () => diet.get('no-existe')],
  addItems: [
    async () => () => aDiet(),
    onDiet((id, option) => diet.addItems(id, 'lunch', option, [{ id: 'y', name: 'Pan' }])),
  ],
  addMeals: [async () => () => diet.addMeals('new', { lunch: [{ id: 'o', items: [{ id: 'x', name: 'Fruta' }] }] })],
  create: [async () => () => diet.create(), onDiet((id) => diet.create(id))],
  updateItem: [onDiet((id) => diet.updateItem(id, { id: 'x', name: 'Pera' })), onDiet((id) => diet.updateItem(id, { id: 'x', name: 'Fruta' }))],
  removeItem: [onDiet((id) => diet.removeItem(id, 'x')), onDiet((id) => diet.removeItem(id, 'no-está'))],
  setOptionName: [onDiet((id, option) => diet.setOptionName(id, option, 'Bol'))],
  removeOption: [onDiet((id, option) => diet.removeOption(id, option))],
  setName: [onDiet((id) => diet.setName(id, 'Otra')), onDiet((id) => diet.setName(id, 'Mi dieta'))],
  toggleWeekday: [onDiet((id) => diet.toggleWeekday(id, 3))],
  remove: [onDiet((id) => diet.remove(id)), async () => () => diet.remove('no-existe')],
  note: [async () => () => diet.note()],
  setNote: [async () => () => diet.setNote('De base: verduras.'), async () => () => diet.setNote('')],
}

const ALL_CASES = [
  ...Object.entries(MAX_CASES).flatMap(([name, list]) => list.map((c, i) => [`maxes.${name} #${i + 1}`, c] as const)),
  ...Object.entries(FOOD_CASES).flatMap(([name, list]) => list.map((c, i) => [`food.${name} #${i + 1}`, c] as const)),
  ...Object.entries(ROUTINE_CASES).flatMap(([name, list]) => list.map((c, i) => [`routines.${name} #${i + 1}`, c] as const)),
  ...Object.entries(SESSION_CASES).flatMap(([name, list]) => list.map((c, i) => [`sessions.${name} #${i + 1}`, c] as const)),
  ...Object.entries(REMINDER_CASES).flatMap(([name, list]) => list.map((c, i) => [`reminders.${name} #${i + 1}`, c] as const)),
  ...Object.entries(DIET_CASES).flatMap(([name, list]) => list.map((c, i) => [`diet.${name} #${i + 1}`, c] as const)),
]

describe('each repository method that writes records exactly the rows it changed', () => {
  test('no method is left without a case', () => {
    expect(Object.keys(ROUTINE_CASES).sort()).toEqual(Object.keys(repos.routines).sort())
    expect(Object.keys(SESSION_CASES).sort()).toEqual(Object.keys(repos.sessions).sort())
    expect(Object.keys(MAX_CASES).sort()).toEqual(Object.keys(repos.maxes).sort())
    expect(Object.keys(REMINDER_CASES).sort()).toEqual(Object.keys(repos.reminders).sort())
    expect(Object.keys(FOOD_CASES).sort()).toEqual(Object.keys(repos.food).sort())
    expect(Object.keys(DIET_CASES).sort()).toEqual(Object.keys(repos.diet).sort())
    const all = [ROUTINE_CASES, SESSION_CASES, MAX_CASES, REMINDER_CASES, FOOD_CASES, DIET_CASES].flatMap(cases => Object.values(cases))
    expect(all.every(list => list.length > 0)).toBe(true)
  })

  test.each(ALL_CASES)('%s', async (_name, prepare) => {
    const act = await prepare()
    await db.outbox.clear()
    const before = await photo()
    await act()
    const after = await photo()
    expect(await outboxOps()).toEqual(changes(before, after))
    for (const row of await db.outbox.toArray()) {
      expect(row.key).toBe(`${row.table}:${row.id}`)
      expect(row.token).toBeTruthy()
      expect(Number.isNaN(Date.parse(row.queuedAt))).toBe(false)
      if (row.op === 'put') expect(row.updatedAt).toBe(after.get(row.key)!.updatedAt)
      else expect(row.updatedAt > before.get(row.key)!.updatedAt).toBe(true)
    }
  })
})

describe('pending records', () => {
  test('if the write fails, nothing is left recorded', async () => {
    await db.outbox.clear()
    const before = await photo()
    const stamp = await meta.get('lastStamp')

    vi.spyOn(db.routineItems, 'bulkAdd').mockRejectedValueOnce(new Error('disco lleno'))
    await expect(routines.importDraft(sampleDraft(), 'Otra')).rejects.toThrow('disco lleno')
    expect(await db.outbox.count()).toBe(0)
    expect(await photo()).toEqual(before)
    expect(await meta.get('lastStamp')).toBe(stamp)
  })

  test('if recording fails, the data is not left either', async () => {
    const s = await open()
    await db.outbox.clear()
    vi.spyOn(db.outbox, 'bulkPut').mockRejectedValue(new Error('disco lleno'))

    await expect(aSet(s.id)).rejects.toThrow('disco lleno')
    await expect(sessions.setOverrides(s.id, { swaps: { x: 'y' }, joins: [] })).rejects.toThrow('disco lleno')

    expect(await db.setLogs.count()).toBe(0)
    expect((await sessions.getOpen())?.overrides).toEqual({ swaps: {}, joins: [] })
    expect(await db.outbox.count()).toBe(0)
  })

  test('with lastStamp in the future, startedAt and finishedAt come from the real clock', async () => {
    await meta.set('lastStamp', FUTURE)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-03-01T10:00:00.000Z'))

    const other = await routines.importDraft(sampleDraft(), 'Otra')
    expect(other.createdAt).toBe('2027-03-01T10:00:00.000Z')
    expect(other.activatedAt).toBe('2027-03-01T10:00:00.000Z')
    expect(other.updatedAt > FUTURE).toBe(true)
    await routines.activate(routine.id)
    expect((await db.routines.get(routine.id))?.activatedAt).toBe('2027-03-01T10:00:00.000Z')

    const s = await open()
    expect(s.startedAt).toBe('2027-03-01T10:00:00.000Z')
    expect(s.createdAt).toBe('2027-03-01T10:00:00.000Z')
    expect(s.updatedAt > FUTURE).toBe(true)
    await aSet(s.id)
    // one hour after the last set: it is not forgotten, even if `lastStamp` is years ahead
    vi.setSystemTime(new Date('2027-03-01T11:00:00.000Z'))
    await sessions.finish(s.id, {})
    const done = (await db.sessions.get(s.id))!
    expect(done.finishedAt).toBe('2027-03-01T11:00:00.000Z')
    expect(done.updatedAt > s.updatedAt).toBe(true)
  })

  test('creating and deleting before syncing leaves a single record, delete', async () => {
    await db.outbox.clear()
    const added = await routines.addItem(tree.days[1].id, { block: 'Pecho', name: 'Aperturas', sets: 3, reps: '10', alternatives: [] }, 99)
    const queuedAt = (await db.outbox.get(`routineItems:${added.id}`))!.queuedAt
    await routines.removeItem(added.id)
    const rows = await db.outbox.toArray()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ key: `routineItems:${added.id}`, table: 'routineItems', id: added.id, op: 'delete', queuedAt })
  })

  test('recording again keeps queuedAt, renews the token and unblocks a rejected one', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-03-01T10:00:00.000Z'))
    await routines.setDuration(routine.id, 4)
    const key = `routines:${routine.id}`
    await db.outbox.delete(key)
    await routines.setDuration(routine.id, 5)
    const first = (await db.outbox.get(key))!
    await db.outbox.update(key, { blocked: 'dato inválido' })
    vi.setSystemTime(new Date('2027-03-02T10:00:00.000Z'))
    await routines.setDuration(routine.id, 6)
    const second = (await db.outbox.get(key))!
    expect(first.queuedAt).toBe('2027-03-01T10:00:00.000Z')
    expect(second.queuedAt).toBe(first.queuedAt)
    expect(second.token).not.toBe(first.token)
    expect(second.blocked).toBeUndefined()
  })

  test('nextStamp exceeds every date seen, even if the clock runs behind and the row no longer exists', async () => {
    await db.transaction('rw', db.meta, () => sawStamp(db, FUTURE))
    await db.transaction('rw', db.meta, () => sawStamp(db, '2020-01-01T00:00:00.000Z')) // an older one does not lower it
    expect(await meta.get('lastStamp')).toBe(FUTURE)
    await routines.remove(routine.id)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2025-01-01T00:00:00.000Z'))

    const a = await db.transaction('rw', db.meta, () => nextStamp(db))
    const b = await db.transaction('rw', db.meta, () => nextStamp(db))
    expect(a > FUTURE).toBe(true)
    expect(b > a).toBe(true)
    expect(await meta.get('lastStamp')).toBe(b)
  })

  test('unticking and ticking the same set again uses the same id and leaves a put', async () => {
    const s = await open()
    await db.outbox.clear()
    const first = await aSet(s.id)
    expect(first.id).toBe(setLogId(s.id, item().id, 1))
    expect(first.id).toBe(`${s.id}:${item().id}:1`)
    await sessions.removeSet(first.id)
    const again = await aSet(s.id)
    expect(again.id).toBe(first.id)
    const rows = await db.outbox.toArray()
    expect(rows.map(r => [r.key, r.op])).toEqual([[`setLogs:${first.id}`, 'put']])
    expect(rows[0].updatedAt).toBe(again.updatedAt)
  })

  test('logSet on a set that already exists replaces it, does not duplicate', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-03-01T10:00:00.000Z'))
    const s = await open()
    const first = await aSet(s.id)
    vi.setSystemTime(new Date('2027-03-01T10:05:00.000Z'))
    const second = await sessions.logSet({ sessionId: s.id, itemId: item().id, exerciseName: 'Front Squat', setNumber: 1, weightKg: 70, reps: 3, doneAt: new Date().toISOString() })
    expect(await db.setLogs.toArray()).toEqual([second])
    expect(second).toMatchObject({ id: first.id, createdAt: first.createdAt, exerciseKey: 'front squat', weightKg: 70 })
    expect(second.updatedAt > first.updatedAt).toBe(true)
  })

  test('without itemId each set has its own id', async () => {
    const s = await open()
    const log = { sessionId: s.id, exerciseName: 'Remo', setNumber: 1, reps: 5, doneAt: new Date().toISOString() }
    const a = await sessions.logSet(log)
    const b = await sessions.logSet(log)
    expect(a.id).not.toBe(b.id)
  })

  test('two exercises with the same position stay in a stable order by id', async () => {
    const dayId = tree.days[1].id
    await db.routineItems.where('dayId').equals(dayId).delete()
    const base = { ...item(), dayId, position: 0 }
    await db.routineItems.bulkAdd([{ ...base, id: 'c' }, { ...base, id: 'a' }, { ...base, id: 'b' }])
    expect((await routines.getTree(routine.id))!.days[1].items.map(i => i.id)).toEqual(['a', 'b', 'c'])
    await routines.moveItem('c', 0)
    expect((await routines.getTree(routine.id))!.days[1].items.map(i => i.id)).toEqual(['c', 'a', 'b'])
  })

  test('the cursor key carries the synced tables: adding one downloads everything again', () => {
    expect(CURSOR_KEY).toBe(`syncCursor:${[...SYNCED_TABLES].sort().join()}`)
    expect(CURSOR_KEY).not.toBe('syncCursor')
  })

  test('the server mark changes along with the cursor when a table is added: nobody has to remember', () => {
    expect(SERVER_KEY.slice('serverId'.length)).toBe(CURSOR_KEY.slice('syncCursor'.length))
  })

  test('the cloud keys include lastStamp', () => {
    expect(CLOUD_META_KEYS).toEqual(['cloudConnectedAt', CURSOR_KEY, 'lastSyncAt', 'syncProblem', 'lastStamp', 'serverId', SERVER_KEY])
  })
})

describe('upgrading an already installed database', () => {
  const NAME = 'actualizacion-v1'
  /** The schema already installed on the phone: do not touch. */
  const V1 = {
    routines: 'id, isActive', routineDays: 'id, routineId', routineItems: 'id, dayId',
    sessions: 'id, finishedAt, dayId', setLogs: 'id, sessionId, [exerciseKey+doneAt]', meta: 'key',
  }
  const stamped = (id: string, updatedAt: string) => ({ id, createdAt: '2026-10-01T10:00:00.000Z', updatedAt })
  const DATA: Record<string, object[]> = {
    routines: [{ ...stamped('r1', '2026-10-01T10:00:00.000Z'), name: 'R', formatVersion: 1, isActive: true }],
    routineDays: [{ ...stamped('d1', '2026-10-01T10:00:00.000Z'), routineId: 'r1', position: 0, name: 'Lunes' }],
    routineItems: [{ ...stamped('i1', '2026-10-02T10:00:00.000Z'), dayId: 'd1', position: 0, block: 'F', name: 'Back Squat', sets: 3, reps: '5', alternatives: [] }],
    sessions: [{ ...stamped('s1', '2026-11-05T11:00:00.000Z'), routineId: 'r1', dayId: 'd1', startedAt: '2026-11-05T10:00:00.000Z', overrides: { swaps: {}, joins: [] } }],
    setLogs: [
      { ...stamped('uuid-viejo', '2026-11-05T10:05:00.000Z'), sessionId: 's1', itemId: 'i1', exerciseName: 'Back Squat', exerciseKey: 'back squat', setNumber: 1, doneAt: '2026-11-05T10:05:00.000Z' },
      { ...stamped('otra', '2026-11-05T10:08:00.000Z'), sessionId: 's1', itemId: 'i1', exerciseName: 'Back Squat', exerciseKey: 'back squat', setNumber: 2, doneAt: '2026-11-05T10:08:00.000Z' },
    ],
    meta: [{ key: 'lastBackupAt', value: '2026-11-01T00:00:00.000Z' }],
  }
  /** Those that existed before version 3. */
  const OLD = ['routines', 'routineDays', 'routineItems', 'sessions', 'setLogs'] as const
  /** Those added by 3 and the following ones. */
  const ADDED = ['exerciseMaxes', 'reminders', 'reminderLogs', 'foodEntries', 'customFoods', 'calorieGoals', 'exerciseAliases', 'waterLogs', 'waterGoals', 'dietDays', 'dietNotes', 'foodMarks', 'runs', 'labReports'] as const

  beforeEach(async () => {
    await Dexie.delete(NAME)
    const old = new Dexie(NAME)
    old.version(1).stores(V1)
    await old.open()
    for (const [table, rows] of Object.entries(DATA)) await old.table(table).bulkAdd(rows)
    old.close()
  })

  test('keeps the data and records all the rows', async () => {
    const upgraded = new GymDb(NAME)
    await upgraded.open()
    try {
      expect(upgraded.verno).toBe(12)
      for (const table of OLD) expect(await upgraded.table(table).toArray()).toEqual(expect.arrayContaining(DATA[table]))
      for (const table of OLD) expect(await upgraded.table(table).count()).toBe(DATA[table].length)
      for (const table of ADDED) expect(await upgraded.table(table).count()).toBe(0)
      const outbox: OutboxRow[] = await upgraded.outbox.toArray()
      expect(outbox.map(o => [o.key, o.op, o.updatedAt]).sort()).toEqual(
        OLD.flatMap(t => (DATA[t] as Row[]).map(r => [`${t}:${r.id}`, 'put', r.updatedAt])).sort(),
      )
      expect(new Set(outbox.map(o => o.token)).size).toBe(outbox.length)
      expect(await upgraded.meta.get('lastStamp')).toEqual({ key: 'lastStamp', value: '2026-11-05T11:00:00.000Z' })
      expect(await upgraded.meta.get('lastBackupAt')).toEqual(DATA.meta[0])
      expect(await upgraded.snapshots.count()).toBe(0)
    } finally {
      upgraded.close()
    }
  })

  test('if the upgrade fails, the database stays on version 1 and whole, and it can be retried', async () => {
    // fails halfway: when it has already recorded some tables
    let calls = 0
    const real = crypto.randomUUID.bind(crypto)
    const spy = vi.spyOn(crypto, 'randomUUID').mockImplementation(() => {
      if (++calls === 4) throw new Error('falla en el upgrade')
      return real()
    })
    const broken = new GymDb(NAME)
    await expect(broken.open()).rejects.toThrow('falla en el upgrade')
    broken.close()
    spy.mockRestore()

    const old = new Dexie(NAME)
    await old.open()
    expect(old.verno).toBe(1)
    expect(old.tables.map(t => t.name).sort()).toEqual(Object.keys(V1).sort())
    for (const [table, rows] of Object.entries(DATA)) expect(await old.table(table).count()).toBe(rows.length)
    expect(await old.table('meta').get('lastStamp')).toBeUndefined()
    old.close()

    const retry = new GymDb(NAME)
    await retry.open()
    expect(await retry.outbox.count()).toBe(6)
    retry.close()
  })

  test('from version 1 to the latest no cursor of its own remains: what the old app ignored is requested again', async () => {
    const old = new Dexie(NAME)
    await old.open()
    await old.table('meta').put({ key: 'syncCursor', value: '42' })
    old.close()
    const upgraded = new GymDb(NAME)
    await upgraded.open()
    expect(await upgraded.meta.get(CURSOR_KEY)).toBeUndefined()
    upgraded.close()
  })

  test('from version 2 to the latest it keeps data, meta, pending records and copies', async () => {
    await Dexie.delete(NAME)
    const old = new Dexie(NAME)
    old.version(1).stores(V1)
    old.version(2).stores({ outbox: 'key', snapshots: 'id' })
    await old.open()
    for (const [table, rows] of Object.entries(DATA)) await old.table(table).bulkAdd(rows)
    const pending: OutboxRow[] = [
      {
        key: 'routines:r1', table: 'routines', id: 'r1', op: 'put', updatedAt: '2026-10-01T10:00:00.000Z',
        queuedAt: '2026-10-01T10:00:00.000Z', token: 't', blocked: 'dato inválido',
      },
      {
        key: 'sessions:borrada', table: 'sessions', id: 'borrada', op: 'delete', updatedAt: '2026-10-02T10:00:00.000Z',
        queuedAt: '2026-10-02T10:00:00.000Z', token: 'u',
      },
    ]
    await old.table('outbox').bulkAdd(pending)
    const copy = { id: 'copia', createdAt: '2026-10-01T10:00:00.000Z', json: '{}' }
    await old.table('snapshots').add(copy)
    await old.table('meta').bulkPut([{ key: 'syncCursor', value: '42' }, { key: 'serverId', value: 's' }])
    old.close()

    const upgraded = new GymDb(NAME)
    await upgraded.open()
    try {
      expect(upgraded.verno).toBe(12)
      for (const table of OLD) expect(await upgraded.table(table).count()).toBe(DATA[table].length)
      for (const table of OLD) expect(await upgraded.table(table).toArray()).toEqual(expect.arrayContaining(DATA[table]))
      for (const table of ADDED) expect(await upgraded.table(table).count()).toBe(0)
      expect(await upgraded.outbox.orderBy('key').toArray()).toEqual(pending)
      expect(await upgraded.snapshots.toArray()).toEqual([copy])
      expect((await upgraded.meta.toCollection().primaryKeys()).sort()).toEqual(['lastBackupAt', 'serverId', 'syncCursor'])
    } finally {
      upgraded.close()
    }
  })
})
