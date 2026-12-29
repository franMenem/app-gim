import { formatPercent, formatPlannedKg, hasPercent, loadEffects, parseLoad, plannedLoad, roundLoad, hasUnreadPercent } from './load'

const fixed = (low: number, high?: number) => ({ kind: 'fixed', percent: high === undefined ? { low } : { low, high } })
const text = { kind: 'text' }

test.each([
  ['75%', fixed(75)],
  ['  75% ', fixed(75)],
  ['72,5 %', fixed(72.5)],
  ['72.5%', fixed(72.5)],
  ['70-75%', fixed(70, 75)],
  ['70–75%', fixed(70, 75)],
  ['70%-75%', fixed(70, 75)],
  ['70 % - 75 %', fixed(70, 75)],
  ['75-70%', fixed(70, 75)],
  ['75-75%', fixed(75)],
  ['75% RM', fixed(75)],
  ['75% 1RM', fixed(75)],
  ['75% 1rm', fixed(75)],
  ['75% de RM', fixed(75)],
  ['75% del 1RM', fixed(75)],
  ['70-75% del RM', fixed(70, 75)],
  ['1%', fixed(1)],
  ['120%', fixed(120)],
])('porcentaje fijo: %j', (input, expected) => {
  expect(parseLoad(input)).toEqual(expected)
})

test.each([
  undefined, '', '   ', 'RPE 7', '75 kg', '75', '0.75', 'bajar 10%', 'RPE 8 (75%)', '75% aprox', '75% de', '75%.',
  '0%', '0,5%', '121%', '70-130%', '0-50%', '70%-75', '%', '75% 80%',
  'Sem 1-2: 60 kg · Sem 3-4: 65 kg', 'RPE 7 · Sem 1: 70%', '70% Sem 3: 75%',
  'Sem 4-3: 70%', 'Sem 1-2: 70% · Sem 4-3: 75%',
])('no hay nada que calcular: %j', (input) => {
  expect(parseLoad(input)).toEqual(text)
})

const twoBlocks = { kind: 'weeks', weeks: [{ from: 1, to: 2, percent: { low: 70 } }, { from: 3, to: 4, percent: { low: 75 } }] }

test.each([
  'Sem 1-2: 70% · Sem 3-4: 75%',
  'Sem 1-2: 70%; Sem 3-4: 75%',
  'Sem 1-2: 70% | Sem 3-4: 75%',
  'Sem 1-2: 70% / Sem 3-4: 75%',
  'Sem 1-2: 70%, Sem 3-4: 75%',
  'Sem 1-2: 70% Sem 3-4: 75%',
  'Sem 1-2: 70%\nSem 3-4: 75%',
  'sem 1–2: 70% · SEM 3–4: 75%',
  'Semanas 1-2: 70% · Semanas 3-4: 75%',
  'Semana 1-2 : 70% · semana 3 - 4: 75% ·',
])('por semanas: %j', (input) => {
  expect(parseLoad(input)).toEqual(twoBlocks)
})

test.each(['xSem 1: 70%', '2sem 1: 70%', 'ásem 1: 70%'])('"sem" pegado a una letra o un número no es un encabezado: %j', (input) => {
  expect(parseLoad(input)).toEqual(text)
})

test('dos encabezados pegados siguen siendo dos', () => {
  expect(parseLoad('Sem 1:Sem 2: 70%')).toEqual({ kind: 'weeks', weeks: [{ from: 1, to: 1 }, { from: 2, to: 2, percent: { low: 70 } }] })
})

test('una sola semana por tramo, con decimales y rangos', () => {
  expect(parseLoad('Semana 1: 72,5% del 1RM, Sem 2: 70-75%')).toEqual({ kind: 'weeks', weeks: [
    { from: 1, to: 1, percent: { low: 72.5 } }, { from: 2, to: 2, percent: { low: 70, high: 75 } }] })
})

test('un tramo que no es porcentaje queda sin porcentaje solo para sus semanas', () => {
  expect(parseLoad('Sem 1-4: 70% · Sem 5: 70 kg')).toEqual({ kind: 'weeks', weeks: [
    { from: 1, to: 4, percent: { low: 70 } }, { from: 5, to: 5 }] })
})

test.each([
  [61 * 75 / 100, 45], [64 * 75 / 100, 47.5], [61 * 0.75, 45], [64 * 0.75, 47.5], [0.7 * 25, 17.5],
  [9.9, 10], [10, 10], [11.25, 12.5], [11.24, 10], [8.4, 8], [8.5, 9], [0.3, 1], [1.4, 1], [100, 100], [101.2, 100],
  // el error de coma flotante deja el empate apenas por debajo
  [(0.1 + 0.2) * 37.5, 12.5],
])('redondea %d kg a %d', (kg, expected) => {
  expect(roundLoad(kg)).toBe(expected)
})

test('un empate que la coma flotante deja apenas abajo redondea hacia arriba', () => {
  expect(roundLoad(11.249999999999998)).toBe(12.5)
})

test.each([
  ['75%', true], ['Sem 1: 70 kg · Sem 2: 75%', true], ['70 kg', false], [undefined, false],
])('hasPercent(%j) es %s', (input, expected) => {
  expect(hasPercent(input)).toBe(expected)
})

