import { formatPercent, formatPlannedKg, hasPercent, loadEffects, parseLoad, plannedLoad, roundLoad, hasUnreadPercent, stepsNotice } from './load'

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
])('fixed percentage: %j', (input, expected) => {
  expect(parseLoad(input)).toEqual(expected)
})

test.each([
  undefined, '', '   ', 'RPE 7', '75 kg', '75', '0.75', 'bajar 10%', 'RPE 8 (75%)', '75% aprox', '75% de', '75%.',
  '0%', '0,5%', '121%', '70-130%', '0-50%', '70%-75', '%', '75% 80%',
  'Sem 1-2: 60 kg · Sem 3-4: 65 kg', 'RPE 7 · Sem 1: 70%', '70% Sem 3: 75%',
  'Sem 4-3: 70%', 'Sem 1-2: 70% · Sem 4-3: 75%',
  'Sem 1-4: 70% · Sem 4-6: 80%', 'Sem 3-4: 75% · Sem 1-3: 70%', 'Sem 2: 70% · Sem 2: 75%', 'Sem 1-4: 70% · Sem 2: 60 kg',
])('there is nothing to calculate: %j', (input) => {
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
])('by weeks: %j', (input) => {
  expect(parseLoad(input)).toEqual(twoBlocks)
})

test.each(['xSem 1: 70%', '2sem 1: 70%', 'ásem 1: 70%'])('"sem" stuck to a letter or a number is not a heading: %j', (input) => {
  expect(parseLoad(input)).toEqual(text)
})

test('two headings stuck together are still two', () => {
  expect(parseLoad('Sem 1:Sem 2: 70%')).toEqual({ kind: 'weeks', weeks: [{ from: 1, to: 1 }, { from: 2, to: 2, percent: { low: 70 } }] })
})

test('a single week per segment, with decimals and ranges', () => {
  expect(parseLoad('Semana 1: 72,5% del 1RM, Sem 2: 70-75%')).toEqual({ kind: 'weeks', weeks: [
    { from: 1, to: 1, percent: { low: 72.5 } }, { from: 2, to: 2, percent: { low: 70, high: 75 } }] })
})

test('a segment that is not a percentage is left without one only for its weeks', () => {
  expect(parseLoad('Sem 1-4: 70% · Sem 5: 70 kg')).toEqual({ kind: 'weeks', weeks: [
    { from: 1, to: 4, percent: { low: 70 } }, { from: 5, to: 5 }] })
})

test.each([
  [61 * 75 / 100, 45], [64 * 75 / 100, 47.5], [61 * 0.75, 45], [64 * 0.75, 47.5], [0.7 * 25, 17.5],
  [9.9, 10], [10, 10], [11.25, 12.5], [11.24, 10], [8.4, 8], [8.5, 9], [0.3, 1], [1.4, 1], [100, 100], [101.2, 100],
  // floating-point error leaves the tie just below
  [(0.1 + 0.2) * 37.5, 12.5],
])('rounds %d kg to %d', (kg, expected) => {
  expect(roundLoad(kg)).toBe(expected)
})

test('a tie that floating point leaves just below rounds up', () => {
  expect(roundLoad(11.249999999999998)).toBe(12.5)
})

test.each([
  ['75%', true], ['Sem 1: 70 kg · Sem 2: 75%', true], ['70 kg', false], [undefined, false],
])('hasPercent(%j) is %s', (input, expected) => {
  expect(hasPercent(input)).toBe(expected)
})

const weekly = 'Sem 1-2: 70% · Sem 3: 70 kg · Sem 4: 70-75%'

test('plannedLoad with no percentage, or none for the week, is none', () => {
  expect(plannedLoad(undefined, 1, 100)).toEqual({ state: 'none' })
  expect(plannedLoad('60 kg', 1, 100)).toEqual({ state: 'none' })
  expect(plannedLoad(weekly, 3, 100)).toEqual({ state: 'none' })
  expect(plannedLoad(weekly, 9, 100)).toEqual({ state: 'none' })
  expect(plannedLoad(weekly, 9, undefined)).toEqual({ state: 'none' })
})

test('plannedLoad by weeks without a week is none', () => {
  expect(plannedLoad(weekly, undefined, 100)).toEqual({ state: 'none' })
})

test('plannedLoad without a 1RM is noMax', () => {
  expect(plannedLoad('75%', undefined, undefined)).toEqual({ state: 'noMax', percent: { low: 75 }, weekly: false })
  expect(plannedLoad(weekly, 2, undefined)).toEqual({ state: 'noMax', percent: { low: 70 }, weekly: true })
})

test('plannedLoad with a 1RM gives the kilos', () => {
  expect(plannedLoad('75%', undefined, 61)).toEqual({ state: 'ready', percent: { low: 75 }, weekly: false, maxKg: 61, lowKg: 45 })
  expect(plannedLoad(weekly, 4, 61)).toEqual(
    { state: 'ready', percent: { low: 70, high: 75 }, weekly: true, maxKg: 61, lowKg: 42.5, highKg: 45 })
})

