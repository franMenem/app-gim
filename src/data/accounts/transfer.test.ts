import { afterEach, describe, expect, test, vi } from 'vitest'
import { exportBackup, importBackup, OpenSessionError } from '../backupService'
import { GymDb } from '../db'
import { createFoodRepo } from '../dexie/food'
import { createMaxRepo } from '../dexie/maxes'
import { createRoutineRepo } from '../dexie/routines'
import { createSessionRepo } from '../dexie/sessions'
import { sampleDraft } from '../testFixtures'
import { SYNCED_TABLES, type SyncedTable } from '../sync/track'
import { normalized } from '../sync/testDevices'
import { validateBackup, type BackupV1 } from '../../domain/backup'
import { cleanGuest } from './boot'
import { copyInto, finishTransfer, offerFor, reserve, restoreReserve, type Reserve } from './transfer'

const ANA = 'ana'
const BETO = 'beto'
type AnyRow = { id: string; updatedAt: string }

let opened: GymDb[] = []
let next = 0

function open(name = `traspaso-${++next}`): GymDb {
  const db = new GymDb(name)
  opened.push(db)
  return db
}
/** Like opening the app again after a cut. */
function reopen(db: GymDb): GymDb {
  db.close()
  return open(db.name)
}

afterEach(async () => {
  vi.useRealTimers()
  for (const db of opened) db.close()
  for (const db of opened) await db.delete()
  opened = []
})

function freezeAt(iso: string) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(iso))
}

/** A routine with a finished session and two sets. */
async function workout(db: GymDb, name = 'Rutina') {
  const routines = createRoutineRepo(db)
  const sessions = createSessionRepo(db)
  const routine = await routines.importDraft(sampleDraft(), name)
  const tree = (await routines.getTree(routine.id))!
  const session = await sessions.start(routine.id, tree.days[0].id)
  const [squat, jump] = tree.days[0].items
  for (const item of [squat, jump]) {
    await sessions.logSet({ sessionId: session.id, itemId: item.id, exerciseName: item.name, setNumber: 1, reps: 5, doneAt: new Date().toISOString() })
  }
  await sessions.finish(session.id, {})
  return { routine, tree, session, routines, sessions }
}

async function rowsOf(db: GymDb): Promise<Record<SyncedTable, AnyRow[]>> {
  const entries = await Promise.all(SYNCED_TABLES.map(async t => [t, normalized(await db.table(t).toArray()) as AnyRow[]] as const))
  return Object.fromEntries(entries) as Record<SyncedTable, AnyRow[]>
}
const keysOf = (tables: Partial<Record<SyncedTable, object[]>>) =>
  SYNCED_TABLES.flatMap(t => ((tables[t] ?? []) as AnyRow[]).map(r => `${t}:${r.id}`)).sort()
const stampsOf = (tables: Partial<Record<SyncedTable, object[]>>) =>
  SYNCED_TABLES.flatMap(t => ((tables[t] ?? []) as AnyRow[]).map(r => [`${t}:${r.id}`, r.updatedAt])).sort()
const reserveOf = async (db: GymDb, accountId: string): Promise<Reserve | undefined> => {
  const row = await db.meta.get(`transfer:${accountId}`)
  return row && (JSON.parse(row.value) as Reserve)
}
const copies = async (db: GymDb) => (await db.snapshots.toArray()).map(s => ({ ...s, backup: JSON.parse(s.json) as BackupV1 }))

async function move(source: GymDb, target: GymDb, accountId = ANA, what: 'own' | 'own+free' = 'own+free', isOwner = false) {
  await reserve(source, accountId, what, isOwner)
  await copyInto(source, target, accountId)
  await finishTransfer(target, accountId, open)
}

/** Makes the last write of the copy fail. */
function breakCopy(target: GymDb) {
  const fail = (_key: unknown, row: { key: string }) => {
    if (row.key === 'transferFrom') throw new Error('sin lugar')
  }
  target.meta.hook('creating', fail)
  target.meta.hook('updating', (_changes, key, row: { key: string }) => fail(key, row))
}