const weekly = 'Sem 1-2: 70% · Sem 3: 70 kg · Sem 4: 70-75%'

test('plannedLoad sin porcentaje o sin porcentaje para la semana es none', () => {
  expect(plannedLoad(undefined, 1, 100)).toEqual({ state: 'none' })
  expect(plannedLoad('60 kg', 1, 100)).toEqual({ state: 'none' })
  expect(plannedLoad(weekly, 3, 100)).toEqual({ state: 'none' })
  expect(plannedLoad(weekly, 9, 100)).toEqual({ state: 'none' })
  expect(plannedLoad(weekly, 9, undefined)).toEqual({ state: 'none' })
})

test('plannedLoad por semanas sin saber la semana es noWeek', () => {
  expect(plannedLoad(weekly, undefined, 100)).toEqual({ state: 'noWeek' })
})

test('plannedLoad sin RM es noMax', () => {
  expect(plannedLoad('75%', undefined, undefined)).toEqual({ state: 'noMax', percent: { low: 75 }, weekly: false })
  expect(plannedLoad(weekly, 2, undefined)).toEqual({ state: 'noMax', percent: { low: 70 }, weekly: true })
})

test('plannedLoad con RM da los kilos', () => {
  expect(plannedLoad('75%', undefined, 61)).toEqual({ state: 'ready', percent: { low: 75 }, weekly: false, maxKg: 61, lowKg: 45 })
  expect(plannedLoad(weekly, 4, 61)).toEqual(
    { state: 'ready', percent: { low: 70, high: 75 }, weekly: true, maxKg: 61, lowKg: 42.5, highKg: 45 })
})

test('con semanas superpuestas gana la primera que contiene la semana', () => {
  expect(plannedLoad('Sem 1-3: 70% · Sem 3-4: 80%', 3, 100)).toMatchObject({ lowKg: 70 })
  expect(plannedLoad('Sem 3: 60 kg · Sem 3-4: 80%', 3, 100)).toEqual({ state: 'none' })
})

test('formatPercent usa coma decimal', () => {
  expect(formatPercent({ low: 75 })).toBe('75%')
  expect(formatPercent({ low: 72.5, high: 75 })).toBe('72,5-75%')
})

test('formatPlannedKg muestra un solo valor si los dos redondean igual', () => {
  expect(formatPlannedKg({ lowKg: 45 })).toBe('45 kg')
  expect(formatPlannedKg({ lowKg: 42.5, highKg: 45 })).toBe('42,5 a 45 kg')
  expect(formatPlannedKg({ lowKg: 45, highKg: 45 })).toBe('45 kg')
})

test('loadEffects dice de cuánto a cuánto pasa la carga fija', () => {
  expect(loadEffects(['75%'], undefined, 61, 64)).toEqual(['Tu carga (75%) pasa de 45 a 47,5 kg.'])
})

test('loadEffects sin RM previo dice cuánto va a ser, y "de esta semana" si es por semanas', () => {
  expect(loadEffects(['75%'], undefined, undefined, 64)).toEqual(['Tu carga (75%) va a ser de 47,5 kg.'])
  expect(loadEffects(['Sem 1-2: 70% · Sem 3-4: 75%'], 3, undefined, 64)).toEqual(['Tu carga de esta semana (75%) va a ser de 47,5 kg.'])
  expect(loadEffects(['Sem 1-2: 75%'], 1, 61, 64)).toEqual(['Tu carga de esta semana (75%) pasa de 45 a 47,5 kg.'])
})

test('loadEffects da un renglón por porcentaje distinto', () => {
  expect(loadEffects(['75%', '75 %', '50%', '80 kg', undefined], undefined, undefined, 100)).toEqual([
    'Tu carga (75%) va a ser de 75 kg.', 'Tu carga (50%) va a ser de 50 kg.',
  ])
})

test('loadEffects no dice nada si los kilos no cambian o no hay qué calcular', () => {
  expect(loadEffects(['75%'], undefined, 61, 61.5)).toEqual([])
  expect(loadEffects(['Sem 1-2: 75%'], undefined, 61, 64)).toEqual([])
  expect(loadEffects(['Sem 1-2: 75%'], 5, 61, 64)).toEqual([])
  expect(loadEffects([], 1, 61, 64)).toEqual([])
})

test('loadEffects escribe los rangos con guion', () => {
  expect(loadEffects(['70-75%'], undefined, 61, 70)).toEqual(['Tu carga (70-75%) pasa de 42,5-45 a 50-52,5 kg.'])
})

describe('hasUnreadPercent', () => {
  test.each(['bajar 10%', 'RPE 8 (75%)', 'Sem 1: 70% · Sem 2: 75% suave'])('"%s" tiene un porcentaje sin entender', (text) => {
    expect(hasUnreadPercent(text)).toBe(true)
  })
  test.each([undefined, '75%', '75 kg', 'Sem 1: 70% · Sem 2: 60 kg'])('"%s" no', (text) => {
    expect(hasUnreadPercent(text)).toBe(false)
  })
})
