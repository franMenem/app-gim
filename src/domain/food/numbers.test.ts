import { formatAmount, formatInt, parseAmount } from './numbers'

describe('numbers', () => {
  it('a comma is decimal and a dot followed by three digits is a thousands separator', () => {
    expect(parseAmount('2.200')).toBe(2200)
    expect(parseAmount('1.500')).toBe(1500)
    expect(parseAmount('1.234.567')).toBe(1234567)
    expect(parseAmount('1.500,5')).toBe(1500.5)
    expect(parseAmount('0.125')).toBe(0.125)
    expect(parseAmount('1,5')).toBe(1.5)
    expect(parseAmount('1.5')).toBe(1.5)
    expect(parseAmount('12.50')).toBe(12.5)
    expect(parseAmount('1,500')).toBe(1.5)
    expect(parseAmount(' 100 ')).toBe(100)
    expect(parseAmount('1,')).toBe(1)
    expect(parseAmount('0')).toBe(0)
  })

  it('empty is not a number and anything else is invalid', () => {
    expect(parseAmount('')).toBeUndefined()
    expect(parseAmount('  ')).toBeUndefined()
    for (const bad of ['a', '-1', '1.2.3', '1,2,3', '1,5.000', ',5', '1 000', '12g'])
      expect(parseAmount(bad), bad).toBe('invalid')
  })

  it('formatInt adds a thousands dot, also with four digits', () => {
    expect(formatInt(0)).toBe('0')
    expect(formatInt(999)).toBe('999')
    expect(formatInt(1200)).toBe('1.200')
    expect(formatInt(1234567)).toBe('1.234.567')
    expect(formatInt(1029.6)).toBe('1.030')
  })

  it('formatAmount uses a comma and up to two decimals', () => {
    expect(formatAmount(2)).toBe('2')
    expect(formatAmount(1.5)).toBe('1,5')
    expect(formatAmount(10 / 3)).toBe('3,33')
    expect(formatAmount(1234.5)).toBe('1.234,5')
    expect(formatAmount(0.999)).toBe('1')
  })
})