describe('traspaso', () => {
  test('pasa todo con los mismos ids y fechas, lo anota para subir y vacía el origen', async () => {
    const source = open()
    const target = open()
    await workout(source)
    const before = await rowsOf(source)

    await move(source, target)

    expect(await rowsOf(target)).toEqual(before)
    const outbox = await target.outbox.toArray()
    expect(outbox.every(o => o.op === 'put')).toBe(true)
    expect(outbox.map(o => [o.key, o.updatedAt]).sort()).toEqual(stampsOf(before))
    const newest = stampsOf(before).map(([, stamp]) => stamp).sort().reverse()[0]
    expect((await target.meta.get('lastStamp'))!.value >= newest).toBe(true)

    expect(keysOf(await rowsOf(source))).toEqual([])
    expect(await source.outbox.count()).toBe(0)
    expect(await reserveOf(source, ANA)).toBeUndefined()
  })

  test('los RM viajan con lo demás, y la copia de seguridad los incluye', async () => {
    const source = open()
    const target = open()
    await workout(source)
    const saved = await createMaxRepo(source).add({ exerciseName: 'Back Squat', weightKg: 100, source: 'manual' })

    await move(source, target)

    expect(await createMaxRepo(target).list()).toEqual([saved])
    expect(await source.exerciseMaxes.count()).toBe(0)
    expect((await copies(target))[0].backup.exerciseMaxes).toEqual([saved])
  })

  test('los nombres anteriores viajan con lo demás', async () => {
    const source = open()
    const target = open()
    await workout(source)
    const at = '2026-10-19T12:00:00.000Z'
    const alias = { id: 'sentadila', fromName: 'Sentadila', toName: 'Sentadilla', renamedAt: at, createdAt: at, updatedAt: at }
    await source.exerciseAliases.add(alias)

    await move(source, target)

    expect(await target.exerciseAliases.toArray()).toEqual([alias])
    expect(await source.exerciseAliases.count()).toBe(0)
    expect((await copies(target))[0].backup.exerciseAliases).toEqual([alias])
  })

  test('las horas y los movimientos viajan con su aviso, también los cargados después de reservar', async () => {
    const source = open()
    const target = open()
    await workout(source)
    const at = '2026-10-19T12:00:00.000Z'
    const stamp = { createdAt: at, updatedAt: at }
    const reminder = { id: 'a1', ...stamp, name: 'Zinc', timeOfDay: '09:00', days: [1], isActive: true }
    const plan = { id: 'a1', ...stamp, mainSlot: '', mainTime: '09:00', moreTimes: [{ slot: 'b', time: '21:00' }], unit: 'g', dose: 5, warnDays: 3 }
    const event = { id: 'a1:e1', ...stamp, reminderId: 'a1', kind: 'count' as const, amount: 300, unit: 'g', day: '2026-10-19', happenedAt: at }
    await source.reminders.add(reminder)
    await reserve(source, ANA, 'own+free')
    await source.reminderPlans.add(plan)
    await source.stockEvents.add(event)

    expect((await offerFor(source, BETO)).free).toBeNull()
    await move(source, target)

    expect(await target.reminderPlans.toArray()).toEqual([plan])
    expect(await target.stockEvents.toArray()).toEqual([event])
    expect(await source.reminderPlans.count()).toBe(0)
    expect(await source.stockEvents.count()).toBe(0)
    expect((await copies(target))[0].backup.reminderPlans).toEqual([plan])
    expect((await copies(target))[0].backup.stockEvents).toEqual([event])
  })

  test('una base que solo tiene agua pasa entera', async () => {
    const source = open()
    const target = open()
    const at = '2026-10-19T12:00:00.000Z'
    const glass = { id: 'w1', day: '2026-10-19', ml: 250, createdAt: at, updatedAt: at }
    const sizes = { id: '0001-01-01', day: '0001-01-01', glassMl: 300, bottleMl: 750, createdAt: at, updatedAt: at }
    await source.waterLogs.add(glass)
    await source.waterGoals.add(sizes)

    await move(source, target)

    expect(await target.waterLogs.toArray()).toEqual([glass])
    expect(await target.waterGoals.toArray()).toEqual([sizes])
    expect(await source.waterLogs.count() + await source.waterGoals.count()).toBe(0)
    expect((await copies(target))[0].backup).toMatchObject({ waterLogs: [glass], waterGoals: [sizes] })
  })

  test('pasa al menos una fila de cada tabla sincronizada y el origen queda vacío', async () => {
    const source = open()
    const target = open()
    await workout(source)
    const at = '2026-10-19T12:00:00.000Z'
    const stamp = { createdAt: at, updatedAt: at }
    const day = '2026-10-19'
    await source.exerciseMaxes.add({ id: 'm1', ...stamp, exerciseName: 'Remo', exerciseKey: 'remo', weightKg: 40, source: 'manual', setAt: at })
    await source.reminders.add({ id: 'a1', ...stamp, name: 'Zinc', timeOfDay: '09:00', days: [1], isActive: true })
    await source.reminderLogs.add({ id: `a1:${day}`, ...stamp, reminderId: 'a1', name: 'Zinc', day, takenAt: at })
    await source.reminderPlans.add({ id: 'a1', ...stamp, mainSlot: '', mainTime: '09:00', moreTimes: [{ slot: 'b', time: '21:00' }] })
    await source.stockEvents.add({ id: 'a1:e1', ...stamp, reminderId: 'a1', kind: 'count', amount: 30, unit: 'g', day, happenedAt: at })
    await source.foodEntries.add({ id: 'f1', ...stamp, day, meal: 'lunch', foodId: 'arroz', name: 'Arroz', grams: 100, kcalPer100: 130, measure: 'g' })
    await source.customFoods.add({ id: 'c1', ...stamp, name: 'Barrita', basis: 'hundred', kcal: 400, measure: 'g' })
    await source.calorieGoals.add({ id: day, ...stamp, day, kcal: 2200 })
    await source.dietDays.add({ id: 'd1', ...stamp, name: 'Mi dieta', position: 0, weekdays: [], meals: { lunch: [{ id: 'o', items: [{ id: 'i', name: 'Fruta' }] }] } })
    await source.dietNotes.add({ id: 'pautas', ...stamp, text: 'De base: verduras.' })
    await source.foodMarks.add({ id: 'k1', ...stamp, day, meal: 'lunch', name: 'Fruta', itemId: 'i' })
    await source.exerciseAliases.add({ id: 'sentadila', ...stamp, fromName: 'Sentadila', toName: 'Sentadilla', renamedAt: at })
    await source.waterLogs.add({ id: 'w1', ...stamp, day, ml: 250 })
    await source.waterGoals.add({ id: day, ...stamp, day, ml: 2000 })
    await source.runs.add({ id: 'c1', ...stamp, day, name: 'Ronda lunar', distanceMeters: 1000 })
    await source.injuries.add({ id: 'x1', ...stamp, name: 'Hombro', isActive: true })
    await source.bodyWeights.add({ id: day, ...stamp, day, kg: 80 })
    await source.bodyweightExercises.add({ id: 'dominadas', ...stamp, exerciseName: 'Dominadas' })
    await source.labReports.add({ id: 'lab1', ...stamp, day, source: 'manual', results: [{ id: 'r', name: 'Glucosa', sample: 'sangre', valueText: '90' }] })
    const before = await rowsOf(source)
    for (const table of SYNCED_TABLES) expect(before[table].length, table).toBeGreaterThan(0)

    await move(source, target, ANA, 'own+free', true) // lab reports only go to the owner

    expect(await rowsOf(target)).toEqual(before)
    expect(keysOf(await rowsOf(source))).toEqual([])
  })

  test('una base que solo tiene comida pasa entera, con su copia de seguridad', async () => {
    const source = open()
    const target = open()
    const repo = createFoodRepo(source)
    const entry = await repo.addEntry({ foodId: 'arroz', name: 'Arroz', grams: 100, kcalPer100: 130, measure: 'g', day: '2026-12-28', meal: 'lunch' })
    const own = await repo.saveCustomFood({ name: 'Barrita', basis: 'hundred', kcal: 400, measure: 'g' })
    await repo.setGoal('2026-12-28', 2200)
    const goals = await repo.goals()

    await move(source, target)

    const moved = createFoodRepo(target)
    expect(await moved.entry(entry.id)).toEqual(entry)
    expect(await moved.customFoods()).toEqual([own])
    expect(await moved.goals()).toEqual(goals)
    expect((await target.outbox.toArray()).map(o => o.key).sort()).toEqual(
      ['calorieGoals:2026-12-28', `customFoods:${own.id}`, `foodEntries:${entry.id}`])
    expect(await source.foodEntries.count() + await source.customFoods.count() + await source.calorieGoals.count()).toBe(0)
    const [copy] = await copies(target)
    expect(copy.backup).toMatchObject({ foodEntries: [entry], customFoods: [own], calorieGoals: goals })
  })

  test('sin reserva no hace nada', async () => {
    const source = open()
    const target = open()
    await workout(source)
    await reserve(source, ANA, 'own')
    expect(await reserveOf(source, ANA)).toBeUndefined()
    await copyInto(source, target, ANA)
    await finishTransfer(target, ANA, open)
    expect(keysOf(await rowsOf(target))).toEqual([])
    expect(await target.meta.count()).toBe(0)
    expect(await target.snapshots.count()).toBe(0)
    expect(await source.routines.count()).toBe(1)
  })

  test('la copia de seguridad tiene las filas traspasadas, se puede restaurar y hay una por tanda', async () => {
    const source = open()
    const target = open()
    await workout(source)
    const before = await rowsOf(source)

    await reserve(source, ANA, 'own+free')
    await copyInto(source, target, ANA)
    await copyInto(source, target, ANA) // repeated: does not add another copy
    await finishTransfer(target, ANA, open)

    const [copy, ...rest] = await copies(target)
    expect(rest).toEqual([])
    expect(copy.id).toMatch(/^traspaso:/)
    expect(copy.createdAt).toBe(copy.backup.exportedAt)
    expect(stampsOf(copy.backup)).toEqual(stampsOf(before))
    const valid = validateBackup(copy.backup)
    if (!valid.ok) throw new Error(valid.message)
    const other = open()
    await importBackup(valid.backup, other)
    expect(await rowsOf(other)).toEqual(before)

    await workout(source, 'Otra')
    await move(source, target)
    expect(await target.snapshots.count()).toBe(2)
  })

  test('la copia de una cuenta no tiene ninguna fila reservada para otra', async () => {
    const source = open()
    const beto = open()
    await workout(source, 'De Ana')
    await reserve(source, ANA, 'own+free')
    const ofAna = keysOf(await rowsOf(source))
    await workout(source, 'De Beto')

    await move(source, beto, BETO)

    const [copy] = await copies(beto)
    expect(keysOf(copy.backup).filter(k => ofAna.includes(k))).toEqual([])
    expect(keysOf(await rowsOf(beto)).filter(k => ofAna.includes(k))).toEqual([])
    // what is Ana's is still in the source: the new routine deactivated hers, but it is still reserved
    expect(keysOf(await rowsOf(source))).toEqual(ofAna)
  })

  test.each(['después de reservar', 'después de copiar', 'después de vaciar'])('cortado %s y repetido: nada falta ni se repite', async cut => {
    let source = open()
    let target = open()
    await workout(source)
    const before = await rowsOf(source)

    await reserve(source, ANA, 'own+free')
    if (cut !== 'después de reservar') await copyInto(source, target, ANA)
    if (cut === 'después de vaciar') await finishTransfer(target, ANA, open)

    source = reopen(source)
    target = reopen(target)
    const done = cut === 'después de vaciar'
    expect(await offerFor(source, ANA)).toEqual({ reserved: !done, free: null })
    expect(await offerFor(source, BETO)).toEqual({ reserved: false, free: null })
    await move(source, target, ANA, 'own')

    expect(await rowsOf(target)).toEqual(before)
    expect((await target.outbox.toCollection().primaryKeys()).sort()).toEqual(keysOf(before))
    expect(keysOf(await rowsOf(source))).toEqual([])
    expect(await source.meta.where('key').startsWith('transfer:').count()).toBe(0)
    expect(await target.snapshots.count()).toBe(1)
  })

  test('lo reservado para una cuenta no se le ofrece a otra; lo cargado después, sí', async () => {
    const source = open()
    await workout(source)
    expect(await offerFor(source, ANA)).toEqual({ reserved: false, free: { routines: 1, sessions: 1, sets: 2 } })
    await reserve(source, ANA, 'own+free')
    expect(await offerFor(source, ANA)).toEqual({ reserved: true, free: null })
    expect(await offerFor(source, BETO)).toEqual({ reserved: false, free: null })

    await workout(source, 'Después')
    const free = { routines: 1, sessions: 1, sets: 2 }
    expect(await offerFor(source, BETO)).toEqual({ reserved: false, free })
    expect(await offerFor(source, ANA)).toEqual({ reserved: true, free })
  })

  test('la reserva sobrevive a restaurar un respaldo y a cleanGuest', async () => {
    const source = open()
    const empty = await exportBackup(source)
    await workout(source)
    const full = await exportBackup(source)
    await reserve(source, ANA, 'own+free')
    const kept = await reserveOf(source, ANA)

    await importBackup(empty, source) // the reserved rows are gone
    await cleanGuest(source)
    expect(await reserveOf(source, ANA)).toEqual(kept)

    // they reappear: they are still Ana's
    await importBackup(full, source)
    expect(await offerFor(source, BETO)).toEqual({ reserved: false, free: null })
  })

  test('las filas que ya no están siguen en la reserva y el `at` cambia solo si cambian las filas o sus fechas', async () => {
    freezeAt('2026-10-20T10:00:00.000Z') // everything falls in the same millisecond
    const source = open()
    const { sessions, session } = await workout(source)
    expect(await reserve(source, ANA, 'own+free')).toBeUndefined()
    const first = (await reserveOf(source, ANA))!

    expect(await reserve(source, ANA, 'own+free')).toEqual(first)
    expect(await reserveOf(source, ANA)).toEqual(first)

    const log = (await sessions.logsForSession(session.id))[0]
    await sessions.removeSet(log.id)
    await reserve(source, ANA, 'own')
    expect(await reserveOf(source, ANA)).toEqual(first)

    await sessions.updateSet((await sessions.logsForSession(session.id))[0])
    await reserve(source, ANA, 'own')
    const second = (await reserveOf(source, ANA))!
    expect(second.at).not.toBe(first.at)
    expect(second.rows).toHaveLength(first.rows.length)
    expect(second.rows.map(([t, id]) => `${t}:${id}`)).toContain(`setLogs:${log.id}`)

    await workout(source, 'Otra')
    await reserve(source, ANA, 'own+free')
    const third = (await reserveOf(source, ANA))!
    expect(third.at).not.toBe(second.at)
    expect(third.rows.length).toBeGreaterThan(second.rows.length)

    // going back to the previous one and adding again does not repeat an already used `at`
    await restoreReserve(source, ANA, second)
    await reserve(source, ANA, 'own+free')
    expect([first.at, second.at, third.at]).not.toContain((await reserveOf(source, ANA))!.at)
  })

  test('corte después de copiar, filas nuevas y "sí": pasan las dos tandas y en el origen no queda ninguna', async () => {
    let source = open()
    const target = open()
    await workout(source, 'Primera')
    await reserve(source, ANA, 'own+free')
    await copyInto(source, target, ANA)

    source = reopen(source)
    await workout(source, 'Segunda') // deactivates the first one in the source
    const before = await rowsOf(source)
    await move(source, target)

    const after = await rowsOf(target)
    for (const table of SYNCED_TABLES) expect(after[table], table).toEqual(before[table])
    expect(keysOf(await rowsOf(source))).toEqual([])
    expect(await source.outbox.count()).toBe(0)
    expect(await target.snapshots.count()).toBe(2)
  })

  test('si falla una copia, la reserva vuelve a la anterior: lo ya copiado sigue sin ofrecerse a otra cuenta', async () => {
    const source = open()
    const target = open()
    await workout(source)
    await reserve(source, ANA, 'own+free')
    await copyInto(source, target, ANA)
    const first = await reserveOf(source, ANA)

    await workout(source, 'Segunda')
    const previous = await reserve(source, ANA, 'own+free')
    expect(previous).toEqual(first)
    breakCopy(target)
    await expect(copyInto(source, target, ANA)).rejects.toThrow('sin lugar')
    await restoreReserve(source, ANA, previous)

    expect(await reserveOf(source, ANA)).toEqual(first)
    expect((await offerFor(source, BETO)).free).toEqual({ routines: 1, sessions: 1, sets: 2 })

    await restoreReserve(source, ANA, undefined)
    expect(await reserveOf(source, ANA)).toBeUndefined()
  })

  test('una fila cambiada en el origen después de copiar no se borra', async () => {
    const source = open()
    const target = open()
    const { routine, routines } = await workout(source)
    await reserve(source, ANA, 'own+free')
    await copyInto(source, target, ANA)
    await routines.setDuration(routine.id, 8)

    await finishTransfer(target, ANA, open)

    expect(keysOf(await rowsOf(source))).toEqual([`routines:${routine.id}`])
    expect((await source.outbox.toCollection().primaryKeys())).toEqual([`routines:${routine.id}`])
    expect(await reserveOf(source, ANA)).toBeUndefined()
  })

  test('una fila cambiada entre reservar y copiar queda en el origen, y al destino llega la versión nueva', async () => {
    const source = open()
    const target = open()
    const { routine, routines } = await workout(source)
    await reserve(source, ANA, 'own+free')
    await routines.setDuration(routine.id, 8)

    await copyInto(source, target, ANA)
    await finishTransfer(target, ANA, open)

    expect((await target.routines.get(routine.id))!.durationWeeks).toBe(8)
    expect(keysOf(await rowsOf(source))).toEqual([`routines:${routine.id}`])
  })

  test('si falla copyInto el destino queda como estaba', async () => {
    const source = open()
    const target = open()
    await workout(source, 'Del teléfono')
    await workout(target, 'De la cuenta')
    const before = { rows: await rowsOf(target), outbox: await target.outbox.toArray(), meta: await target.meta.toArray() }
    await reserve(source, ANA, 'own+free')
    breakCopy(target)

    await expect(copyInto(source, target, ANA)).rejects.toThrow('sin lugar')

    expect({ rows: await rowsOf(target), outbox: await target.outbox.toArray(), meta: await target.meta.toArray() }).toEqual(before)
    expect(await target.snapshots.count()).toBe(0)
  })

  test('con sesión abierta lanza OpenSessionError y no anota nada', async () => {
    const source = open()
    const { routine, tree, sessions } = await workout(source)
    await sessions.start(routine.id, tree.days[1].id)
    const meta = await source.meta.toArray()
    await expect(reserve(source, ANA, 'own+free')).rejects.toBeInstanceOf(OpenSessionError)
    expect(await source.meta.toArray()).toEqual(meta)
  })
})

