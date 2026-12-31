import { lastDoneByDay, lastWeek, nextDayId, routineWeek, suggestedDayId, weekCompletedAt } from './schedule'
import type { Routine, RoutineDay, RoutineItem, RoutineTree, Session } from './types'

const stamp = { createdAt: '2026-09-01T00:00:00.000Z', updatedAt: '2026-09-01T00:00:00.000Z' }
function day(id: string, position: number): RoutineDay { return { id, routineId: 'r1', position, name: id, ...stamp } }
function session(id: string, dayId: string, finishedAt?: string): Session {
  return { id, routineId: 'r1', dayId, startedAt: '2026-10-01T09:00:00.000Z', finishedAt, overrides: { swaps: {}, joins: [] }, ...stamp }
}
// Passed out of order on purpose: the routine's order is `position`.
const days = [day('mie', 3), day('lun', 1), day('mar', 2)]

test('día sugerido: sin sesiones, el primero de la rutina', () => {
  expect(suggestedDayId(days, [])).toBe('lun')
  expect(suggestedDayId([], [])).toBeUndefined()
})

test('día sugerido: el siguiente al último terminado, volviendo al primero después del último', () => {
  const monday = session('s1', 'lun', '2026-10-06T10:00:00.000Z')
  const tuesday = session('s2', 'mar', '2026-10-07T10:00:00.000Z')
  const wednesday = session('s3', 'mie', '2026-10-08T10:00:00.000Z')
  expect(suggestedDayId(days, [monday])).toBe('mar')
  expect(suggestedDayId(days, [monday, tuesday])).toBe('mie')
  expect(suggestedDayId(days, [monday, tuesday, wednesday])).toBe('lun')
})

test('día sugerido: cuenta el último por fecha, no por el orden del arreglo, y no mira sesiones abiertas ni de otra rutina', () => {
  const older = session('s1', 'mie', '2026-10-01T10:00:00.000Z')
  const newer = session('s2', 'lun', '2026-10-08T10:00:00.000Z')
  const openOne = session('s3', 'mar')
  const otherRoutine = session('s4', 'otro-dia', '2026-10-20T10:00:00.000Z')
  expect(suggestedDayId(days, [newer, older, openOne, otherRoutine])).toBe('mar')
})

test('lastDoneByDay: dayId → la fecha de fin más reciente', () => {
  const finished = [
    session('s1', 'lun', '2026-10-06T10:00:00.000Z'), session('s2', 'lun', '2026-10-13T10:00:00.000Z'),
    session('s3', 'mar', '2026-10-07T10:00:00.000Z'), session('s4', 'mie'),
  ]
  expect(lastDoneByDay(finished)).toEqual({ lun: '2026-10-13T10:00:00.000Z', mar: '2026-10-07T10:00:00.000Z' })
  expect(lastDoneByDay([])).toEqual({})
})

function routine(extra: Partial<Routine>): Routine {
  return { id: 'r1', name: 'Rutina', formatVersion: 1, isActive: true, ...stamp, ...extra }
}
/** A tree with one day for each list of loads; an empty list is a day without exercises. */
function tree(extra: Partial<Routine>, loadsByDay: Array<Array<string | undefined>> = [[undefined]]): RoutineTree {
  return {
    routine: routine(extra),
    days: loadsByDay.map((loads, position) => ({
      ...day(`d${position + 1}`, position),
      items: loads.map((targetLoad, i): RoutineItem => ({
        id: `d${position + 1}-${i}`, dayId: `d${position + 1}`, position: i, block: 'Fuerza', name: 'Sentadilla', sets: 3, reps: '5',
        alternatives: [], ...(targetLoad === undefined ? {} : { targetLoad }), ...stamp,
      })),
    })),
  }
}

const today = new Date('2026-10-26T12:00:00.000Z')
/** Activated 14 days ago: by date it is week 3. */
const activatedAt = '2026-10-12T12:00:00.000Z'

