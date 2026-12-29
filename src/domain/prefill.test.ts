import type { PlannedLoad } from './load'
import { prefillFor } from './prefill'
import type { SetLog } from './types'

function log(setNumber: number, extra: Partial<SetLog> = {}): SetLog {
  return {
    id: `l${setNumber}`, sessionId: 's0', itemId: 'i1', exerciseName: 'Sentadilla', exerciseKey: 'sentadilla', setNumber,
    doneAt: '2026-10-13T10:00:00.000Z', createdAt: '2026-10-13T10:00:00.000Z', updatedAt: '2026-10-13T10:00:00.000Z', ...extra,
  }
}

test('precarga la serie n de la última sesión', () => {
  const logs = [log(1, { weightKg: 75, reps: 5 }), log(2, { weightKg: 77.5, reps: 5 })]
  expect(prefillFor('5', 2, logs)).toEqual({ weightKg: 77.5, reps: 5 })
  expect(prefillFor('5', 1, logs)).toEqual({ weightKg: 75, reps: 5 })
})

test('si la última sesión tuvo menos series, usa su última serie', () => {
  const logs = [log(1, { weightKg: 75, reps: 5 }), log(2, { weightKg: 77.5, reps: 4 })]
  expect(prefillFor('5', 4, logs)).toEqual({ weightKg: 77.5, reps: 4 })
})

test('si la serie n no se hizo pero hubo otras, usa la anterior más cercana', () => {
  const logs = [log(1, { weightKg: 70, reps: 8 }), log(3, { weightKg: 80, reps: 6 })]
  expect(prefillFor('8', 2, logs)).toEqual({ weightKg: 70, reps: 8 })
})

test('con historial sin peso (peso corporal) precarga solo las repeticiones', () => {
  expect(prefillFor('8-10', 1, [log(1, { reps: 9 })])).toEqual({ reps: 9 })
})

test('con historial por duración precarga la duración', () => {
  expect(prefillFor('30 seg', 1, [log(1, { durationSeconds: 45 })])).toEqual({ durationSeconds: 45 })
})

test('si la serie del historial no tiene repeticiones ni duración, las toma de reps y conserva el peso', () => {
  expect(prefillFor('6 c/lado', 1, [log(1, { weightKg: 20 })])).toEqual({ weightKg: 20, reps: 6 })
})

test('sin historial: repeticiones desde reps y peso vacío', () => {
  expect(prefillFor('6 c/lado', 1, [])).toEqual({ reps: 6 })
  expect(prefillFor('8-10', 3, [])).toEqual({ reps: 8 })
  expect(prefillFor('30 seg', 1, [])).toEqual({ durationSeconds: 30 })
  expect(prefillFor('2 min', 1, [])).toEqual({ durationSeconds: 120 })
  expect(prefillFor('AMRAP', 1, [])).toEqual({})
})

const ready: PlannedLoad = { state: 'ready', percent: { low: 75 }, weekly: false, maxKg: 100, lowKg: 75 }
const noMax: PlannedLoad = { state: 'noMax', percent: { low: 75 }, weekly: false }
const none: PlannedLoad = { state: 'none' }
const lastTime = [log(1, { weightKg: 60, reps: 8 })]

test('con porcentaje y RM, los kilos salen del RM y las repeticiones de la rutina', () => {
  expect(prefillFor('5', 1, lastTime, ready)).toEqual({ weightKg: 75, reps: 5 })
  expect(prefillFor('5', 3, [], ready)).toEqual({ weightKg: 75, reps: 5 })
})

test('noMax: peso de la última sesión y repeticiones de la rutina', () => {
  expect(prefillFor('5', 1, lastTime, noMax)).toEqual({ weightKg: 60, reps: 5 })
  expect(prefillFor('5', 1, [], noMax)).toEqual({ reps: 5 })
})

test('sin porcentaje para hoy manda la última sesión', () => {
  expect(prefillFor('5', 1, lastTime, none)).toEqual({ weightKg: 60, reps: 8 })
})

test('con porcentaje, si la rutina pide tiempo sale solo la duración, y al revés', () => {
  expect(prefillFor('30 seg', 1, lastTime, ready)).toEqual({ weightKg: 75, durationSeconds: 30 })
  expect(prefillFor('5', 1, [log(1, { durationSeconds: 45 })], ready)).toEqual({ weightKg: 75, reps: 5 })
})

test('con porcentaje y una rutina sin número quedan las repeticiones o la duración de la última sesión', () => {
  expect(prefillFor('AMRAP', 1, lastTime, ready)).toEqual({ weightKg: 75, reps: 8 })
  expect(prefillFor('AMRAP', 1, [log(1, { durationSeconds: 45 })], noMax)).toEqual({ durationSeconds: 45 })
  expect(prefillFor('AMRAP', 1, [], ready)).toEqual({ weightKg: 75 })
})

test('con porcentaje, de un rango de repeticiones va el primer número', () => {
  expect(prefillFor('8-10', 1, [log(1, { weightKg: 60, reps: 10 })], ready)).toEqual({ weightKg: 75, reps: 8 })
})

const steps: PlannedLoad = {
  state: 'ready', percent: { low: 70, steps: [70, 75, 80] }, weekly: false, maxKg: 61, lowKg: 42.5, stepsKg: [42.5, 45, 50],
}

test.each([[1, 42.5], [2, 45], [3, 50], [4, 50]])('con un porcentaje por serie, la serie %d va con %d kg', (setNumber, weightKg) => {
  expect(prefillFor('5', setNumber, [log(1, { weightKg: 60, reps: 8 })], steps)).toEqual({ weightKg, reps: 5 })
})

test('con una lista y sin RM, cada serie toma el peso de esa serie la última vez', () => {
  const noMax: PlannedLoad = { state: 'noMax', percent: { low: 70, steps: [70, 75] }, weekly: false }
  const logs = [log(1, { weightKg: 60, reps: 8 }), log(2, { weightKg: 65, reps: 8 })]
  expect(prefillFor('5', 1, logs, noMax)).toEqual({ weightKg: 60, reps: 5 })
  expect(prefillFor('5', 2, logs, noMax)).toEqual({ weightKg: 65, reps: 5 })
})