type Seeded = Awaited<ReturnType<typeof workout>>

/** Things entered later on top of already reserved rows. Each one returns the new rows. */
const HANGING: Array<[string, (db: GymDb, seeded: Seeded) => Promise<string[]>]> = [
  ['un ejercicio en un día', async (_db, { routines, tree }) => {
    const item = await routines.addItem(tree.days[0].id, sampleDraft().days[1].items[0], 0)
    return [`routineItems:${item.id}`]
  }],
  ['un día con sus ejercicios', async (db, { routines, tree }) => {
    const day = { ...(await db.routineDays.get(tree.days[0].id))!, id: 'dia-nuevo', position: 2 }
    await db.routineDays.add(day)
    const item = await routines.addItem(day.id, sampleDraft().days[1].items[0], 0)
    return [`routineDays:${day.id}`, `routineItems:${item.id}`]
  }],
  ['una serie en una sesión', async (_db, { sessions, session }) => {
    const log = await sessions.logSet({ sessionId: session.id, exerciseName: 'Remo', setNumber: 1, reps: 8, doneAt: new Date().toISOString() })
    return [`setLogs:${log.id}`]
  }],
]

describe.each(HANGING)('cargado después sobre algo reservado: %s', (_case, add) => {
  test('es de la misma reserva: no se pregunta y pasa con ella, también sin sumar lo libre', async () => {
    const source = open()
    const target = open()
    const seeded = await workout(source)
    await reserve(source, ANA, 'own+free')
    await copyInto(source, target, ANA) // cut here
    const added = await add(source, seeded)
    const before = await rowsOf(source)

    expect(await offerFor(source, ANA)).toEqual({ reserved: true, free: null })
    await move(source, target, ANA, 'own')

    expect(keysOf(await rowsOf(target))).toEqual(expect.arrayContaining(added))
    const after = await rowsOf(target)
    for (const table of SYNCED_TABLES) expect(after[table], table).toEqual(before[table])
    expect(keysOf(await rowsOf(source))).toEqual([])
  })

  test('otra cuenta no lo ve ni se lo lleva', async () => {
    const source = open()
    const beto = open()
    const seeded = await workout(source, 'De Ana')
    await reserve(source, ANA, 'own+free')
    const added = await add(source, seeded)

    expect(await offerFor(source, BETO)).toEqual({ reserved: false, free: null })
    await workout(source, 'De Beto')
    await move(source, beto, BETO)

    expect(keysOf(await rowsOf(beto)).filter(k => added.includes(k))).toEqual([])
    expect(keysOf(await rowsOf(source))).toEqual(expect.arrayContaining(added))
  })
})

