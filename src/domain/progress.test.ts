import { offersMax, progressGroups } from './progress'
import { exerciseKey } from './text'
import type { ExerciseMax, RoutineItem, RoutineTree, SetLog } from './types'

const now = new Date('2026-12-28T12:00:00.000Z')
const DAY = 24 * 60 * 60 * 1000
const ago = (days: number, seconds = 0) => new Date(now.getTime() - days * DAY + seconds * 1000).toISOString()

let n = 0
function log(name: string, sessionId: string, doneAt: string, extra: Partial<SetLog> = {}): SetLog {
  n += 1
  return {
    id: `l${n}`, sessionId, exerciseName: name, exerciseKey: exerciseKey(name), setNumber: 1, doneAt,
    createdAt: doneAt, updatedAt: doneAt, ...extra,
  }
}

function tree(...days: Array<Array<{ name: string; targetLoad?: string }>>): RoutineTree {
  const stamp = ago(100)
  return {
    routine: { id: 'r', name: 'R', formatVersion: 1, isActive: true, createdAt: stamp, updatedAt: stamp },
    days: days.map((items, d) => ({
      id: `d${d}`, routineId: 'r', position: d, name: `Día ${d}`, createdAt: stamp, updatedAt: stamp,
      items: items.map((item, i): RoutineItem => ({
        id: `i${d}-${i}`, dayId: `d${d}`, position: i, block: 'B', sets: 3, reps: '5', alternatives: [],
        createdAt: stamp, updatedAt: stamp, ...item,
      })),
    })),
  }
}

const maxes = (...rows: Array<[string, number, string?]>) => new Map(rows.map(([name, weightKg, setAt]): [string, ExerciseMax] => {
  const key = exerciseKey(name)
  return [key, { id: key, exerciseName: name, exerciseKey: key, weightKg, source: 'manual', setAt: setAt ?? ago(1), createdAt: ago(1), updatedAt: ago(1) }]
}))

const names = (rows: Array<{ name: string }>) => rows.map((r) => r.name)

test('in the routine: with weight, 1RM or percentage, in its order and without repeats; the rest are left without weights', () => {
  const groups = progressGroups(
    tree(
      [{ name: 'Banca' }, { name: 'Sentadilla', targetLoad: '75%' }, { name: 'Plancha' }],
      [{ name: 'banca' }, { name: 'Remo' }, { name: 'Militar', targetLoad: '40 kg' }, { name: 'Dominadas' }],
    ),
    [log('Banca', 's1', ago(1), { weightKg: 55, reps: 5 }), log('Dominadas', 's1', ago(1), { reps: 8 })],
    maxes(['Remo', 60]),
    now,
  )
  expect(names(groups.inRoutine)).toEqual(['Banca', 'Sentadilla', 'Remo'])
  expect(names(groups.withoutWeights)).toEqual(['Plancha', 'Militar', 'Dominadas'])
  expect(groups.others).toEqual([])
  expect(groups.inRoutine[2].maxKg).toBe(60)
  expect(groups.inRoutine[1].last).toBeUndefined()
  expect(groups.withoutWeights[2].last?.date).toBe(ago(1))
})

test('others you did: with weight or 1RM and outside the routine, from most recent to oldest', () => {
  const groups = progressGroups(
    tree([{ name: 'Banca' }]),
    [
      log('Hip thrust', 's1', ago(20), { weightKg: 90, reps: 8 }),
      log('Curl', 's2', ago(3), { weightKg: 12, reps: 10 }),
      log('Salto', 's2', ago(2), { reps: 3 }),
    ],
    maxes(['Peso muerto', 120, ago(10)]),
    now,
  )
  expect(names(groups.others)).toEqual(['Curl', 'Peso muerto', 'Hip thrust'])
})

test('with no routine in use everything goes into a single group and nothing is folded', () => {
  const groups = progressGroups(null, [log('Curl', 's', ago(3), { weightKg: 12, reps: 10 })], maxes(), now)
  expect(names(groups.others)).toEqual(['Curl'])
  expect(groups.inRoutine).toEqual([])
  expect(groups.withoutWeights).toEqual([])
})

