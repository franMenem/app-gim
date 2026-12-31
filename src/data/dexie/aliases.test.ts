import { beforeEach, describe, expect, test, vi } from 'vitest'
import { db } from '../db'
import { createRepos } from '../createRepos'
import type { ItemEdit, RenameResult } from '../repositories'
import type { RoutineDraft, RoutineItem } from '../../domain/types'
import { exerciseNames } from '../../domain/aliases'
import { bodyResolver } from '../../domain/bodyweight'

const { routines, sessions, history, maxes, aliases, meta } = createRepos()

const item = (name: string, alternatives: string[] = []) =>
  ({ block: 'A', name, sets: 3, reps: '5', alternatives: alternatives.map((alternative) => ({ name: alternative })) })

/** Two days in the active routine and another routine, inactive, that also uses the exercise. */
const draft: RoutineDraft = {
  days: [
    { name: 'Lunes', items: [item('Sentadila'), item('Remo', ['Sentadila', 'Jalón'])] },
    { name: 'Jueves', items: [item('Sentadila'), item('Press', ['Fondos'])] },
  ],
}

beforeEach(async () => {
  vi.restoreAllMocks()
  await db.delete()
  await db.open()
  await routines.importDraft({ days: [{ name: 'Viernes', items: [item('Sentadila')] }] }, 'Vieja')
  await routines.importDraft(draft, 'Actual')
})

const allItems = () => db.routineItems.toArray()
const find = async (day: string, position: number): Promise<RoutineItem> => {
  const days = await db.routineDays.toArray()
  const dayId = days.find((d) => d.name === day)!.id
  return (await allItems()).find((i) => i.dayId === dayId && i.position === position)!
}
/** "Day: exercise (alternatives)" of everything, in stable order. */
async function picture(): Promise<string[]> {
  const days = new Map((await db.routineDays.toArray()).map((d) => [d.id, d.name]))
  return (await allItems())
    .map((i) => `${days.get(i.dayId)} ${i.position}: ${i.name}${i.alternatives.length ? ` (${i.alternatives.map((a) => a.name).join(', ')})` : ''}`)
    .sort()
}
const table = async () => (await db.exerciseAliases.toArray()).map((a) => `${a.id}>${a.toName}`).sort()
const names = async () => exerciseNames(await aliases.list())

/** Saves a name the way the editor does: with the name it was opened with. */
async function rename(day: string, position: number, to: string, answer?: 'same' | 'other'): Promise<RenameResult> {
  const stored = await find(day, position)
  const edit: ItemEdit = { name: { openedWith: stored.name }, keepAlternatives: true }
  const result = await routines.updateItem({ ...stored, name: to }, edit)
  if (result.status !== 'question' || answer === undefined) return result
  return routines.updateItem({ ...stored, name: to }, { ...edit, name: { openedWith: stored.name, answer: { kind: result.question.kind, same: answer === 'same', current: result.question.current } } })
}

let setNumber = 0
async function log(exerciseName: string, weightKg: number, doneAt: string) {
  const open = (await sessions.getOpen()) ?? (await sessions.start('r', 'd'))
  return sessions.logSet({ sessionId: open.id, exerciseName, weightKg, reps: 5, setNumber: ++setNumber, doneAt })
}
const addMax = (exerciseName: string, weightKg: number) => maxes.add({ exerciseName, weightKg, source: 'manual' })
const raw = async () => ({ logs: await db.setLogs.toArray(), maxes: await db.exerciseMaxes.toArray() })
const weights = async (name: string) => (await history.logsForExercise(name)).map((l) => l.weightKg)

