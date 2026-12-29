import { lastDoneByDay, routineWeek, suggestedDayId, weekDone } from './schedule'
import type { Routine, RoutineDay, RoutineItem, RoutineTree, Session } from './types'

const stamp = { createdAt: '2026-09-01T00:00:00.000Z', updatedAt: '2026-09-01T00:00:00.000Z' }
function day(id: string, position: number): RoutineDay { return { id, routineId: 'r1', position, name: id, ...stamp } }
function session(id: string, dayId: string, finishedAt?: string): Session {
  return { id, routineId: 'r1', dayId, startedAt: '2026-10-01T09:00:00.000Z', finishedAt, overrides: { swaps: {}, joins: [] }, ...stamp }
}
// Se pasan desordenados a propósito: el orden de la rutina es `position`.
const days = [day('mie', 3), day('lun', 1), day('mar', 2)]

test('día sugerido: sin sesiones, el primero de la rutina', () => {
  expect(suggestedDayId(days, [])).toBe('lun')
  expect(suggestedDayId([], [])).toBeUndefined()
})

test('día sugerido: el siguiente al último terminado, volviendo al primero después del último', () => {
  const lunes = session('s1', 'lun', '2026-10-06T10:00:00.000Z')
  const martes = session('s2', 'mar', '2026-10-07T10:00:00.000Z')
  const miercoles = session('s3', 'mie', '2026-10-08T10:00:00.000Z')
  expect(suggestedDayId(days, [lunes])).toBe('mar')
  expect(suggestedDayId(days, [lunes, martes])).toBe('mie')
  expect(suggestedDayId(days, [lunes, martes, miercoles])).toBe('lun')
})

test('día sugerido: cuenta el último por fecha, no por el orden del arreglo, y no mira sesiones abiertas ni de otra rutina', () => {
  const viejo = session('s1', 'mie', '2026-10-01T10:00:00.000Z')
  const nuevo = session('s2', 'lun', '2026-10-08T10:00:00.000Z')
  const abierta = session('s3', 'mar')
  const otraRutina = session('s4', 'otro-dia', '2026-10-20T10:00:00.000Z')
  expect(suggestedDayId(days, [nuevo, viejo, abierta, otraRutina])).toBe('mar')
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
/** Un árbol con un día por cada lista de cargas; una lista vacía es un día sin ejercicios. */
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

test('routineWeek: sin duración ni cargas por semana, la rutina no usa semanas', () => {
  expect(routineWeek(tree({}))).toBeUndefined()
  expect(routineWeek(tree({ currentWeek: 3, activatedAt: '2026-10-12T12:00:00.000Z' }, [['75%', '60 kg']]))).toBeUndefined()
})

test('routineWeek: la semana es la elegida y, sin elegir, la 1; no depende de la fecha', () => {
  expect(routineWeek(tree({ durationWeeks: 6, activatedAt: '2020-01-01T00:00:00.000Z' }))).toEqual({ week: 1, of: 6 })
  expect(routineWeek(tree({ durationWeeks: 6, currentWeek: 3 }))).toEqual({ week: 3, of: 6 })
})

test('routineWeek: la elegida queda entre 1 y la última', () => {
  expect(routineWeek(tree({ durationWeeks: 6, currentWeek: 9 }))).toEqual({ week: 6, of: 6 })
  expect(routineWeek(tree({ durationWeeks: 6, currentWeek: 0 }))).toEqual({ week: 1, of: 6 })
})

test('routineWeek: sin duración, la última es la mayor que nombran las cargas por semana', () => {
  expect(routineWeek(tree({ currentWeek: 4 }, [['Sem 1-2: 70%'], [undefined, 'Sem 1-2: 70% · Sem 3-5: 75%']]))).toEqual({ week: 4, of: 5 })
})

test('routineWeek: vale la mayor entre la duración y las cargas', () => {
  expect(routineWeek(tree({ durationWeeks: 8 }, [['Sem 1-4: 70%']]))).toEqual({ week: 1, of: 8 })
  // el último tramo cuenta aunque no sea un porcentaje
  expect(routineWeek(tree({ durationWeeks: 3 }, [['Sem 1-4: 70% · Sem 5: 70 kg']]))).toEqual({ week: 1, of: 5 })
})

const done = (id: string, dayId: string, finishedAt?: string, routineId = 'r1'): Session => ({ ...session(id, dayId, finishedAt), routineId })
const two = [[undefined], [undefined]]
const since = { activatedAt: '2026-10-01T00:00:00.000Z', weekStartedAt: '2026-10-10T00:00:00.000Z' }

test('weekDone: todos los días con ejercicios terminados después del comienzo de la semana', () => {
  const lunes = done('s1', 'd1', '2026-10-11T10:00:00.000Z')
  const martes = done('s2', 'd2', '2026-10-12T10:00:00.000Z')
  expect(weekDone(tree(since, two), [lunes, martes])).toBe(true)
  expect(weekDone(tree(since, two), [lunes])).toBe(false)
  expect(weekDone(tree(since, two), [])).toBe(false)
  // un día sin ejercicios no se pide
  expect(weekDone(tree(since, [[undefined], []]), [lunes])).toBe(true)
})

test('weekDone: no cuentan las de antes del comienzo, las abiertas ni las de otra rutina', () => {
  const lunes = done('s1', 'd1', '2026-10-11T10:00:00.000Z')
  expect(weekDone(tree(since, two), [lunes, done('s2', 'd2', '2026-10-09T10:00:00.000Z')])).toBe(false)
  expect(weekDone(tree(since, two), [lunes, done('s2', 'd2', since.weekStartedAt)])).toBe(false)
  expect(weekDone(tree(since, two), [lunes, done('s2', 'd2')])).toBe(false)
  expect(weekDone(tree(since, two), [lunes, done('s2', 'd2', '2026-10-12T10:00:00.000Z', 'r2')])).toBe(false)
})

test('weekDone: sin comienzo de semana cuenta desde la activación y, sin ninguno, cuentan todas', () => {
  const vieja = [done('s1', 'd1', '2026-09-20T10:00:00.000Z')]
  expect(weekDone(tree({ activatedAt: '2026-10-01T00:00:00.000Z' }), vieja)).toBe(false)
  expect(weekDone(tree({}), vieja)).toBe(true)
})

test('weekDone: sin días con ejercicios no hay semana completa', () => {
  expect(weekDone(tree({}, []), [])).toBe(false)
  expect(weekDone(tree({}, [[]]), [done('s1', 'd1', '2026-10-11T10:00:00.000Z')])).toBe(false)
})
