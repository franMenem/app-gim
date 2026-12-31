import { beforeEach, describe, expect, test } from 'vitest'
import { db } from '../db'
import { createRepos } from '../createRepos'
import { sampleDraft } from '../testFixtures'
import type { Routine, RoutineTree, Session, SetLog } from '../../domain/types'

const { routines, sessions, history } = createRepos()
let routine: Routine
let tree: RoutineTree

beforeEach(async () => {
  await db.delete()
  await db.open()
  routine = await routines.importDraft(sampleDraft(), 'Rutina')
  tree = (await routines.getTree(routine.id))!
})

async function log(s: Session, exerciseName: string, setNumber: number, doneAt: string, weightKg?: number, reps?: number): Promise<SetLog> {
  return sessions.logSet({ sessionId: s.id, exerciseName, setNumber, weightKg, reps, doneAt })
}

/** Finished session with a set of something else, so that it counts in "En su lugar hiciste". */
async function finishedSessionWithSet(dayIndex = 0): Promise<Session> {
  const s = await sessions.start(routine.id, tree.days[dayIndex].id)
  await log(s, 'Plancha', 1, '2026-10-01T10:00:00.000Z')
  await sessions.finish(s.id, {})
  return s
}

async function finishedSession(dayIndex = 0): Promise<Session> {
  const s = await sessions.start(routine.id, tree.days[dayIndex].id)
  await sessions.finish(s.id, {})
  return s
}