describe('asking before changing a name', () => {
  test('a different name asks and writes nothing until answered', async () => {
    await log('Sentadila', 70, '2026-10-01T10:00:00.000Z')
    await addMax('Sentadila', 80)
    const before = await picture()
    const result = await rename('Lunes', 0, 'Sentadilla')
    expect(result).toMatchObject({
      status: 'question',
      question: { kind: 'ask', from: 'Sentadila', to: 'Sentadilla', old: { sessions: 1, maxKg: 80 }, next: { sessions: 0 } },
    })
    if (result.status !== 'question') return
    expect(result.question.places.map((p) => [p.routine, p.day]).sort()).toEqual(
      [['Actual', 'Jueves'], ['Actual', 'Lunes'], ['Actual', 'Lunes'], ['Vieja', 'Viernes']])
    expect(await picture()).toEqual(before)
    expect(await table()).toEqual([])
  })

  test('"Sí": changes it everywhere, saves the alias and touches neither sets nor 1RMs', async () => {
    await log('Sentadila', 70, '2026-10-01T10:00:00.000Z')
    await addMax('Sentadila', 80)
    const before = await raw()
    expect((await rename('Lunes', 0, 'Sentadilla', 'same')).status).toBe('saved')
    expect(await picture()).toEqual([
      'Jueves 0: Sentadilla', 'Jueves 1: Press (Fondos)', 'Lunes 0: Sentadilla', 'Lunes 1: Remo (Sentadilla, Jalón)', 'Viernes 0: Sentadilla',
    ])
    expect(await table()).toEqual(['sentadila>Sentadilla'])
    expect(await raw()).toEqual(before)
    expect(await weights('Sentadilla')).toEqual([70])
    expect((await maxes.forExercise('sentadilla')).map((m) => m.weightKg)).toEqual([80])
    expect((await maxes.list()).map((m) => m.exerciseKey)).toEqual(['sentadilla'])
    expect((await history.allLogs()).map((l) => l.exerciseKey)).toEqual(['sentadilla'])
    expect((await db.outbox.toArray()).map((o) => o.table)).toContain('exerciseAliases')
  })

  test('"No, es otro": only that exercise and no alias', async () => {
    expect((await rename('Lunes', 0, 'Hack', 'other')).status).toBe('saved')
    expect((await find('Lunes', 0)).name).toBe('Hack')
    expect((await find('Jueves', 0)).name).toBe('Sentadila')
    expect(await table()).toEqual([])
  })

  test('changing case or accents without aliases does not ask and touches only that one', async () => {
    expect((await rename('Lunes', 0, 'sentadíla')).status).toBe('saved')
    expect((await find('Lunes', 0)).name).toBe('sentadíla')
    expect((await find('Jueves', 0)).name).toBe('Sentadila')
  })

  test('the sets of both keys come out together and in time order', async () => {
    await log('Sentadilla', 90, '2026-10-02T10:00:00.000Z')
    await log('Sentadila', 70, '2026-10-01T10:00:00.000Z')
    await log('Sentadila', 75, '2026-10-03T10:00:00.000Z')
    const result = await rename('Lunes', 0, 'Sentadilla')
    expect(result).toMatchObject({ question: { old: { sessions: 1 }, next: { sessions: 1 } } })
    await rename('Lunes', 0, 'Sentadilla', 'same')
    expect(await weights('Sentadila')).toEqual([70, 90, 75])
  })

  test('a 1RM added afterwards counts for the whole group and stores the key of the name received', async () => {
    await addMax('Sentadila', 80)
    await rename('Lunes', 0, 'Sentadilla', 'same')
    const saved = await addMax('Sentadilla', 85)
    expect(saved.exerciseKey).toBe('sentadilla')
    expect((await maxes.forExercise('sentadila')).map((m) => m.weightKg)).toEqual([85, 80])
  })

  test('merging leaves no alternatives that are repeated or the same as the exercise', async () => {
    const press = await find('Jueves', 1)
    await routines.updateItem({ ...press, alternatives: [{ name: 'Fondos' }, { name: 'Sentadila' }, { name: 'Sentadilla' }] })
    const remo = await find('Lunes', 1)
    await routines.updateItem({ ...remo, name: 'Sentadilla', alternatives: [{ name: 'Sentadila' }, { name: 'Jalón' }] })
    await rename('Lunes', 0, 'Sentadilla', 'same')
    expect((await find('Jueves', 1)).alternatives.map((a) => a.name)).toEqual(['Fondos', 'Sentadilla'])
    expect((await find('Lunes', 1)).alternatives.map((a) => a.name)).toEqual(['Jalón'])
  })

  test('"en su lugar hiciste" does not list the exercise itself after merging it with that alternative', async () => {
    const remo = await find('Lunes', 1)
    const session = await sessions.start('r', 'd')
    await sessions.logSet({ sessionId: session.id, exerciseName: 'Sentadila', setNumber: 1, doneAt: '2026-10-01T10:00:00.000Z' })
    await sessions.setOverrides(session.id, { swaps: { [remo.id]: 'Sentadila' }, joins: [] })
    expect(await history.doneInstead('Remo')).toEqual([{ name: 'Sentadila', count: 1 }])
    await rename('Lunes', 1, 'Sentadilla', 'same') // "Remo" becomes the same as the alternative that was done
    await rename('Lunes', 0, 'Sentadilla', 'same')
    expect(await history.doneInstead('Sentadilla')).toEqual([])
  })
})