test('las horas y la cuenta cargadas sobre un aviso reservado son de su cuenta: otra no se las lleva', async () => {
  const source = open()
  const beto = open()
  const at = '2026-10-19T12:00:00.000Z'
  const stamp = { createdAt: at, updatedAt: at }
  await source.reminders.add({ id: 'a1', ...stamp, name: 'Zinc', timeOfDay: '09:00', days: [1], isActive: true })
  await reserve(source, ANA, 'own+free')
  await source.reminderPlans.add({ id: 'a1', ...stamp, mainSlot: '', mainTime: '09:00', moreTimes: [{ slot: 'b', time: '21:00' }], unit: 'g', dose: 5, warnDays: 3 })
  await source.stockEvents.add({ id: 'a1:e1', ...stamp, reminderId: 'a1', kind: 'count', amount: 30, unit: 'g', day: '2026-10-19', happenedAt: at })

  await workout(source, 'De Beto')
  await move(source, beto, BETO)

  expect(await beto.reminderPlans.count()).toBe(0)
  expect(await beto.stockEvents.count()).toBe(0)
  expect(await source.reminderPlans.count()).toBe(1)
  expect(await source.stockEvents.count()).toBe(1)
})

test('una sesión nueva sobre una rutina reservada no cuelga de ella: se pregunta como siempre', async () => {
  const source = open()
  const { routine, tree, sessions } = await workout(source)
  await reserve(source, ANA, 'own+free')
  const session = await sessions.start(routine.id, tree.days[0].id)
  await sessions.logSet({ sessionId: session.id, exerciseName: 'Remo', setNumber: 1, reps: 8, doneAt: new Date().toISOString() })
  await sessions.finish(session.id, {})

  expect(await offerFor(source, BETO)).toEqual({ reserved: false, free: { routines: 0, sessions: 1, sets: 1 } })
  await reserve(source, ANA, 'own')
  expect((await reserveOf(source, ANA))!.rows.map(([, id]) => id)).not.toContain(session.id)
})

