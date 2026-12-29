import { bestEstimate, closingProposals, currentMax, currentMaxes, estimateMax, estimatePoints, nextSetAt, proposalFor } from './rm'
import { emptyOverrides } from './overrides'
import { exerciseKey } from './text'
import type { ExerciseMax, RoutineItem, SetLog } from './types'

const NOW = new Date('2026-12-28T20:00:00.000Z')
const TODAY = '2026-12-28T19:00:00.000Z'
let next = 0

function set(weightKg: number | undefined, reps: number | undefined, extra: Partial<SetLog> = {}): SetLog {
  const name = extra.exerciseName ?? 'Sentadilla'
  return {
    id: `l${next++}`, sessionId: 's1', itemId: 'i1', exerciseName: name, exerciseKey: exerciseKey(name), setNumber: 1,
    weightKg, reps, doneAt: TODAY, createdAt: TODAY, updatedAt: TODAY, ...extra,
  }
}

function max(weightKg: number, setAt: string, extra: Partial<ExerciseMax> = {}): ExerciseMax {
  const name = extra.exerciseName ?? 'Sentadilla'
  return {
    id: `m${next++}`, exerciseName: name, exerciseKey: exerciseKey(name), weightKg, source: 'manual', setAt,
    createdAt: setAt, updatedAt: setAt, ...extra,
  }
}

function item(id: string, name: string, position: number, targetLoad?: string): RoutineItem {
  return { id, dayId: 'd1', position, block: 'A', name, sets: 3, reps: '5', targetLoad, alternatives: [],
    createdAt: TODAY, updatedAt: TODAY }
}

test.each([
  [55, 5, 64], [100, 1, 100], [61.3, 1, 61.3], [60, 10, 80], [60, 11, 82], [60, 20, 100], [20, 3, 22],
  // 45 × 34/30 = 51 justo
  [45, 4, 51],
])('estima %d kg × %d en %d', (kg, reps, expected) => {
  expect(estimateMax(kg, reps)).toBe(expected)
})

test.each([[60, 21], [60, 0], [0, 5], [-5, 5]])('no estima %d kg × %d', (kg, reps) => {
  expect(estimateMax(kg, reps)).toBeUndefined()
})

test('bestEstimate toma la más alta de 1 a 10 repeticiones', () => {
  const best = set(55, 5, { doneAt: '2026-12-27T10:00:00.000Z' })
  expect(bestEstimate([set(50, 5), best, set(40, 15)])).toEqual(
    { kg: 64, weightKg: 55, reps: 5, doneAt: '2026-12-27T10:00:00.000Z', rough: false })
})

test('bestEstimate usa las de 11 a 20 solo si no hay otras, y lo marca', () => {
  expect(bestEstimate([set(40, 11), set(40, 20), set(40, 21)])).toMatchObject({ kg: 66.5, reps: 20, rough: true })
})

test('una serie larga con más peso que la estimación corta vale, marcada', () => {
  expect(bestEstimate([set(20, 5), set(60, 12)])).toMatchObject({ kg: 84, weightKg: 60, rough: true })
  // con el mismo peso que la estimación no alcanza
  expect(bestEstimate([set(30, 1), set(30, 12)])).toMatchObject({ kg: 30, rough: false })
})

test('bestEstimate ignora series sin peso, sin repeticiones o con duración', () => {
  expect(bestEstimate([set(undefined, 5), set(0, 5), set(60, undefined), set(60, 5, { durationSeconds: 30 }), set(60, 25)])).toBeUndefined()
  expect(bestEstimate([])).toBeUndefined()
})

test('vale el RM con setAt más nuevo y, a igualdad, el id mayor', () => {
  const old = max(70, '2026-12-01T10:00:00.000Z', { id: 'z' })
  const a = max(60, '2026-12-10T10:00:00.000Z', { id: 'a' })
  const b = max(61, '2026-12-10T10:00:00.000Z', { id: 'b' })
  expect(currentMax([b, old, a])).toBe(b)
  expect(currentMax([a, b])).toBe(b)
  expect(currentMax([])).toBeUndefined()
})

test('currentMaxes agrupa por ejercicio', () => {
  const squat = max(100, '2026-12-10T10:00:00.000Z')
  const bench = max(60, '2026-12-01T10:00:00.000Z', { exerciseName: 'Press Banca' })
  const older = max(90, '2026-11-01T10:00:00.000Z')
  expect(currentMaxes([older, squat, bench])).toEqual(new Map([['sentadilla', squat], ['press banca', bench]]))
})

test('nextSetAt es ahora, o 1 ms después del vigente si el reloj del otro adelanta', () => {
  expect(nextSetAt(NOW, undefined)).toBe('2026-12-28T20:00:00.000Z')
  expect(nextSetAt(NOW, max(60, '2026-12-01T10:00:00.000Z'))).toBe('2026-12-28T20:00:00.000Z')
  expect(nextSetAt(NOW, max(60, '2026-12-28T20:00:00.000Z'))).toBe('2026-12-28T20:00:00.001Z')
  expect(nextSetAt(NOW, max(60, '2026-12-29T10:00:00.000Z'))).toBe('2026-12-29T10:00:00.001Z')
})

test('proposalFor propone solo si supera al RM vigente', () => {
  const current = max(64, '2026-12-01T10:00:00.000Z')
  expect(proposalFor([set(55, 5)], current, NOW)).toBeUndefined()
  expect(proposalFor([set(60, 5)], current, NOW)).toMatchObject({ kg: 70 })
})

