import { formatDay, formatDifference, formatNumber } from './format'

test.each([
  [0, undefined, '0'], [5, undefined, '5'], [0.98, undefined, '0,98'], [6500, undefined, '6.500'],
  [1234567, undefined, '1.234.567'], [12345.6, undefined, '12.345,6'], [-2.5, undefined, '-2,5'],
  [-1234, undefined, '-1.234'], [-0, undefined, '0'], [6.5, 3, '6,500'], [17, 0, '17'],
  [0.0000001, undefined, '0,0000001'],
])('formatNumber(%s, %s) = %s', (value, decimals, expected) => expect(formatNumber(value, decimals)).toBe(expected))

test('formatDifference lleva signo, con el menos tipográfico, y cero sin signo', () => {
  expect(formatDifference(17, 0)).toBe('+17')
  expect(formatDifference(-19, 0)).toBe('−19')
  expect(formatDifference(0.2, 1)).toBe('+0,2')
  expect(formatDifference(0, 1)).toBe('0,0')
  expect(formatDifference(1500, 0)).toBe('+1.500')
})

test('formatDay', () => expect(formatDay('2026-06-02')).toBe('02/06/2026'))