describe('HistoryRepo', () => {
  test('logsForExercise junta series de cualquier sesión, abierta o terminada, por clave y en orden de hora', async () => {
    const old = await finishedSession()
    const current = await sessions.start(routine.id, tree.days[0].id)
    await log(current, 'back squat', 1, '2026-10-20T10:00:00.000Z', 80, 5)
    await log(old, 'Back Squat', 2, '2026-10-13T10:09:00.000Z', 77.5, 5)
    await log(old, 'Back  Squat', 1, '2026-10-13T10:05:00.000Z', 75, 5)
    await log(old, 'Box Jump', 1, '2026-10-13T10:06:00.000Z')

    const logs = await history.logsForExercise('back squat')
    expect(logs.map(l => [l.sessionId === old.id ? 'old' : 'current', l.setNumber, l.weightKg])).toEqual([
      ['old', 1, 75], ['old', 2, 77.5], ['current', 1, 80],
    ])
    expect(await history.logsForExercise('no hecho')).toEqual([])
  })

  test('lastSessionLogs devuelve las series de la sesión más reciente de ese ejercicio, excluyendo la actual', async () => {
    const older = await finishedSession()
    const recent = await finishedSession()
    const other = await finishedSession(1) // another recent session but without that exercise
    const current = await sessions.start(routine.id, tree.days[0].id)

    await log(older, 'Back Squat', 1, '2026-10-06T10:00:00.000Z', 70, 5)
    // they are recorded out of set order to check the sorting by setNumber
    await log(recent, 'Back Squat', 2, '2026-10-13T10:09:00.000Z', 77.5, 5)
    await log(recent, 'Back Squat', 1, '2026-10-13T10:05:00.000Z', 75, 5)
    await log(other, 'Press Banca', 1, '2026-10-17T10:00:00.000Z', 60, 6)
    await log(current, 'Back Squat', 1, '2026-10-20T10:00:00.000Z', 80, 5)

    const last = await history.lastSessionLogs('back squat', current.id)
    expect(last.map(l => [l.sessionId === recent.id, l.setNumber, l.weightKg])).toEqual([[true, 1, 75], [true, 2, 77.5]])

    // without excluding, the most recent is the current (open) one
    const any = await history.lastSessionLogs('back squat')
    expect(any.map(l => [l.sessionId === current.id, l.setNumber])).toEqual([[true, 1]])

    expect(await history.lastSessionLogs('back squat', recent.id).then(ls => ls.map(l => l.sessionId === current.id))).toEqual([true])
    expect(await history.lastSessionLogs('nunca hecho', current.id)).toEqual([])
  })

  test('lastValuedLogs saltea las series sin ningún valor: usa la última sesión que anotó algo', async () => {
    const weighted = await finishedSession()
    const bodyweight = await finishedSession()
    const mixed = await finishedSession()
    const ticked = await finishedSession()
    await log(weighted, 'Back Squat', 1, '2026-10-06T10:00:00.000Z', 70, 5)
    await log(weighted, 'Dominadas', 1, '2026-10-06T10:01:00.000Z', 10, 5)
    await log(bodyweight, 'Dominadas', 1, '2026-10-13T10:00:00.000Z', undefined, 8)
    await log(mixed, 'Plancha', 1, '2026-10-13T10:01:00.000Z')
    await sessions.logSet({ sessionId: mixed.id, exerciseName: 'Plancha', setNumber: 2, durationSeconds: 30, doneAt: '2026-10-13T10:02:00.000Z' })
    for (const name of ['Back Squat', 'Dominadas', 'Plancha']) await log(ticked, name, 1, '2026-10-20T10:00:00.000Z')

    const valued = async (key: string) => (await history.lastValuedLogs(key)).map(l => [l.sessionId, l.setNumber, l.weightKg, l.reps, l.durationSeconds])
    expect(await valued('back squat')).toEqual([[weighted.id, 1, 70, 5, undefined]])
    // with bodyweight or by time there are no kilos, and that is still the last time
    expect(await valued('dominadas')).toEqual([[bodyweight.id, 1, undefined, 8, undefined]])
    expect(await valued('plancha')).toEqual([[mixed.id, 2, undefined, undefined, 30]])
    expect((await history.lastSessionLogs('back squat')).map(l => l.sessionId)).toEqual([ticked.id])
    expect(await history.lastValuedLogs('back squat', weighted.id)).toEqual([])
  })

  test('lastSessionLogs elige la sesión por hora de la serie y no por orden de creación', async () => {
    const a = await finishedSession()
    const b = await finishedSession()
    await log(b, 'Back Squat', 1, '2026-10-06T10:00:00.000Z', 70, 5) // created later but done earlier
    await log(a, 'Back Squat', 1, '2026-10-13T10:00:00.000Z', 75, 5)
    const last = await history.lastSessionLogs('back squat')
    expect(last.map(l => l.sessionId)).toEqual([a.id])
  })

  test('doneInstead cuenta las alternativas usadas en lugar de un ejercicio con ese nombre', async () => {
    const squat = tree.days[0].items[0]
    const jump = tree.days[0].items[1]
    const s1 = await finishedSessionWithSet()
    const s2 = await finishedSessionWithSet()
    const s3 = await finishedSessionWithSet()
    const s4 = await sessions.start(routine.id, tree.days[0].id) // open: it counts too
    await log(s4, 'Front Squat', 1, '2026-10-20T10:00:00.000Z')

    await sessions.setOverrides(s1.id, { swaps: { [squat.id]: 'Front Squat' }, joins: [] })
    await sessions.setOverrides(s2.id, { swaps: { [squat.id]: 'Front Squat', [jump.id]: 'Step up al cajón' }, joins: [] })
    await sessions.setOverrides(s3.id, { swaps: { [squat.id]: 'Goblet Squat' }, joins: [] })
    await sessions.setOverrides(s4.id, { swaps: { [squat.id]: 'Front Squat' }, joins: [] })

    // the same exercise in another routine also counts (compared by key, not by id)
    const other = await routines.importDraft(sampleDraft(), 'Otra')
    const otherSquat = (await routines.getTree(other.id))!.days[0].items[0]
    const so = await sessions.start(other.id, otherSquat.dayId).catch(() => undefined)
    expect(so).toBeUndefined() // there is already an open one (s4): we close and repeat
    await sessions.finish(s4.id, {})
    const s5 = await sessions.start(other.id, otherSquat.dayId)
    await sessions.setOverrides(s5.id, { swaps: { [otherSquat.id]: 'Goblet Squat' }, joins: [] })
    await log(s5, 'Goblet Squat', 1, '2026-10-21T10:00:00.000Z')

    expect(await history.doneInstead('Back Squat')).toEqual([
      { name: 'Front Squat', count: 3 },
      { name: 'Goblet Squat', count: 2 },
    ])
    expect(await history.doneInstead('  back  SQUAT ')).toEqual([
      { name: 'Front Squat', count: 3 },
      { name: 'Goblet Squat', count: 2 },
    ])
    expect(await history.doneInstead('Box Jump')).toEqual([{ name: 'Step up al cajón', count: 1 }])
    expect(await history.doneInstead('Press Banca')).toEqual([])
  })

  test('doneInstead ignora los cambios de ejercicios que ya no existen', async () => {
    const squat = tree.days[0].items[0]
    const s1 = await finishedSessionWithSet()
    await sessions.setOverrides(s1.id, { swaps: { [squat.id]: 'Front Squat', 'item-borrado': 'Front Squat' }, joins: [] })
    await routines.removeItem(squat.id)
    expect(await history.doneInstead('Back Squat')).toEqual([])
  })

  test('doneInstead ignora las sesiones sin series, terminadas o abiertas', async () => {
    const squat = tree.days[0].items[0]
    const swapped = { swaps: { [squat.id]: 'Front Squat' }, joins: [] }
    const empty = await finishedSession()
    await sessions.setOverrides(empty.id, swapped)
    const open = await sessions.start(routine.id, tree.days[0].id)
    await sessions.setOverrides(open.id, swapped)
    expect(await history.doneInstead('Back Squat')).toEqual([])

    await log(open, 'Front Squat', 1, '2026-10-20T10:00:00.000Z')
    expect(await history.doneInstead('Back Squat')).toEqual([{ name: 'Front Squat', count: 1 }])
  })
})

test('allLogs trae las series de todos los ejercicios, cada uno en el mismo orden que logsForExercise', async () => {
  const s = await sessions.start(routine.id, tree.days[0].id)
  await log(s, 'Remo', 2, '2026-10-20T10:10:00.000Z')
  await log(s, 'Back Squat', 1, '2026-10-20T10:05:00.000Z')
  await log(s, 'Remo', 1, '2026-10-20T10:00:00.000Z')
  const all = await history.allLogs()
  expect(all).toHaveLength(3)
  for (const key of ['remo', 'back squat']) {
    expect(all.filter(l => l.exerciseKey === key)).toEqual(await history.logsForExercise(key))
  }
})