test('con RM solo mira las series hechas después de cargarlo', () => {
  const current = max(60, '2026-12-10T10:00:00.000Z')
  const before = set(100, 5, { doneAt: '2026-12-10T09:59:59.999Z' })
  const same = set(100, 5, { doneAt: '2026-12-10T10:00:00.000Z' })
  expect(proposalFor([before, same], current, NOW)).toBeUndefined()
  expect(proposalFor([before, set(55, 5, { doneAt: '2026-12-10T10:00:00.001Z' })], current, NOW)).toMatchObject({ kg: 64 })
})

test('sin RM mira las series de los últimos 90 días', () => {
  const old = set(100, 5, { doneAt: '2026-09-29T19:59:59.000Z' })
  const limit = set(55, 5, { doneAt: '2026-09-29T20:00:00.000Z' })
  expect(proposalFor([old], undefined, NOW)).toBeUndefined()
  expect(proposalFor([old, limit], undefined, NOW)).toMatchObject({ kg: 64 })
})

test('estimatePoints da una por sesión, de la más vieja a la más nueva, con la fecha de la sesión', () => {
  const logs = [
    set(60, 5, { sessionId: 'b', doneAt: '2026-12-20T10:10:00.000Z' }),
    set(40, 15, { sessionId: 'a', doneAt: '2026-12-10T10:00:00.000Z' }),
    set(undefined, 8, { sessionId: 'b', doneAt: '2026-12-20T10:00:00.000Z' }),
    set(undefined, 8, { sessionId: 'c', doneAt: '2026-12-22T10:00:00.000Z' }),
  ]
  expect(estimatePoints(logs)).toEqual([
    { date: '2026-12-10T10:00:00.000Z', value: 60, unit: 'kg', rough: true },
    { date: '2026-12-20T10:00:00.000Z', value: 70, unit: 'kg', rough: false },
  ])
})

test('estimatePoints se queda con las últimas 12 sesiones', () => {
  const logs = Array.from({ length: 14 }, (_, i) =>
    set(10 + i, 1, { sessionId: `s${i}`, doneAt: `2026-12-${String(i + 1).padStart(2, '0')}T10:00:00.000Z` }))
  const points = estimatePoints(logs)
  expect(points.map((p) => p.value)).toEqual([12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23])
})

const close = (items: RoutineItem[], logs: SetLog[], maxes: ExerciseMax[] = []) =>
  closingProposals({ items, overrides: emptyOverrides, logs, maxes: currentMaxes(maxes), now: NOW })

test('al cerrar propone en ejercicios con RM o con porcentaje, en el orden de la rutina', () => {
  const current = max(50, '2026-12-01T10:00:00.000Z', { exerciseName: 'Remo' })
  const items = [item('i2', 'Remo', 2), item('i1', 'Sentadilla', 1, '75%'), item('i3', 'Curl', 3, '12 kg')]
  const logs = [
    set(55, 5, { itemId: 'i2', exerciseName: 'Remo' }),
    set(55, 5, { itemId: 'i1' }),
    set(12, 8, { itemId: 'i3', exerciseName: 'Curl' }),
  ]
  expect(close(items, logs, [current])).toEqual([
    { key: 'sentadilla', name: 'Sentadilla', current: undefined,
      estimate: { kg: 64, weightKg: 55, reps: 5, doneAt: TODAY, rough: false }, targetLoads: ['75%'] },
    { key: 'remo', name: 'Remo', current,
      estimate: { kg: 64, weightKg: 55, reps: 5, doneAt: TODAY, rough: false }, targetLoads: [] },
  ])
})

test('al cerrar no propone estimaciones poco precisas ni las que no superan al RM', () => {
  const items = [item('i1', 'Sentadilla', 1, '75%')]
  expect(close(items, [set(40, 15)])).toEqual([])
  expect(close(items, [set(55, 5)], [max(64, '2026-12-01T10:00:00.000Z')])).toEqual([])
  expect(close(items, [])).toEqual([])
})

test('lo hecho en lugar de un ejercicio con porcentaje cuenta como que lo lleva', () => {
  const items = [item('i1', 'Sentadilla', 1, '75%')]
  const logs = [set(40, 5, { exerciseName: 'Prensa' })]
  expect(closingProposals({ items, overrides: { swaps: { i1: 'Prensa' }, joins: [] }, logs, maxes: new Map(), now: NOW }))
    .toMatchObject([{ key: 'prensa', name: 'Prensa', targetLoads: ['75%'] }])
})

test('el mismo ejercicio dos veces da una sola propuesta con sus cargas', () => {
  const items = [item('i1', 'Sentadilla', 1, '75%'), item('i2', 'Curl', 2), item('i3', 'sentadilla', 3, '60%')]
  const logs = [set(55, 5, { itemId: 'i1' }), set(60, 5, { itemId: 'i3', exerciseName: 'sentadilla' })]
  expect(close(items, logs)).toMatchObject([{ key: 'sentadilla', estimate: { kg: 70 }, targetLoads: ['75%', '60%'] }])
})

test('una serie de un ejercicio que ya no está en la rutina propone si tiene RM', () => {
  const current = max(50, '2026-12-01T10:00:00.000Z')
  expect(close([], [set(55, 5, { itemId: undefined })], [current])).toMatchObject([{ key: 'sentadilla', targetLoads: [] }])
})
