import { resolveAmbiguity, rowAmbiguity } from './ambiguity'
import { parseValue } from './numbers'

const num = (value: number, decimals: number) => ({ kind: 'number', value, decimals })
const signed = (sign: string, value: number, decimals: number) => ({ kind: 'signed', sign, value, decimals })
const text = (value: string) => ({ kind: 'text', text: value })

test.each([
  ['104', num(104, 0)], ['0', num(0, 0)], ['0,5', num(0.5, 1)], ['12.345,6', num(12345.6, 1)], ['6,500', num(6.5, 3)],
  ['1.234.567', num(1234567, 0)], ['1.234.567,8', num(1234567.8, 1)], ['0.98', num(0.98, 2)], ['6.5', num(6.5, 1)],
  ['6.5000', num(6.5, 4)], ['0.000', num(0, 3)], ['0.500', num(0.5, 3)], ['-0.500', num(-0.5, 3)], ['1234.567', num(1234.567, 3)],
  ['<0.500', signed('<', 0.5, 3)], ['-5', num(-5, 0)], ['−2,5', num(-2.5, 1)], ['–3', num(-3, 0)],
  ['—3', num(-3, 0)], ['-0', num(0, 0)], ['  104  ', num(104, 0)], [' 104 ​', num(104, 0)],
  ['<0,01', signed('<', 0.01, 2)], ['< 5', signed('<', 5, 0)], ['>1.000.000', signed('>', 1000000, 0)],
  ['≤5', signed('≤', 5, 0)], ['≥ 60', signed('≥', 60, 0)], ['<\u00a05', signed('<', 5, 0)], ['< -2', signed('<', -2, 0)],
])('parseValue(%j)', (input, expected) => expect(parseValue(input)).toEqual(expected))

test.each([
  'No detectable', 'trazas', '1/80', 'Negativo', '', '1.2.3', '1.23.456', '1234.567.890', '1.5,6', '1,2,3', '1,234,567.8',
  '1,23.4', '12 345', '10-20', '5,', ',5', '.5', '104 mg/dL', '<', '++', '+5', '<<5', '1e5', '14/12/2026', '9'.repeat(400),
])('parseValue(%j) stays as text', (input) => expect(parseValue(input)).toEqual(text(input.trim())))

const reading = (choice: string, value: number, t: string, decimals: number) => ({ choice, value, text: t, decimals })

test.each([
  ['1.015', reading('larger', 1015, '1015', 0), reading('smaller', 1.015, '1,015', 3)],
  ['12.500', reading('larger', 12500, '12500', 0), reading('smaller', 12.5, '12,500', 3)],
  ['6.500', reading('larger', 6500, '6500', 0), reading('smaller', 6.5, '6,500', 3)],
  ['-6.500', reading('larger', -6500, '-6500', 0), reading('smaller', -6.5, '-6,500', 3)],
  ['<1.000', reading('larger', 1000, '<1000', 0), reading('smaller', 1, '<1,000', 3)],
  ['1,234.5', reading('larger', 1234.5, '1234,5', 1), reading('smaller', 1.2345, '1,2345', 4)],
])('parseValue(%j) is ambiguous, with its two readings', (input, larger, smaller) => {
  expect(parseValue(input)).toMatchObject({ kind: 'ambiguous', readings: [larger, smaller] })
})

test('the sign of an ambiguous value is kept', () => {
  expect(parseValue('<1.000')).toMatchObject({ kind: 'ambiguous', sign: '<' })
})

test('what gets chosen is no longer ambiguous', () => {
  for (const t of ['6500', '6,500', '1234,5', '1,2345', '<1000']) expect(parseValue(t).kind).not.toBe('ambiguous')
})

describe('ambiguity of a row', () => {
  test('with no ambiguity there is nothing to ask', () => {
    expect(rowAmbiguity({ valueText: '104', refText: '70 a 110' })).toBeNull()
    expect(rowAmbiguity({ valueText: 'Negativo' })).toBeNull()
  })

  test('asks only once for the value and the limits', () => {
    const row = { id: 'a', valueText: '6.500', refText: '4.000 - 10.000', unit: '/mm³' }
    expect(rowAmbiguity(row)?.options).toEqual([
      { choice: 'larger', valueText: '6500', refText: '4000 - 10000' },
      { choice: 'smaller', valueText: '6,500', refText: '4,000 - 10,000' },
    ])
    expect(resolveAmbiguity(row, 'larger')).toEqual({ ...row, valueText: '6500', refText: '4000 - 10000' })
  })

  test('only in the limits, with a prefix and a unit: the rest of the text is kept', () => {
    const row = { valueText: '5200', refText: 'VN: 4.000 – 10.000 /mm3', unit: '/mm³' }
    expect(resolveAmbiguity(row, 'larger')).toEqual({ ...row, refText: 'VN: 4000 – 10000 /mm3' })
  })

  test('numbers without ambiguity are not touched', () => {
    const row = { valueText: '1.020', refText: '1.005 - 1,030' }
    expect(resolveAmbiguity(row, 'smaller')).toEqual({ valueText: '1,020', refText: '1,005 - 1,030' })
  })

  test('what was already unequivocal is neither asked about nor rewritten', () => {
    const row = { valueText: '0.500', refText: '0.100 - 1.200' }
    expect(rowAmbiguity(row)?.options).toEqual([
      { choice: 'larger', valueText: '0.500', refText: '0.100 - 1200' },
      { choice: 'smaller', valueText: '0.500', refText: '0.100 - 1,200' },
    ])
    expect(rowAmbiguity(resolveAmbiguity(row, 'smaller'))).toBeNull()
  })

  test('a reference the app does not interpret is neither changed nor asked about', () => {
    const refText = 'Óptimo: menor de 1.000 · Límite: 1.300'
    expect(rowAmbiguity({ valueText: '5', refText })).toBeNull()
    expect(resolveAmbiguity({ valueText: '1.500', refText }, 'larger')).toEqual({ valueText: '1500', refText })
  })

  test('two different formats are asked about one at a time', () => {
    const row = { valueText: '1,234.5', refText: 'hasta 2.000' }
    const first = resolveAmbiguity(row, 'larger')
    expect(first).toEqual({ valueText: '1234,5', refText: 'hasta 2.000' })
    expect(resolveAmbiguity(first, 'larger')).toEqual({ valueText: '1234,5', refText: 'hasta 2000' })
  })
})