describe('with aliases', () => {
  beforeEach(async () => {
    await log('Sentadila', 70, '2026-10-01T10:00:00.000Z')
    await rename('Lunes', 0, 'Sentadilla', 'same')
  })

  test('going back to the previous name does not ask and reaches the whole group', async () => {
    expect((await rename('Lunes', 0, 'Sentadila')).status).toBe('saved')
    expect(await picture()).toEqual([
      'Jueves 0: Sentadila', 'Jueves 1: Press (Fondos)', 'Lunes 0: Sentadila', 'Lunes 1: Remo (Sentadila, Jalón)', 'Viernes 0: Sentadila',
    ])
    // the old equivalence stays, ignored: a change made offline from the other name cannot drop the history
    expect(await table()).toEqual(['sentadila>Sentadilla', 'sentadilla>Sentadila'])
    expect((await names()).show('Sentadilla')).toBe('Sentadila')
    expect(await weights('Sentadilla')).toEqual([70])
  })

  test('updating an exercise left with the old name does not ask either', async () => {
    const thursday = await find('Jueves', 0)
    await routines.updateItem({ ...thursday, name: 'Sentadila' })
    expect((await rename('Jueves', 0, 'Sentadilla')).status).toBe('saved')
    expect((await find('Jueves', 0)).name).toBe('Sentadilla')
    expect(await table()).toEqual(['sentadila>Sentadilla'])
  })

  test('correcting accents in the current name changes the alias without changing its order', async () => {
    const [before] = await aliases.list()
    expect((await rename('Lunes', 0, 'Sentadílla')).status).toBe('saved')
    const [after] = await aliases.list()
    expect(after).toMatchObject({ toName: 'Sentadílla', renamedAt: before.renamedAt })
    expect((await find('Viernes', 0)).name).toBe('Sentadílla')
  })

  test('correcting accents of a former name touches only where it appears, without changing aliases', async () => {
    const thursday = await find('Jueves', 0)
    await routines.updateItem({ ...thursday, name: 'Sentadila' })
    const before = await aliases.list()
    expect((await rename('Jueves', 0, 'Sentadíla')).status).toBe('saved')
    expect((await find('Jueves', 0)).name).toBe('Sentadíla')
    expect((await find('Lunes', 0)).name).toBe('Sentadilla')
    expect(await aliases.list()).toEqual(before)
  })

  test('undoing everything: type the old name again and separate the other one', async () => {
    await rename('Lunes', 0, 'Sentadila')
    await aliases.separate('sentadilla')
    expect(await table()).toEqual([])
    expect(await weights('Sentadila')).toEqual([70])
    expect((await db.outbox.toArray()).some((o) => o.table === 'exerciseAliases' && o.op === 'delete')).toBe(true)
  })

  test("another exercise's former name stays reserved: merging takes that one's current name", async () => {
    const result = await rename('Jueves', 1, 'sentadila')
    expect(result).toMatchObject({ status: 'question', question: { kind: 'reserved', current: 'Sentadilla' } })
    if (result.status !== 'question') return
    expect(result.question.places.map((p) => p.day).sort()).toEqual(['Jueves'])
    await rename('Jueves', 1, 'sentadila', 'same')
    expect((await find('Jueves', 1)).name).toBe('Sentadilla')
    expect((await find('Lunes', 0)).name).toBe('Sentadilla')
    expect(await table()).toEqual(['press>Sentadilla', 'sentadila>Sentadilla'])
  })

  test('"Sí" from an exercise left with the old name moves the whole group', async () => {
    const thursday = await find('Jueves', 0)
    await routines.updateItem({ ...thursday, name: 'Sentadila' })
    await rename('Jueves', 0, 'Hack', 'same')
    for (const [day, position] of [['Jueves', 0], ['Lunes', 0], ['Viernes', 0]] as const) {
      expect((await find(day, position)).name).toBe('Hack')
    }
    expect((await names()).show('Sentadilla')).toBe('Hack')
    expect(await weights('Hack')).toEqual([70])
  })

  test('"Juntar" also renames the other group\'s ones written differently', async () => {
    const at = '2026-10-01T09:00:00.000Z'
    await db.exerciseAliases.add({ id: 'hack viejo', fromName: 'Hack viejo', toName: 'Hack', renamedAt: at, createdAt: at, updatedAt: at })
    const remo = await find('Lunes', 1)
    await routines.updateItem({ ...remo, name: 'Hack Viejo', alternatives: [] })
    const press = await find('Jueves', 1)
    await routines.updateItem({ ...press, name: 'HACK', alternatives: [] })
    await rename('Lunes', 0, 'Hack', 'same')
    expect((await find('Lunes', 1)).name).toBe('Hack')
    expect((await find('Jueves', 1)).name).toBe('Hack')
  })

  test("a 1RM added after merging is later than all the group's, even if this clock runs behind", async () => {
    await addMax('Sentadila', 80)
    const [max] = await db.exerciseMaxes.toArray()
    await db.exerciseMaxes.put({ ...max, setAt: '2099-01-01T00:00:00.000Z' })
    const saved = await addMax('Sentadilla', 85)
    expect(Date.parse(saved.setAt)).toBeGreaterThan(Date.parse('2099-01-01T00:00:00.000Z'))
    expect((await maxes.forExercise('sentadilla')).map((m) => m.weightKg)).toEqual([85, 80])
  })

  test('a new change comes after those already seen, even if this clock runs behind', async () => {
    const [first] = await aliases.list()
    await db.exerciseAliases.put({ ...first, renamedAt: '2099-01-01T00:00:00.000Z' })
    await rename('Lunes', 0, 'Hack', 'same')
    const newest = (await db.exerciseAliases.get('sentadilla'))!
    expect(Date.parse(newest.renamedAt)).toBeGreaterThan(Date.parse('2099-01-01T00:00:00.000Z'))
    expect((await names()).show('Sentadila')).toBe('Hack')
  })

  test('correcting accents of a former name reaches those left with that name, not the current ones', async () => {
    for (const day of ['Jueves', 'Viernes']) await routines.updateItem({ ...(await find(day, 0)), name: 'Sentadila' })
    await rename('Jueves', 0, 'Sentadíla')
    expect((await find('Viernes', 0)).name).toBe('Sentadíla')
    expect((await find('Lunes', 0)).name).toBe('Sentadilla')
  })

  test("if the other's current name changed between the sheet and the answer, it writes nothing", async () => {
    const press = await find('Jueves', 1)
    const edit: ItemEdit = { name: { openedWith: press.name }, keepAlternatives: true }
    const asked = await routines.updateItem({ ...press, name: 'Sentadila' }, edit)
    if (asked.status !== 'question') throw new Error('tenía que preguntar')
    await rename('Lunes', 0, 'Hack', 'same')
    const before = await picture()
    const result = await routines.updateItem({ ...press, name: 'Sentadila' },
      { ...edit, name: { openedWith: press.name, answer: { kind: 'reserved', same: true, current: asked.question.current } } })
    expect(result.status).toBe('changed')
    expect(await picture()).toEqual(before)
  })

  test('on removing a repeated alternative, its note passes to the one that stays', async () => {
    const press = await find('Jueves', 1)
    await routines.updateItem({ ...press, alternatives: [{ name: 'Sentadilla' }, { name: 'Sentadila', note: 'Con pausa' }, { name: 'Fondos' }] })
    await rename('Jueves', 0, 'Sentadila')
    expect((await find('Jueves', 1)).alternatives).toEqual([{ name: 'Sentadila', note: 'Con pausa' }, { name: 'Fondos' }])
  })

  test('separating after merging leaves sets and 1RMs as they were', async () => {
    await log('Press', 40, '2026-10-02T10:00:00.000Z')
    await addMax('Press', 50)
    const before = await raw()
    await rename('Jueves', 1, 'Sentadilla', 'same')
    expect(await weights('Press')).toEqual([70, 40])
    await aliases.separate('press')
    expect(await weights('Press')).toEqual([40])
    expect(await weights('Sentadilla')).toEqual([70])
    expect((await maxes.forExercise('press')).map((m) => m.weightKg)).toEqual([50])
    expect(await maxes.forExercise('sentadilla')).toEqual([])
    expect(await raw()).toEqual(before)
  })
})