test('routineWeek: sin duración ni cargas por semana con porcentaje, la rutina no usa semanas', () => {
  expect(routineWeek(tree({}), false, today)).toBeUndefined()
  expect(routineWeek(tree({ currentWeek: 3, activatedAt }, [['75%', '60 kg']]), true, today)).toBeUndefined()
  // without any percentage it is text and does not count
  expect(routineWeek(tree({}, [['Sem 1-2: 60 kg · Sem 3-4: 65 kg']]), true, today)).toBeUndefined()
})

test('lastWeek: la mayor entre la duración y la que nombren las cargas con porcentaje; 0 si no usa semanas', () => {
  expect(lastWeek(undefined, ['75%', undefined, 'Sem 1-4: 60 kg'])).toBe(0)
  expect(lastWeek(undefined, ['Sem 1-2: 70%', 'Sem 1-2: 70% · Sem 3-5: 75%'])).toBe(5)
  expect(lastWeek(8, ['Sem 1-4: 70%'])).toBe(8)
  // the last segment counts even if it is not a percentage
  expect(lastWeek(3, ['Sem 1-4: 70% · Sem 5: 70 kg'])).toBe(5)
})

test('routineWeek: la elegida queda entre 1 y la última y no depende de la fecha', () => {
  expect(routineWeek(tree({ durationWeeks: 6, currentWeek: 2, activatedAt }), true, today)).toEqual({ week: 2, of: 6, chosen: true, ask: false })
  expect(routineWeek(tree({ durationWeeks: 6, currentWeek: 9 }), true, today)).toMatchObject({ week: 6, of: 6 })
  expect(routineWeek(tree({ durationWeeks: 6, currentWeek: 0 }), true, today)).toMatchObject({ week: 1, of: 6 })
})

test('routineWeek: sin elegir y con sesiones hechas, con duración se propone la semana por fecha y se pregunta', () => {
  expect(routineWeek(tree({ durationWeeks: 6, activatedAt }), true, today)).toEqual({ week: 3, of: 6, chosen: false, ask: true })
  // capped at the duration, like the one the app had been showing
  expect(routineWeek(tree({ durationWeeks: 2, activatedAt }, [['Sem 1-4: 70%']]), true, today)).toMatchObject({ week: 2, of: 4 })
  expect(routineWeek(tree({ durationWeeks: 6 }), true, today)).toMatchObject({ week: 1, ask: true })
  expect(routineWeek(tree({ durationWeeks: 6, activatedAt: '2026-11-30T00:00:00.000Z' }), true, today)).toMatchObject({ week: 1 })
})

test('routineWeek: sin duración la propuesta es la 1', () => {
  expect(routineWeek(tree({ activatedAt }, [['Sem 1-2: 70% · Sem 3-4: 75%']]), true, today)).toEqual({ week: 1, of: 4, chosen: false, ask: true })
})

test('routineWeek: sin sesiones hechas, o con una sola semana, vale la 1 y no se pregunta', () => {
  expect(routineWeek(tree({ durationWeeks: 6, activatedAt }), false, today)).toEqual({ week: 1, of: 6, chosen: false, ask: false })
  expect(routineWeek(tree({ durationWeeks: 1, activatedAt }), true, today)).toEqual({ week: 1, of: 1, chosen: false, ask: false })
})

const done = (id: string, dayId: string, week: number | undefined, finishedAt?: string, routineId = 'r1'): Session =>
  ({ ...session(id, dayId, finishedAt), routineId, ...(week === undefined ? {} : { week }) })
const two = [[undefined], [undefined]]
const at = (day: number, hour = 10) => `2026-10-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000Z`

test('weekCompletedAt: todos los días con ejercicios hechos con esa semana; devuelve el final de la que la completó', () => {
  const monday = done('s1', 'd1', 2, at(11))
  const tuesday = done('s2', 'd2', 2, at(12))
  const again = done('s3', 'd1', 2, at(14))
  expect(weekCompletedAt(tree({}, two), [again, tuesday, monday], 2)).toBe(at(12))
  expect(weekCompletedAt(tree({}, two), [monday], 2)).toBeUndefined()
  expect(weekCompletedAt(tree({}, two), [], 2)).toBeUndefined()
  // a day without exercises is not required
  expect(weekCompletedAt(tree({}, [[undefined], []]), [monday], 2)).toBe(at(11))
})