describe('terminar al arrancar', () => {
  test('cortado después de copiar y con la cuenta activa: vacía el origen y olvida de dónde vino', async () => {
    const source = open()
    let target = open()
    await workout(source)
    const before = await rowsOf(source)
    await reserve(source, ANA, 'own+free')
    await copyInto(source, target, ANA)

    target = reopen(target)
    await finishTransfer(target, ANA, open)

    expect(keysOf(await rowsOf(source))).toEqual([])
    expect(await reserveOf(source, ANA)).toBeUndefined()
    expect(await rowsOf(target)).toEqual(before)
    expect(await target.meta.get('transferFrom')).toBeUndefined()
  })

  test('copiar, sumar filas a la reserva y cortar antes de copiarlas: terminar el primer traspaso no borra nada del origen', async () => {
    const source = open()
    const target = open()
    await workout(source)
    await reserve(source, ANA, 'own+free')
    await copyInto(source, target, ANA)
    await workout(source, 'Segunda')
    await reserve(source, ANA, 'own+free')
    const before = { rows: await rowsOf(source), reserve: await reserveOf(source, ANA) }

    await finishTransfer(target, ANA, open)

    expect({ rows: await rowsOf(source), reserve: await reserveOf(source, ANA) }).toEqual(before)
  })

  test('sin nada pendiente no abre nada; ya vaciado el origen, solo olvida la marca', async () => {
    const source = open()
    const target = open()
    const never = vi.fn(open)
    await finishTransfer(target, ANA, never)
    expect(never).not.toHaveBeenCalled()

    await workout(source)
    await move(source, target)
    await finishTransfer(target, ANA, open)
    expect(await target.meta.get('transferFrom')).toBeUndefined()
  })

  test('la marca sobrevive a restaurar un respaldo en la cuenta', async () => {
    const source = open()
    const target = open()
    await workout(source)
    await reserve(source, ANA, 'own+free')
    await copyInto(source, target, ANA)
    await importBackup(await exportBackup(open()), target)
    await finishTransfer(target, ANA, open)
    expect(keysOf(await rowsOf(source))).toEqual([])
  })
})