test.each([
  ['de dos', ['Dos', 'Uno'], 'dos'],
  ['de tres', ['Dos', 'Tres', 'Uno'], 'dos'],
])('with a cycle %s, separating does not join them again', async (_, chain, key) => {
  const full = ['Uno', ...chain]
  for (let i = 0; i + 1 < full.length; i++) {
    const at = `2026-10-01T10:0${i}:00.000Z`
    await db.exerciseAliases.add({ id: full[i].toLowerCase(), fromName: full[i], toName: full[i + 1], renamedAt: at, createdAt: at, updatedAt: at })
  }
  await aliases.separate(key)
  const found = await names()
  expect(found.keyOf(key)).not.toBe(found.keyOf('Uno'))
})

describe('with the editor open', () => {
  test('keeps the name that arrived when the name is untouched, and the alternatives that arrived when those are', async () => {
    const opened = await find('Lunes', 1)
    await routines.updateItem({ ...opened, name: 'Remo con barra', alternatives: [{ name: 'Polea' }] })
    const result = await routines.updateItem({ ...opened, sets: 5 }, { keepAlternatives: true })
    expect(result.status).toBe('saved')
    expect(await find('Lunes', 1)).toMatchObject({ name: 'Remo con barra', sets: 5, alternatives: [{ name: 'Polea' }] })
    expect(await table()).toEqual([])
  })

  test('name edited after the other side answered "Sí": the group already includes that name and moves along', async () => {
    const opened = await find('Lunes', 0)
    await rename('Jueves', 0, 'Sentadilla', 'same')
    const edit: ItemEdit = { name: { openedWith: opened.name }, keepAlternatives: true }
    const result = await routines.updateItem({ ...opened, name: 'Sentadilla trasera' }, edit)
    expect(result).toMatchObject({ status: 'question', question: { kind: 'ask' } })
    await routines.updateItem({ ...opened, name: 'Sentadilla trasera' }, { ...edit, name: { openedWith: opened.name, answer: { kind: 'ask', same: true, current: 'Sentadilla trasera' } } })
    expect((await find('Jueves', 0)).name).toBe('Sentadilla trasera')
    expect((await names()).show('Sentadila')).toBe('Sentadilla trasera')
  })

  test('name edited after the other side answered "No": the other name stays apart', async () => {
    const opened = await find('Lunes', 0)
    await routines.updateItem({ ...opened, name: 'Hack' })
    await routines.updateItem({ ...opened, name: 'Sentadilla' }, { name: { openedWith: opened.name, answer: { kind: 'ask', same: true, current: 'Sentadilla' } } })
    expect((await find('Lunes', 0)).name).toBe('Sentadilla')
    expect((await names()).keyOf('Hack')).toBe('hack')
  })

  test('if the situation changed between the sheet and the answer, it writes nothing', async () => {
    const opened = await find('Lunes', 0)
    const before = await picture()
    // the sheet was the `ask` one; meanwhile the new name became a previous name of another exercise
    const at = '2026-10-01T10:00:00.000Z'
    await db.exerciseAliases.add({ id: 'sentadilla', fromName: 'Sentadilla', toName: 'Prensa', renamedAt: at, createdAt: at, updatedAt: at })
    const result = await routines.updateItem({ ...opened, name: 'Sentadilla' }, { name: { openedWith: opened.name, answer: { kind: 'ask', same: true, current: 'Sentadilla' } } })
    expect(result.status).toBe('changed')
    expect(await picture()).toEqual(before)
    // without the old answer, the editor gets the question that applies now
    const asked = await routines.updateItem({ ...opened, name: 'Sentadilla' }, { name: { openedWith: opened.name } })
    expect(asked).toMatchObject({ status: 'question', question: { kind: 'reserved' } })
    expect(await table()).toEqual(['sentadilla>Prensa'])
  })

  test('if there is no longer anything to ask, it does not apply the old answer either', async () => {
    const opened = await find('Lunes', 0)
    const at = '2026-10-01T10:00:00.000Z'
    await db.exerciseAliases.add({ id: 'sentadilla', fromName: 'Sentadilla', toName: 'Sentadila', renamedAt: at, createdAt: at, updatedAt: at })
    const before = await picture()
    const result = await routines.updateItem({ ...opened, name: 'Sentadilla' }, { name: { openedWith: opened.name, answer: { kind: 'ask', same: false, current: 'Sentadilla' } } })
    expect(result.status).toBe('changed')
    expect(await picture()).toEqual(before)
  })

  test('if it fails halfway nothing is left written', async () => {
    const before = await picture()
    vi.spyOn(db.exerciseAliases, 'put').mockRejectedValueOnce(new Error('sin lugar'))
    await expect(rename('Lunes', 0, 'Sentadilla', 'same')).rejects.toThrow()
    expect(await picture()).toEqual(before)
    expect(await table()).toEqual([])
  })
})