test('formatPercent uses a decimal comma', () => {
  expect(formatPercent({ low: 75 })).toBe('75%')
  expect(formatPercent({ low: 72.5, high: 75 })).toBe('72,5-75%')
})

test('formatPlannedKg shows a single value if both round to the same', () => {
  expect(formatPlannedKg({ lowKg: 45 })).toBe('45 kg')
  expect(formatPlannedKg({ lowKg: 42.5, highKg: 45 })).toBe('42,5 a 45 kg')
  expect(formatPlannedKg({ lowKg: 45, highKg: 45 })).toBe('45 kg')
})

test('loadEffects says from how much to how much the fixed load goes', () => {
  expect(loadEffects(['75%'], undefined, 61, 64)).toEqual(['Tu carga (75%) pasa de 45 a 47,5 kg.'])
})

test('loadEffects without a previous 1RM says what it will be, and "de esta semana" if it goes by weeks', () => {
  expect(loadEffects(['75%'], undefined, undefined, 64)).toEqual(['Tu carga (75%) va a ser de 47,5 kg.'])
  expect(loadEffects(['Sem 1-2: 70% · Sem 3-4: 75%'], 3, undefined, 64)).toEqual(['Tu carga de esta semana (75%) va a ser de 47,5 kg.'])
  expect(loadEffects(['Sem 1-2: 75%'], 1, 61, 64)).toEqual(['Tu carga de esta semana (75%) pasa de 45 a 47,5 kg.'])
})

test('loadEffects gives one line per distinct percentage', () => {
  expect(loadEffects(['75%', '75 %', '50%', '80 kg', undefined], undefined, undefined, 100)).toEqual([
    'Tu carga (75%) va a ser de 75 kg.', 'Tu carga (50%) va a ser de 50 kg.',
  ])
})

test('loadEffects says nothing if the kilos do not change or there is nothing to calculate', () => {
  expect(loadEffects(['75%'], undefined, 61, 61.5)).toEqual([])
  expect(loadEffects(['Sem 1-2: 75%'], undefined, 61, 64)).toEqual([])
  expect(loadEffects(['Sem 1-2: 75%'], 5, 61, 64)).toEqual([])
  expect(loadEffects([], 1, 61, 64)).toEqual([])
})

test('loadEffects writes ranges with a hyphen', () => {
  expect(loadEffects(['70-75%'], undefined, 61, 70)).toEqual(['Tu carga (70-75%) pasa de 42,5-45 a 50-52,5 kg.'])
})

describe('hasUnreadPercent', () => {
  test.each(['bajar 10%', 'RPE 8 (75%)', 'Sem 1: 70% · Sem 2: 75% suave', 'Sem 1-4: 70% · Sem 4-6: 80%'])('"%s" has a percentage that was not understood', (text) => {
    expect(hasUnreadPercent(text)).toBe(true)
  })
  test.each([undefined, '75%', '75 kg', 'Sem 1: 70% · Sem 2: 60 kg'])('"%s" does not', (text) => {
    expect(hasUnreadPercent(text)).toBe(false)
  })
})

const list = (...steps: number[]) => ({ kind: 'fixed', percent: { low: steps[0], steps } })

test.each([
  ['70/75/80%', list(70, 75, 80)],
  ['70%/75%/80%', list(70, 75, 80)],
  ['70 / 75 / 80 % del 1RM', list(70, 75, 80)],
  ['72,5/75%', list(72.5, 75)],
  ['80/70%', list(80, 70)],
  ['70/75/75%', list(70, 75, 75)],
  ['5/75%', list(5, 75)],
  ['75/75/75%', fixed(75)],
  ['5/5%', fixed(5)],
])('one percentage per set: %j', (input, expected) => {
  expect(parseLoad(input)).toEqual(expected)
})

test.each([
  '75% 80%', '70/75', '75%/80', '70//75%', '/75%', '60-65/70%', '70/130%', '0/75%', 'RPE 8 / 75%', '60% y 70%', '5 al 75%',
])('a badly written list is not calculated: %j', (input) => {
  expect(parseLoad(input)).toEqual(text)
})

test.each([
  'Sem 1-2: 70/75% · Sem 3-4: 75/80%',
  'Sem 1-2: 70/75% / Sem 3-4: 75/80%',
  'Sem 1-2: 70%/75% / Sem 3-4: 75 / 80 %',
])('lists by weeks: %j', (input) => {
  expect(parseLoad(input)).toEqual({ kind: 'weeks', weeks: [
    { from: 1, to: 2, percent: { low: 70, steps: [70, 75] } }, { from: 3, to: 4, percent: { low: 75, steps: [75, 80] } }] })
})