test('the change compares with the session from a month ago', () => {
  const change = (before: number | undefined, after: number | undefined) => progressGroups(
    null,
    [
      // the previous one also has to have some weight for the exercise to appear
      log('Banca', 'a', ago(30), before === undefined ? { reps: 5 } : { weightKg: before, reps: 5 }),
      log('Banca', 'b', ago(1), after === undefined ? { reps: 5 } : { weightKg: after, reps: 5 }),
    ],
    maxes(['Banca', 60]),
    now,
  ).others[0].change
  expect(change(50, 55)).toEqual({ diffKg: 5, since: ago(30) })
  expect(change(55, 52.5)).toEqual({ diffKg: -2.5, since: ago(30) })
  expect(change(55, 55)).toEqual({ diffKg: 0, since: ago(30) })
  expect(change(undefined, 55)).toBeUndefined()
  expect(change(55, undefined)).toBeUndefined()
})

test('without an earlier session other than the last one there is no change', () => {
  const only = progressGroups(null, [log('Banca', 'a', ago(30), { weightKg: 50, reps: 5 })], maxes(), now)
  expect(only.others[0].change).toBeUndefined()
  const recent = progressGroups(null, [
    log('Banca', 'a', ago(3), { weightKg: 50, reps: 5 }), log('Banca', 'b', ago(1), { weightKg: 55, reps: 5 }),
  ], maxes(), now)
  expect(recent.others[0].change).toBeUndefined()
})

test('answers right away with thousands of sets', () => {
  const logs = Array.from({ length: 20_000 }, (_, i) => log(`Ejercicio ${i % 50}`, `s${Math.floor(i / 100)}`, ago(200, i), { weightKg: 40, reps: 5 }))
  const started = performance.now()
  expect(progressGroups(null, logs, maxes(), now).others).toHaveLength(50)
  expect(performance.now() - started).toBeLessThan(1000)
})

test.each<[string, Parameters<typeof offersMax>[0], boolean]>([
  ['sin nada', {}, false],
  ['bici: tiempo, con un texto de carga que no son kilos', { targetLoads: ['Suave'] }, false],
  ['RPE, banda, peso corporal o "12RM"', { targetLoads: ['RPE 7', 'Banda media', 'Peso corporal → lastre', '12RM', undefined] }, false],
  ['porcentaje', { targetLoads: ['75%'] }, true],
  ['porcentaje por semana', { targetLoads: ['Sem 1-2: 70% · Sem 3-4: 75%'] }, true],
  ['kilos', { targetLoads: ['40 kg'] }, true],
  ['kilos en un rango pegado', { targetLoads: ['12-20kg'] }, true],
  ['kilos por semana', { targetLoads: ['Sem 1-2: 50 kg · Sem 3-4: 55-60'] }, true],
  ['kilos escritos enteros', { targetLoads: ['10 kilos c/mano'] }, true],
  ['kilos en una sola de sus apariciones', { targetLoads: ['RPE 7', '5-7 kg'] }, true],
  ['series sin peso', { logs: [log('Bici', 's', ago(1), { durationSeconds: 300 })] }, false],
  ['series con peso', { logs: [log('Remo', 's', ago(1), { weightKg: 30 })] }, true],
  ['RM ya cargado', { hasMax: true }, true],
  ['marcado con peso corporal', { marked: true }, true],
])('offers 1RM: %s', (_, evidence, expected) => {
  expect(offersMax(evidence)).toBe(expected)
})

test('each row says whether the exercise takes a 1RM, combining its appearances in the routine', () => {
  const groups = progressGroups(
    tree(
      [{ name: 'Bici' }, { name: 'Sentadilla', targetLoad: '75%' }, { name: 'Militar' }],
      [{ name: 'Militar', targetLoad: '40 kg' }, { name: 'Plancha' }],
    ),
    [], maxes(['Plancha', 10]), now,
  )
  const rows = [...groups.inRoutine, ...groups.withoutWeights]
  expect(Object.fromEntries(rows.map((r) => [r.name, r.offersMax]))).toEqual({ Bici: false, Sentadilla: true, Militar: true, Plancha: true })
})
