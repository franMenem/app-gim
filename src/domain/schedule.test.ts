import { lastDoneByDay, planWeek, suggestedDayId } from './schedule'
import type { Routine, RoutineDay, Session } from './types'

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
const today = new Date('2026-10-20T12:00:00.000Z')

test('planWeek: activada hace 8 días → semana 2 de 6', () => {
  expect(planWeek(routine({ durationWeeks: 6, activatedAt: '2026-10-12T12:00:00.000Z' }), today)).toEqual({ week: 2, of: 6 })
})

test('planWeek: el día de la activación es la semana 1 y la semana cambia a los 7 días justos', () => {
  expect(planWeek(routine({ durationWeeks: 6, activatedAt: '2026-10-20T12:00:00.000Z' }), today)).toEqual({ week: 1, of: 6 })
  expect(planWeek(routine({ durationWeeks: 6, activatedAt: '2026-10-14T12:00:01.000Z' }), today)).toEqual({ week: 1, of: 6 })
  expect(planWeek(routine({ durationWeeks: 6, activatedAt: '2026-10-13T12:00:00.000Z' }), today)).toEqual({ week: 2, of: 6 })
})

test('planWeek: con tope en la duración', () => {
  expect(planWeek(routine({ durationWeeks: 6, activatedAt: '2026-06-01T12:00:00.000Z' }), today)).toEqual({ week: 6, of: 6 })
})

test('planWeek: sin duración o sin fecha de activación → undefined', () => {
  expect(planWeek(routine({ activatedAt: '2026-10-12T12:00:00.000Z' }), today)).toBeUndefined()
  expect(planWeek(routine({ durationWeeks: 6 }), today)).toBeUndefined()
})