test('a week with the slash as a separator and as a list at the same time', () => {
  expect(parseLoad('Sem 1: 70% / 75% / Sem 2: 80%')).toEqual({ kind: 'weeks', weeks: [
    { from: 1, to: 1, percent: { low: 70, steps: [70, 75] } }, { from: 2, to: 2, percent: { low: 80 } }] })
})

test('plannedLoad with a list gives the kilos for each set', () => {
  expect(plannedLoad('70/75/80%', undefined, 61)).toEqual(
    { state: 'ready', percent: { low: 70, steps: [70, 75, 80] }, weekly: false, maxKg: 61, lowKg: 42.5, stepsKg: [42.5, 45, 50] })
  expect(plannedLoad('70/75/80%', undefined, undefined)).toEqual(
    { state: 'noMax', percent: { low: 70, steps: [70, 75, 80] }, weekly: false })
  expect(plannedLoad('Sem 1: 70/75% · Sem 2: 80%', 1, 61)).toMatchObject({ weekly: true, stepsKg: [42.5, 45] })
  expect(plannedLoad('Sem 1: 70/75% · Sem 2: 80%', 2, 61)).not.toHaveProperty('stepsKg')
})

test('lists are written with a slash in the percentage and a middle dot in the kilos', () => {
  expect(formatPercent({ low: 72.5, steps: [72.5, 75, 80] })).toBe('72,5/75/80%')
  expect(formatPlannedKg({ lowKg: 42.5, stepsKg: [42.5, 45, 50] })).toBe('42,5 · 45 · 50 kg')
  expect(formatPlannedKg({ lowKg: 45, stepsKg: [45, 45, 50] })).toBe('45 · 45 · 50 kg')
  expect(formatPlannedKg({ lowKg: 15, stepsKg: [15, 15] })).toBe('15 kg')
})

test('loadEffects writes lists with a slash, and nothing if they do not change', () => {
  expect(loadEffects(['70/75/80%'], undefined, 61, 64)).toEqual(['Tu carga (70/75/80%) pasa de 42,5/45/50 a 45/47,5/50 kg.'])
  expect(loadEffects(['70/75/80%'], undefined, undefined, 64)).toEqual(['Tu carga (70/75/80%) va a ser de 45/47,5/50 kg.'])
  expect(loadEffects(['70/75/80%'], undefined, 61, 61.5)).toEqual([])
})

test('loadEffects merges the sets that end up at the same kilos', () => {
  expect(loadEffects(['70/72,5%'], undefined, 20, 40)).toEqual(['Tu carga (70/72,5%) pasa de 15 a 27,5/30 kg.'])
})

test('hasUnreadPercent with lists', () => {
  expect(hasUnreadPercent('70/75/80%')).toBe(false)
  expect(hasUnreadPercent('Sem 1: 70/75% · Sem 2: 80%')).toBe(false)
  expect(hasUnreadPercent('60-65/70%')).toBe(true)
})

const MORE = 'Hay 3 porcentajes y 4 series: las que sobran usan 80%.'
const LOW = '¿5 % de tu RM? Revisá la carga'

test.each([
  ['70/75/80%', 3, []],
  ['70/75/80%', 4, [MORE]],
  ['70/75/80%', 2, ['Hay 3 porcentajes y 2 series: los de más no se usan.']],
  ['70/75/80%', 1, ['Hay 3 porcentajes y 1 serie: los de más no se usan.']],
  ['Sem 1-2: 70/75/80% · Sem 3-4: 75/80%', 3, ['Sem 3-4: Hay 2 porcentajes y 3 series: las que sobran usan 80%.']],
  ['Sem 1: 70% · Sem 2: 75/80%', 3, ['Sem 2: Hay 2 porcentajes y 3 series: las que sobran usan 80%.']],
  ['75%', 4, []],
  ['75/75%', 4, []],
  ['75 kg', 4, []],
  [undefined, 4, []],
  ['5/75%', 2, [LOW]],
  ['8/75%', 2, ['¿8 % de tu RM? Revisá la carga']],
  ['75/5%', 2, [LOW]],
  ['30/75%', 2, []],
  ['5%', 2, []],
  ['5/5%', 2, [LOW]],
  ['8/8/8%', 3, ['¿8 % de tu RM? Revisá la carga']],
  ['Sem 1: 70% · Sem 2: 5/5%', 3, ['Sem 2: ' + LOW]],
  ['RPE 5/5%', 2, []],
  // with text before the first week nothing is calculated, so no warning is given either
  ['x Sem 1: 5/5%', 2, []],
  ['5-75%', 2, []],
  ['5/75/80%', 4, ['Hay 3 porcentajes y 4 series: las que sobran usan 80%.', LOW]],
  ['Sem 1: 70/75% · Sem 2: 5/75%', 2, ['Sem 2: ' + LOW]],
] as Array<[string | undefined, number, string[]]>)('stepsNotice(%j, %d)', (load, sets, expected) => {
  expect(stepsNotice(load, sets)).toEqual(expected)
})
