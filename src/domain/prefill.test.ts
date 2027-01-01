import type { PlannedLoad } from './load'
import { prefillFor } from './prefill'
import type { SetLog } from './types'

function log(setNumber: number, extra: Partial<SetLog> = {}): SetLog {
  return {
    id: `l${setNumber}`, sessionId: 's0', itemId: 'i1', exerciseName: 'Sentadilla', exerciseKey: 'sentadilla', setNumber,
    doneAt: '2026-10-13T10:00:00.000Z', createdAt: '2026-10-13T10:00:00.000Z', updatedAt: '2026-10-13T10:00:00.000Z', ...extra,
  }
}

test('prefills set n from the last session', () => {
  const logs = [log(1, { weightKg: 75, reps: 5 }), log(2, { weightKg: 77.5, reps: 5 })]
  expect(prefillFor('5', 2, logs)).toEqual({ weightKg: 77.5, reps: 5 })
  expect(prefillFor('5', 1, logs)).toEqual({ weightKg: 75, reps: 5 })
})

test('if the last session had fewer sets, uses its last set', () => {
  const logs = [log(1, { weightKg: 75, reps: 5 }), log(2, { weightKg: 77.5, reps: 4 })]
  expect(prefillFor('5', 4, logs)).toEqual({ weightKg: 77.5, reps: 4 })
})

test('if set n was not done but others were, uses the closest earlier one', () => {
  const logs = [log(1, { weightKg: 70, reps: 8 }), log(3, { weightKg: 80, reps: 6 })]
  expect(prefillFor('8', 2, logs)).toEqual({ weightKg: 70, reps: 8 })
})

test('with history without weight (bodyweight) prefills only the reps', () => {
  expect(prefillFor('8-10', 1, [log(1, { reps: 9 })])).toEqual({ reps: 9 })
})

test('with history by duration prefills the duration', () => {
  expect(prefillFor('30 seg', 1, [log(1, { durationSeconds: 45 })])).toEqual({ durationSeconds: 45 })
})

test('if the set in the history has neither reps nor duration, takes them from reps and keeps the weight', () => {
  expect(prefillFor('6 c/lado', 1, [log(1, { weightKg: 20 })])).toEqual({ weightKg: 20, reps: 6 })
})

test('without history: reps from reps and an empty weight', () => {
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

test('with a percentage and a 1RM, the kilos come from the 1RM and the reps from the routine', () => {
  expect(prefillFor('5', 1, lastTime, ready)).toEqual({ weightKg: 75, reps: 5 })
  expect(prefillFor('5', 3, [], ready)).toEqual({ weightKg: 75, reps: 5 })
})

test('noMax: weight from the last session and reps from the routine', () => {
  expect(prefillFor('5', 1, lastTime, noMax)).toEqual({ weightKg: 60, reps: 5 })
  expect(prefillFor('5', 1, [], noMax)).toEqual({ reps: 5 })
})

test('with no percentage for today, the last session wins', () => {
  expect(prefillFor('5', 1, lastTime, none)).toEqual({ weightKg: 60, reps: 8 })
})

test('with a percentage, if the routine asks for time only the duration comes out, and vice versa', () => {
  expect(prefillFor('30 seg', 1, lastTime, ready)).toEqual({ weightKg: 75, durationSeconds: 30 })
  expect(prefillFor('5', 1, [log(1, { durationSeconds: 45 })], ready)).toEqual({ weightKg: 75, reps: 5 })
})

test('with a percentage and a routine without a number, the reps or duration of the last session remain', () => {
  expect(prefillFor('AMRAP', 1, lastTime, ready)).toEqual({ weightKg: 75, reps: 8 })
  expect(prefillFor('AMRAP', 1, [log(1, { durationSeconds: 45 })], noMax)).toEqual({ durationSeconds: 45 })
  expect(prefillFor('AMRAP', 1, [], ready)).toEqual({ weightKg: 75 })
})

test('with a percentage, the first number of a rep range is used', () => {
  expect(prefillFor('8-10', 1, [log(1, { weightKg: 60, reps: 10 })], ready)).toEqual({ weightKg: 75, reps: 8 })
})

const steps: PlannedLoad = {
  state: 'ready', percent: { low: 70, steps: [70, 75, 80] }, weekly: false, maxKg: 61, lowKg: 42.5, stepsKg: [42.5, 45, 50],
}

test.each([[1, 42.5], [2, 45], [3, 50], [4, 50]])('with one percentage per set, set %d gets %d kg', (setNumber, weightKg) => {
  expect(prefillFor('5', setNumber, [log(1, { weightKg: 60, reps: 8 })], steps)).toEqual({ weightKg, reps: 5 })
})

test('with a list and no 1RM, each set takes the weight of that set from last time', () => {
  const noMax: PlannedLoad = { state: 'noMax', percent: { low: 70, steps: [70, 75] }, weekly: false }
  const logs = [log(1, { weightKg: 60, reps: 8 }), log(2, { weightKg: 65, reps: 8 })]
  expect(prefillFor('5', 1, logs, noMax)).toEqual({ weightKg: 60, reps: 5 })
  expect(prefillFor('5', 2, logs, noMax)).toEqual({ weightKg: 65, reps: 5 })
})
