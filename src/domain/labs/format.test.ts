import { formatDay, formatDifference, formatNumber , shownValue } from './format'

test.each([
  [0, undefined, '0'], [5, undefined, '5'], [0.98, undefined, '0,98'], [6500, undefined, '6.500'],
  [1234567, undefined, '1.234.567'], [12345.6, undefined, '12.345,6'], [-2.5, undefined, '-2,5'],
  [-1234, undefined, '-1.234'], [-0, undefined, '0'], [6.5, 3, '6,500'], [17, 0, '17'],
  [0.0000001, undefined, '0,0000001'],
])('formatNumber(%s, %s) = %s', (value, decimals, expected) => expect(formatNumber(value, decimals)).toBe(expected))

test('formatDifference carries a sign, with the typographic minus, and zero has no sign', () => {
  expect(formatDifference(17, 0)).toBe('+17')
  expect(formatDifference(-19, 0)).toBe('−19')
  expect(formatDifference(0.2, 1)).toBe('+0,2')
  expect(formatDifference(0, 1)).toBe('0,0')
  expect(formatDifference(1500, 0)).toBe('+1.500')
})

test('formatDay', () => expect(formatDay('2026-06-02')).toBe('02/06/2026'))

test.each([
  ['1250000', '1.250.000'], ['6500', '6.500'], ['0,70', '0,70'], ['6500,50', '6.500,50'], ['1.250.000', '1.250.000'],
  ['-1200', '-1.200'], ['6.5', '6,5'], [' 90 ', '90'], ['12345678901234567', '12.345.678.901.234.567'],
  // signs, texts and what is ambiguous, as they are
  ['<10000', '<10000'], ['Negativo', 'Negativo'], ['6.500', '6.500'], ['1,234.5', '1,234.5'], ['', ''],
])('how the value %s is shown', (stored, shown) => {
  expect(shownValue(stored)).toBe(shown)
})