describe('conflictos en el destino', () => {
  test.each([
    ['más nuevo le gana a la fila traspasada', '2030-01-01T00:00:00.000Z', false],
    ['más viejo pierde', '2020-01-01T00:00:00.000Z', true],
    ['de la misma fecha le gana', undefined, false],
  ])('un borrado del destino sin subir y %s', async (_case, deletedAt, written) => {
    const source = open()
    const target = open()
    const { routine } = await workout(source)
    const key = `routines:${routine.id}`
    const stamp = deletedAt ?? (await source.routines.get(routine.id))!.updatedAt
    const deletion = { key, table: 'routines' as const, id: routine.id, op: 'delete' as const, updatedAt: stamp, queuedAt: stamp, token: 't' }
    await target.outbox.put(deletion)

    await move(source, target)

    expect((await target.routines.get(routine.id)) !== undefined).toBe(written)
    expect((await target.outbox.get(key))!.op).toBe(written ? 'put' : 'delete')
    if (!written) expect(await target.outbox.get(key)).toEqual(deletion)
  })

  test('con dos rutinas activas queda la última activada; ids iguales, el más nuevo', async () => {
    const source = open()
    const target = open()
    freezeAt('2026-10-01T10:00:00.000Z')
    const older = await workout(source, 'Vieja')
    freezeAt('2026-10-02T10:00:00.000Z')
    const newer = await workout(target, 'Nueva')
    // a row that is already in the destination, with a newer version here, and another one newer there
    const [first, second] = older.tree.days
    await target.routineDays.bulkPut([
      { ...(await source.routineDays.get(first.id))!, name: 'Vieja en la cuenta', updatedAt: '2020-01-01T00:00:00.000Z' },
      { ...(await source.routineDays.get(second.id))!, name: 'Nueva en la cuenta', updatedAt: '2030-01-01T00:00:00.000Z' },
    ])
    await target.outbox.clear()

    await move(source, target)

    expect((await target.routineDays.get(first.id))!.name).toBe(first.name)
    expect((await target.routineDays.get(second.id))!.name).toBe('Nueva en la cuenta')
    expect(await target.outbox.get(`routineDays:${second.id}`)).toBeUndefined() // what is not written is not recorded
    expect((await target.routines.filter(r => r.isActive).toArray()).map(r => r.id)).toEqual([newer.routine.id])
    // deactivating the one that arrived is also recorded, with its new date
    const turnedOff = (await target.routines.get(older.routine.id))!
    expect((await target.outbox.get(`routines:${older.routine.id}`))!.updatedAt).toBe(turnedOff.updatedAt)
  })

  test('dos sesiones abiertas en el destino quedan en una, y el cierre queda anotado', async () => {
    const source = open()
    const target = open()
    await workout(source)
    const { routine, tree, sessions } = await workout(target)
    freezeAt('2026-10-01T10:00:00.000Z')
    const first = await sessions.start(routine.id, tree.days[0].id)
    freezeAt('2026-10-02T10:00:00.000Z')
    await target.sessions.add({ ...first, id: 'otra', startedAt: new Date().toISOString() })
    await target.outbox.clear()

    await move(source, target)

    expect((await target.sessions.filter(s => !s.finishedAt).primaryKeys())).toEqual(['otra'])
    expect((await target.outbox.get(`sessions:${first.id}`))!.op).toBe('put')
  })

  test('con el reloj atrasado, editar una fila traspasada le gana', async () => {
    const source = open()
    const target = open()
    freezeAt('2030-01-01T00:00:00.000Z')
    const { routine } = await workout(source)
    const stamp = (await source.routines.get(routine.id))!.updatedAt
    freezeAt('2026-10-01T00:00:00.000Z')
    await move(source, target)

    await createRoutineRepo(target).setDuration(routine.id, 4)

    expect((await target.routines.get(routine.id))!.updatedAt > stamp).toBe(true)
  })
})

