import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { db } from '../db'
import { createRepos } from '../createRepos'
import { sampleDraft } from '../testFixtures'
import { OpenSessionError } from '../backupService'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const { routines, sessions, history } = createRepos()

beforeEach(async () => {
  await db.delete()
  await db.open()
})
afterEach(() => vi.useRealTimers())

function freezeAt(iso: string) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(iso))
}

describe('RoutineRepo', () => {
  test('importDraft saves days and items in order, with ids and dates, and leaves a single active routine', async () => {
    freezeAt('2026-10-20T10:00:00.000Z')
    const first = await routines.importDraft(sampleDraft(), 'Rutina 5 días', 6)

    expect(first).toMatchObject({
      name: 'Rutina 5 días', formatVersion: 1, durationWeeks: 6, isActive: true,
      activatedAt: '2026-10-20T10:00:00.000Z', createdAt: '2026-10-20T10:00:00.000Z', updatedAt: '2026-10-20T10:00:00.000Z',
    })
    expect(first.id).toMatch(UUID)

    const tree = await routines.getTree(first.id)
    expect(tree?.routine).toEqual(first)
    expect(tree?.days.map(d => [d.name, d.position])).toEqual([['Lunes', 0], ['Martes', 1]])
    expect(tree?.days[0]).toMatchObject({ routineId: first.id, title: 'Gym A', notice: 'Calentá 10 minutos antes de empezar.' })
    expect(tree?.days[0].items.map(i => [i.name, i.position])).toEqual([['Back Squat', 0], ['Box Jump', 1], ['Press Militar', 2]])
    expect(tree?.days[1].items.map(i => [i.name, i.position])).toEqual([['Press Banca', 0], ['Plancha', 1]])
    const squat = tree!.days[0].items[0]
    expect(squat).toMatchObject({
      dayId: tree!.days[0].id, block: 'Fuerza', sets: 4, reps: '5', tempo: '30X0', targetLoad: '75 kg', restSeconds: 20,
      groupKey: 'A', notes: 'Profundidad completa', createdAt: '2026-10-20T10:00:00.000Z', updatedAt: '2026-10-20T10:00:00.000Z',
      alternatives: [{ name: 'Front Squat', note: 'si la espalda molesta' }, { name: 'Goblet Squat' }],
    })
    const ids = [tree!.routine.id, ...tree!.days.map(d => d.id), ...tree!.days.flatMap(d => d.items.map(i => i.id))]
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(id => UUID.test(id))).toBe(true)

    freezeAt('2026-10-21T10:00:00.000Z')
    const second = await routines.importDraft(sampleDraft(), 'Otra')
    const all = await routines.list()
    expect(all).toHaveLength(2)
    expect(all.filter(r => r.isActive).map(r => r.id)).toEqual([second.id])
    expect((await routines.getActiveTree())?.routine.id).toBe(second.id)
    expect(second.durationWeeks).toBeUndefined()
    expect((await routines.getTree(first.id))?.routine.isActive).toBe(false)
  })

  test('countDays counts the days of each routine', async () => {
    expect(await routines.countDays()).toEqual({})
    const a = await routines.importDraft(sampleDraft(), 'A')
    const b = await routines.importDraft({ days: [{ name: 'Viernes', items: [] }] }, 'B')
    expect(await routines.countDays()).toEqual({ [a.id]: 2, [b.id]: 1 })
  })

  test('getActiveTree and getTree return undefined if it does not exist', async () => {
    expect(await routines.getActiveTree()).toBeUndefined()
    expect(await routines.getTree('no-existe')).toBeUndefined()
  })

  test('activate deactivates the previous one and renews activatedAt', async () => {
    freezeAt('2026-10-20T10:00:00.000Z')
    const a = await routines.importDraft(sampleDraft(), 'A')
    freezeAt('2026-10-21T10:00:00.000Z')
    const b = await routines.importDraft(sampleDraft(), 'B')
    freezeAt('2026-10-22T10:00:00.000Z')
    await routines.activate(a.id)

    const all = await routines.list()
    expect(all.filter(r => r.isActive).map(r => r.id)).toEqual([a.id])
    expect((await routines.getTree(a.id))?.routine).toMatchObject({ isActive: true, activatedAt: '2026-10-22T10:00:00.000Z', updatedAt: '2026-10-22T10:00:00.000Z' })
    expect((await routines.getTree(b.id))?.routine).toMatchObject({ isActive: false, updatedAt: '2026-10-22T10:00:00.000Z' })
  })

  test('activate on the routine that is already active does not restart its week', async () => {
    freezeAt('2026-10-20T10:00:00.000Z')
    const a = await routines.importDraft(sampleDraft(), 'A')
    freezeAt('2026-10-25T10:00:00.000Z')
    await routines.activate(a.id)
    expect((await routines.getActiveTree())?.routine.activatedAt).toBe('2026-10-20T10:00:00.000Z')
  })

  test('activate with a nonexistent routine fails and does not change the active one', async () => {
    const a = await routines.importDraft(sampleDraft(), 'A')
    await expect(routines.activate('no-existe')).rejects.toThrow('La rutina no existe')
    expect((await routines.getActiveTree())?.routine.id).toBe(a.id)
  })

  test('setWeek saves the week and, only if passed, the cutoff', async () => {
    freezeAt('2026-10-20T10:00:00.000Z')
    const r = await routines.importDraft(sampleDraft(), 'A', 6)

    freezeAt('2026-10-28T10:00:00.000Z')
    await routines.setWeek(r.id, 2)
    const changed = (await routines.getTree(r.id))!.routine
    expect(changed).toMatchObject({ currentWeek: 2, updatedAt: '2026-10-28T10:00:00.000Z' })
    expect('weekCutAt' in changed).toBe(false)

    await routines.setWeek(r.id, 2, '2026-10-27T10:00:00.000Z')
    expect((await routines.getTree(r.id))?.routine).toMatchObject({ currentWeek: 2, weekCutAt: '2026-10-27T10:00:00.000Z' })
    await routines.setWeek(r.id, 3)
    expect((await routines.getTree(r.id))?.routine).toMatchObject({ currentWeek: 3, weekCutAt: '2026-10-27T10:00:00.000Z' })

    await expect(routines.setWeek('no-existe', 2)).rejects.toThrow('La rutina no existe')
  })

  test('importDraft sets week 1 only if the routine uses weeks', async () => {
    expect('currentWeek' in (await routines.importDraft(sampleDraft(), 'sin semanas'))).toBe(false)
    expect((await routines.importDraft(sampleDraft(), 'con duración', 6)).currentWeek).toBe(1)
    const weekly = sampleDraft()
    weekly.days[0].items[0].targetLoad = 'Sem 1-2: 70% · Sem 3-4: 75%'
    const r = await routines.importDraft(weekly, 'con cargas')
    expect((await routines.getTree(r.id))?.routine.currentWeek).toBe(1)
  })

  test('going back to a routine keeps its week and its cutoff', async () => {
    freezeAt('2026-10-20T10:00:00.000Z')
    const a = await routines.importDraft(sampleDraft(), 'A', 6)
    await routines.setWeek(a.id, 3, '2026-10-20T09:00:00.000Z')
    freezeAt('2026-10-21T10:00:00.000Z')
    await routines.importDraft(sampleDraft(), 'B')
    freezeAt('2026-10-22T10:00:00.000Z')
    await routines.activate(a.id)
    expect((await routines.getTree(a.id))?.routine).toMatchObject({ currentWeek: 3, weekCutAt: '2026-10-20T09:00:00.000Z' })
  })

  test('setDuration sets and removes the duration in weeks', async () => {
    const r = await routines.importDraft(sampleDraft(), 'A')
    await routines.setDuration(r.id, 8)
    expect((await routines.getTree(r.id))?.routine.durationWeeks).toBe(8)
    await routines.setDuration(r.id, undefined)
    const after = (await routines.getTree(r.id))!.routine
    expect(after.durationWeeks).toBeUndefined()
    expect('durationWeeks' in after).toBe(false)
  })

  test('remove deletes days and items and keeps sessions and sets', async () => {
    const keep = await routines.importDraft(sampleDraft(), 'Se queda')
    const gone = await routines.importDraft(sampleDraft(), 'Se va')
    const goneTree = (await routines.getTree(gone.id))!
    const item = goneTree.days[0].items[0]
    const session = await sessions.start(gone.id, goneTree.days[0].id)
    await sessions.logSet({ sessionId: session.id, itemId: item.id, exerciseName: item.name, setNumber: 1, weightKg: 75, reps: 5, doneAt: '2026-10-20T10:05:00.000Z' })

    await routines.remove(gone.id)

    expect((await routines.list()).map(r => r.id)).toEqual([keep.id])
    expect(await routines.getTree(gone.id)).toBeUndefined()
    expect(await routines.getItem(item.id)).toBeUndefined()
    expect(await db.routineDays.where('routineId').equals(gone.id).count()).toBe(0)
    expect(await db.routineDays.count()).toBe(2)
    expect(await db.routineItems.count()).toBe(5)
    expect(await db.sessions.count()).toBe(1)
    expect(await db.setLogs.count()).toBe(1)
  })

  /** A saved routine with a finished workout and another routine in use. */
  async function savedWithHistory() {
    const gone = await routines.importDraft(sampleDraft(), 'Se va')
    const tree = (await routines.getTree(gone.id))!
    const item = tree.days[0].items[0]
    const session = await sessions.start(gone.id, tree.days[0].id)
    await sessions.logSet({ sessionId: session.id, itemId: item.id, exerciseName: item.name, setNumber: 1, weightKg: 75, reps: 5, doneAt: '2026-10-20T10:05:00.000Z' })
    await sessions.finish(session.id, {})
    const keep = await routines.importDraft(sampleDraft(), 'Se queda')
    return { gone, keep }
  }
  const trainings = async () => ({
    sessions: await db.sessions.toArray(), setLogs: await db.setLogs.toArray(),
    all: await history.allLogs(), one: await history.logsForExercise('back squat'), last: await history.lastSessionLogs('back squat'),
  })
  const deleted = async () => (await db.outbox.toArray()).filter(o => o.op === 'delete').map(o => o.table).sort()

  test('removeSaved deletes a saved one, records the deletions and does not touch the workouts', async () => {
    const { gone, keep } = await savedWithHistory()
    const before = await trainings()
    expect(before.one).toHaveLength(1)

    expect(await routines.removeSaved(gone.id)).toBe('removed')

    expect((await routines.list()).map(r => r.id)).toEqual([keep.id])
    expect(await db.routineDays.count()).toBe(2)
    expect(await db.routineItems.count()).toBe(5)
    expect(await trainings()).toEqual(before)
  })

  test('removeSaved does not delete the active one', async () => {
    const { keep } = await savedWithHistory()
    expect(await routines.removeSaved(keep.id)).toBe('active')
    expect(await db.routines.count()).toBe(2)
    expect(await db.routineDays.count()).toBe(4)
  })

  test('removeSaved deletes nothing with an open session, even if it belongs to another routine', async () => {
    const { gone, keep } = await savedWithHistory()
    await sessions.start(keep.id, (await routines.getTree(keep.id))!.days[0].id)
    await expect(routines.removeSaved(gone.id)).rejects.toBeInstanceOf(OpenSessionError)
    expect(await db.routines.count()).toBe(2)
  })

  test('removeSaved of one that does not exist does nothing', async () => {
    await savedWithHistory()
    const outbox = await db.outbox.toArray()
    expect(await routines.removeSaved('no-existe')).toBe('removed')
    expect(await db.routines.count()).toBe(2)
    expect(await db.outbox.toArray()).toEqual(outbox)
    expect(await deleted()).toEqual([])
  })

  test('getItem returns the item and updateItem changes it keeping createdAt', async () => {
    freezeAt('2026-10-20T10:00:00.000Z')
    const r = await routines.importDraft(sampleDraft(), 'A')
    const item = (await routines.getTree(r.id))!.days[0].items[2]
    expect(await routines.getItem(item.id)).toEqual(item)

    freezeAt('2026-10-21T10:00:00.000Z')
    await routines.updateItem({ ...item, name: 'Press Militar Sentado', sets: 5, restSeconds: 90, createdAt: 'ignorado' })
    const updated = await routines.getItem(item.id)
    expect(updated).toMatchObject({
      name: 'Press Militar Sentado', sets: 5, restSeconds: 90, position: 2, dayId: item.dayId,
      createdAt: '2026-10-20T10:00:00.000Z', updatedAt: '2026-10-21T10:00:00.000Z',
    })
  })

  test('updateItem of a nonexistent item fails', async () => {
    const r = await routines.importDraft(sampleDraft(), 'A')
    const item = (await routines.getTree(r.id))!.days[0].items[0]
    await expect(routines.updateItem({ ...item, id: 'fantasma' })).rejects.toThrow('El ejercicio no existe')
  })

  test('addItem inserts at the requested position and renumbers without gaps', async () => {
    const r = await routines.importDraft(sampleDraft(), 'A')
    const day = (await routines.getTree(r.id))!.days[0]
    const added = await routines.addItem(day.id, { block: 'Fuerza', name: 'Peso Muerto', sets: 3, reps: '5', alternatives: [] }, 1)
    expect(added).toMatchObject({ dayId: day.id, position: 1, name: 'Peso Muerto' })
    expect(added.id).toMatch(UUID)

    const items = (await routines.getTree(r.id))!.days[0].items
    expect(items.map(i => [i.name, i.position])).toEqual([['Back Squat', 0], ['Peso Muerto', 1], ['Box Jump', 2], ['Press Militar', 3]])

    const last = await routines.addItem(day.id, { block: 'Accesorios', name: 'Remo', sets: 3, reps: '10', alternatives: [] }, 99)
    expect(last.position).toBe(4)
    const first = await routines.addItem(day.id, { block: 'Calentamiento', name: 'Movilidad', sets: 1, reps: '60 seg', alternatives: [] }, -3)
    expect(first.position).toBe(0)
    expect((await routines.getTree(r.id))!.days[0].items.map(i => i.position)).toEqual([0, 1, 2, 3, 4, 5])
  })

  test('removeItem removes the exercise and renumbers', async () => {
    const r = await routines.importDraft(sampleDraft(), 'A')
    const items = (await routines.getTree(r.id))!.days[0].items
    await routines.removeItem(items[0].id)
    const after = (await routines.getTree(r.id))!.days[0].items
    expect(after.map(i => [i.name, i.position])).toEqual([['Box Jump', 0], ['Press Militar', 1]])
    expect(await routines.getItem(items[0].id)).toBeUndefined()
  })

  test("moveItem reorders the day's positions without gaps or repeats", async () => {
    const r = await routines.importDraft(sampleDraft(), 'A')
    const [a, b, c] = (await routines.getTree(r.id))!.days[0].items
    const names = async () => (await routines.getTree(r.id))!.days[0].items.map(i => [i.name, i.position])

    await routines.moveItem(a.id, 2)
    expect(await names()).toEqual([['Box Jump', 0], ['Press Militar', 1], ['Back Squat', 2]])
    await routines.moveItem(c.id, 0)
    expect(await names()).toEqual([['Press Militar', 0], ['Box Jump', 1], ['Back Squat', 2]])
    await routines.moveItem(b.id, 99)
    expect(await names()).toEqual([['Press Militar', 0], ['Back Squat', 1], ['Box Jump', 2]])
    await routines.moveItem(b.id, -5)
    expect(await names()).toEqual([['Box Jump', 0], ['Press Militar', 1], ['Back Squat', 2]])

    // the other day is not touched
    expect((await routines.getTree(r.id))!.days[1].items.map(i => i.position)).toEqual([0, 1])
  })
})