test('weekCompletedAt: no cuentan las de otra semana, sin semana, abiertas, de otra rutina ni las de antes del corte', () => {
  const monday = done('s1', 'd1', 2, at(11))
  for (const tuesday of [
    done('s2', 'd2', 1, at(12)), done('s2', 'd2', undefined, at(12)), done('s2', 'd2', 2), done('s2', 'd2', 2, at(12), 'r2'),
  ]) expect(weekCompletedAt(tree({}, two), [monday, tuesday], 2)).toBeUndefined()

  const tuesday = done('s2', 'd2', 2, at(12))
  expect(weekCompletedAt(tree({ weekCutAt: at(11) }, two), [monday, tuesday], 2)).toBeUndefined()
  expect(weekCompletedAt(tree({ weekCutAt: at(10) }, two), [monday, tuesday], 2)).toBe(at(12))
  // the cutoff and the finish time are compared as dates, not as text
  expect(weekCompletedAt(tree({ weekCutAt: '2026-10-11T08:00:00-03:00' }, two), [monday, tuesday], 2)).toBeUndefined()
})

test('weekCompletedAt: sin días con ejercicios no hay semana completa', () => {
  expect(weekCompletedAt(tree({}, []), [], 1)).toBeUndefined()
  expect(weekCompletedAt(tree({}, [[]]), [done('s1', 'd1', 1, at(11))], 1)).toBeUndefined()
})

const four = [[undefined], [undefined], [undefined], [undefined]]
const chosen = { week: 2, of: 4, chosen: true, ask: false }
const next = (sessions: Session[], routine: Partial<Routine> = {}, loads: Array<Array<string | undefined>> = four, shown = chosen) =>
  nextDayId(tree(routine, loads), sessions, shown)

test('nextDayId: el siguiente al último hecho esta semana, entre los que faltan, volviendo al primero', () => {
  expect(next([done('s1', 'd1', 2, at(11))])).toBe('d2')
  // skipped 2
  expect(next([done('s1', 'd1', 2, at(11)), done('s2', 'd3', 2, at(12))])).toBe('d4')
  expect(next([done('s1', 'd3', 2, at(11)), done('s2', 'd4', 2, at(12))])).toBe('d1')
  // skips those already done
  expect(next([done('s1', 'd1', 2, at(11)), done('s2', 'd2', 2, at(12)), done('s3', 'd4', 2, at(13)), done('s4', 'd1', 2, at(14))])).toBe('d3')
})

test('nextDayId: sin ninguno hecho esta semana, el primero', () => {
  expect(next([done('s1', 'd2', 1, at(11))])).toBe('d1')
  expect(next([])).toBe('d1')
  expect(next([done('s1', 'd2', 2, at(11))], { weekCutAt: at(12) })).toBe('d1')
})

test('nextDayId: con la semana completa sin contestar, el siguiente al último hecho', () => {
  expect(next([done('s1', 'd2', 2, at(11)), done('s2', 'd1', 2, at(12))], {}, two)).toBe('d2')
})

test('nextDayId: saltea los días sin ejercicios', () => {
  const loads = [[], [undefined], [], [undefined]]
  expect(next([], {}, loads)).toBe('d2')
  expect(next([done('s1', 'd2', 2, at(11))], {}, loads)).toBe('d4')
  // the last one done was emptied afterwards
  expect(next([done('s1', 'd3', 2, at(11))], {}, loads)).toBe('d4')
  expect(next([done('s1', 'd2', 2, at(11)), done('s2', 'd4', 2, at(12))], {}, loads)).toBe('d2')
})

test('nextDayId: sin semana elegida, sin semanas o con la última sesión sin semana, la regla de siempre', () => {
  const sessions = [done('s1', 'd3', 2, at(11))]
  expect(next(sessions, {}, four, { ...chosen, chosen: false })).toBe('d4')
  expect(nextDayId(tree({}, four), sessions, undefined)).toBe('d4')
  expect(next([done('s1', 'd1', 2, at(11)), done('s2', 'd3', undefined, at(12))])).toBe('d4')
  // no day with exercises
  expect(next([done('s1', 'd1', 2, at(11))], {}, [[], []])).toBe('d2')
})