test('6.000 series pasan en menos de 5 s', async () => {
  const source = open()
  const target = open()
  const stamp = '2026-10-20T10:00:00.000Z'
  await source.sessions.bulkAdd(Array.from({ length: 300 }, (_, i) => ({
    id: `s${i}`, routineId: 'r', dayId: 'd', startedAt: stamp, finishedAt: stamp, createdAt: stamp, updatedAt: stamp, overrides: { swaps: {}, joins: [] },
  })))
  await source.setLogs.bulkAdd(Array.from({ length: 6000 }, (_, i) => ({
    id: `l${i}`, sessionId: `s${i % 300}`, exerciseName: 'Remo', exerciseKey: 'remo', setNumber: i, reps: 5, doneAt: stamp, createdAt: stamp, updatedAt: stamp,
  })))

  const start = performance.now()
  await offerFor(source, ANA)
  await move(source, target)
  expect(performance.now() - start).toBeLessThan(5000)

  expect(await target.setLogs.count()).toBe(6000)
  expect(await source.setLogs.count()).toBe(0)
}, 30_000)

describe('un teléfono que solo tiene cosas de la dieta', () => {
  const ROW = { id: 'x', createdAt: '2026-10-01T10:00:00.000Z', updatedAt: '2026-10-01T10:00:00.000Z' }

  test.each([
    ['la dieta', 'dietDays', { ...ROW, name: 'Mi dieta', position: 0, weekdays: [], meals: { lunch: [{ id: 'o', items: [{ id: 'i', name: 'Fruta' }] }] } }, { diet: true }],
    ['las pautas', 'dietNotes', { ...ROW, text: 'De base: verduras.' }, { diet: true }],
    ['lo anotado sin cantidad', 'foodMarks', { ...ROW, day: '2026-10-01', meal: 'lunch', name: 'Fruta', itemId: 'i' }, { marks: 1 }],
  ] as const)('con solo %s se ofrece sumarlo', async (_name, table, row, extra) => {
    const source = open()
    await source.table(table).add(row)
    expect(await offerFor(source, ANA)).toEqual({ reserved: false, free: { routines: 0, sessions: 0, sets: 0, ...extra } })
  })

  test.each([
    ['una dieta sin alimentos', 'dietDays', { ...ROW, name: 'Mi dieta', position: 0, weekdays: [1], meals: {} }],
    ['unas pautas vacías', 'dietNotes', { ...ROW, text: '  \n' }],
  ] as const)('con solo %s no hay nada que ofrecer', async (_name, table, row) => {
    const source = open()
    await source.table(table).add(row)
    expect(await offerFor(source, ANA)).toEqual({ reserved: false, free: null })
  })
})

describe('las carreras', () => {
  const row = { id: 'c1', day: '2026-12-28', name: 'Ronda lunar', distanceMeters: 1000, createdAt: '2026-12-28T10:00:00.000Z', updatedAt: '2026-12-28T10:00:00.000Z' }

  test('con solo carreras se ofrece sumarlas, y se traspasan', async () => {
    const source = open()
    const target = open()
    await source.runs.add(row)
    expect(await offerFor(source, ANA)).toEqual({ reserved: false, free: { routines: 0, sessions: 0, sets: 0, runs: 1 } })

    await move(source, target)

    expect(await target.runs.toArray()).toEqual([row])
    expect((await target.outbox.toArray()).map((o) => o.key)).toEqual(['runs:c1'])
    expect(await source.runs.count()).toBe(0)
  })
})
