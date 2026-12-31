import { describeReference, parseReference, hasSeveralRanges } from './reference'

const lim = (value: number, inclusive: boolean) => expect.objectContaining({ value, inclusive })
const range = (min?: unknown, max?: unknown) => ({ kind: 'range', ...(min ? { min } : {}), ...(max ? { max } : {}) })
const both = (a: number, b: number) => range(lim(a, true), lim(b, true))

test.each([
  ['70 a 110', both(70, 110)], ['70 - 110', both(70, 110)], ['70-110', both(70, 110)], ['de 70 a 110', both(70, 110)],
  ['70 – 110', both(70, 110)], ['70 — 110', both(70, 110)], ['70 ‐ 110', both(70, 110)], ['70 − 110', both(70, 110)],
  ['70\u00a0a\u00a0110', both(70, 110)], ['  De   70  A 110 ', both(70, 110)], ['10-20', both(10, 20)],
  ['-5 - 5', both(-5, 5)], ['-5 a -2', both(-5, -2)], ['70 - -5', both(70, -5)], ['3,5 a 5,1', both(3.5, 5.1)],
  ['hasta 200', range(undefined, lim(200, true))], ['≤ 200', range(undefined, lim(200, true))],
  ['menor de 5', range(undefined, lim(5, false))], ['menor a 5', range(undefined, lim(5, false))],
  ['menor que 5', range(undefined, lim(5, false))], ['inferior a 5', range(undefined, lim(5, false))],
  ['< 5', range(undefined, lim(5, false))], ['<5', range(undefined, lim(5, false))],
  ['desde 60', range(lim(60, true))], ['≥ 60', range(lim(60, true))],
  ['mayor o igual a 60', range(lim(60, true))], ['Mayor o igual a 60', range(lim(60, true))],
  ['menor o igual a 5', range(undefined, lim(5, true))],
  ['mayor de 60', range(lim(60, false))], ['mayor a 60', range(lim(60, false))], ['mayor que 60', range(lim(60, false))],
  ['superior a 60', range(lim(60, false))], ['> 60', range(lim(60, false))], ['Hasta 1.234.567', range(undefined, lim(1234567, true))],
])('parseReference(%j)', (input, expected) => expect(parseReference(input)).toEqual(expected))

test.each([
  ['VN 70 a 110', 'mg/dL'], ['VN: 70 a 110', 'mg/dL'], ['VR 70-110 mg/dl', 'mg/dL'], ['Ref. 70 - 110 mg/dL', 'mg/dL'],
  ['ref.: de 70 a 110', undefined], ['70 mg/dL a 110 mg/dL', 'mg/dL'], ['70 a 110mg/dL', 'mg/dL'],
])("accepts a prefix and the row's unit: %j", (input, unit) => {
  expect(parseReference(input, unit)).toEqual(both(70, 110))
})

test.each([
  ['4,5 a 11,0 x10^3/µL', 'x10^3/uL'], ['4,5 a 11,0 10³/µL', '10³/µL'], ['4,5 - 11,0 /mm3', '/mm³'],
])('units with numbers: %j', (input, unit) => expect(parseReference(input, unit)).toEqual(both(4.5, 11)))

test.each([
  ['Óptimo: menor de 100 · Límite: 130 a 159', 'mg/dL'], ['70 a 110 mg/dL', undefined], ['70 a 110 g/L', 'mg/dL'],
  ['4 a 11 G/L', 'g/L'], ['70 a 110.', undefined], ['Hombres: 13 a 17', undefined], ['menor de 5 años', undefined],
  ['de 70 - 110', undefined], ['hasta 200 (deseable)', undefined], ['<= 200', undefined], ['menor 5', undefined],
  ['Negativo', undefined], ['1/80', undefined], ['70 a', undefined], ['70 110', undefined], ['1.2.3 a 4', undefined],
  ['V.N. 70 a 110', undefined], ['70 a 110 a 120', undefined], ['mg/dL', 'mg/dL'],
])('%j is text', (input, unit) => expect(parseReference(input, unit)).toEqual({ kind: 'text', text: input }))

test('an empty one is none', () => {
  expect(parseReference(undefined)).toEqual({ kind: 'none' })
  expect(parseReference('   ')).toEqual({ kind: 'none' })
})

test.each(['menor de 6.500', 'hasta 1.000', '4.000 - 10.000', '1,5 a 1,234.5'])('%j is ambiguous', (input) => {
  expect(parseReference(input)).toEqual({ kind: 'ambiguous' })
})

test.each([
  ['70 - 110', 'Se entiende: de 70 a 110'], ['≤ 200', 'Se entiende: hasta 200'], ['< 5', 'Se entiende: menos de 5'],
  ['≥ 60', 'Se entiende: desde 60'], ['superior a 60', 'Se entiende: más de 60'],
  ['4000 a 10000', 'Se entiende: de 4.000 a 10.000'], ['3,50 a 5,1', 'Se entiende: de 3,50 a 5,1'],
  ['Negativo', 'La app no puede comparar con esta referencia. La vas a ver completa.'],
])('describeReference(%j)', (input, expected) => expect(describeReference(input)).toBe(expected))

test('with no reference or an ambiguous one there is no text', () => {
  expect(describeReference('')).toBeNull()
  expect(describeReference('hasta 1.000')).toBeNull()
})

describe('hasSeveralRanges', () => {
  test('with several ranges', () => {
    expect(hasSeveralRanges('Óptimo: menor de 100 · Límite: 130 a 159 · Alto: 160 o más')).toBe(true)
  })
  test.each(['70 a 110', 'Negativo', 'menor de 5 en ayunas', ''])('%s does not', (text) => expect(hasSeveralRanges(text)).toBe(false))
})

test.each([
  ['4,5 a 11,0 x10^3/µL', '/µL'],
  ['4,5 a 11,0 10³/µL', '/µL'],
  ['150000 a 400000 /mm3', '10³/µL'],
  ['de 4000 a 10000 por mm3', undefined],
  ['4,5 a 11 10e3/µL', undefined],
  ['60 a 120 mL/min/1,73 m2', 'mL/min'],
])('the numbers in the unit are not another range: %s', (text, unit) => {
  expect(hasSeveralRanges(text, unit)).toBe(false)
})

test('with several ranges and a unit with numbers it still says there are several', () => {
  expect(hasSeveralRanges('hasta 100 mm3 · límite 130 a 159', '/mm3')).toBe(true)
})