describe('renaming a bodyweight exercise', () => {
  test("the question carries the 1RM as it reads: today's added weight and total", async () => {
    const { profile } = createRepos()
    await profile.setMarked('Sentadila', true)
    await profile.setWeight('2026-01-01', 80)
    await maxes.add({ exerciseName: 'Sentadila', weightKg: 0, source: 'manual', countsBody: true })
    const result = await rename('Lunes', 0, 'Sentadilla')
    expect(result).toMatchObject({ status: 'question', question: { old: { maxKg: 0, totalKg: 80 } } })
  })

  test.each([
    ['uno marcado y el otro no', true, false, true],
    ['los dos marcados', true, true, false],
    ['ninguno', false, false, false],
  ])('when merging, %s: the question knows it', async (_, old, next, mixed) => {
    const { profile } = createRepos()
    await profile.setMarked('Sentadila', old)
    await profile.setMarked('Prensa', next)
    await addMax('Sentadila', 30)
    await addMax('Prensa', 100)
    const result = await rename('Lunes', 0, 'Prensa')
    if (result.status !== 'question') throw new Error(result.status)
    expect(result.question.mixedBody ?? false).toBe(mixed)
  })

  test.each(['marcado antes de renombrar', 'marcado después'])('%s: on separating, both still count bodyweight', async (when) => {
    const { profile } = createRepos()
    await profile.setWeight('2026-01-01', 80)
    await addMax('Sentadila', 30)
    if (when === 'marcado antes de renombrar') await profile.setMarked('Sentadila', true)
    await rename('Lunes', 0, 'Sentadilla', 'same')
    if (when === 'marcado después') await profile.setMarked('Sentadilla', true)
    await db.outbox.clear()
    await meta.set('cloudConnectedAt', '2026-10-22T11:00:00.000Z')

    await aliases.separate('sentadila')

    const resolve = bodyResolver(await profile.weights(), await profile.marks(), await names(), new Date())
    expect([resolve('Sentadila').marked, resolve('Sentadilla').marked]).toEqual([true, true])
    expect((await db.outbox.toArray()).map((o) => o.table).sort()).toEqual(['bodyweightExercises', 'exerciseAliases'])
  })

  test('separating without marks marks nothing', async () => {
    await addMax('Sentadila', 30)
    await rename('Lunes', 0, 'Sentadilla', 'same')
    await aliases.separate('sentadila')
    expect(await db.bodyweightExercises.count()).toBe(0)
  })
})
