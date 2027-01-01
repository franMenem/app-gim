import { addDays, dayTitle, localDay, parseDay, resolveDay, weekStart, awayTooLong } from './days'

describe('days', () => {
  it('localDay uses the local calendar, at any time of day', () => {
    expect(localDay(new Date(2026, 11, 28, 0, 0))).toBe('2026-12-28')
    expect(localDay(new Date(2026, 11, 28, 23, 59))).toBe('2026-12-28')
    expect(localDay(new Date(2026, 0, 5, 12))).toBe('2026-01-05')
  })

  it('parseDay accepts only dates that exist', () => {
    expect(parseDay('2026-12-01')).toEqual({ y: 2026, m: 12, d: 1 })
    expect(parseDay('2028-02-29')).toEqual({ y: 2028, m: 2, d: 29 })
    for (const bad of ['2026-02-29', '2026-04-31', '2026-13-01', '2026-00-10', '2026-12-00', '2026-1-5', '26-12-28', '2026-12-28T00:00', ''])
      expect(parseDay(bad), bad).toBeUndefined()
  })

  it('addDays crosses months, years and February 29', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29')
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28')
    expect(addDays('2026-12-28', 0)).toBe('2026-12-28')
  })

  it('weekStart is Monday', () => {
    expect(weekStart('2026-12-28')).toBe('2026-12-28') // Monday
    expect(weekStart('2026-12-27')).toBe('2026-12-21') // Sunday
    expect(weekStart('2027-01-01')).toBe('2026-12-28') // Friday of the following year
  })

  it('dayTitle says "Hoy", "Ayer" or the short date', () => {
    expect(dayTitle('2026-12-28', '2026-12-28')).toBe('Hoy')
    expect(dayTitle('2026-12-27', '2026-12-28')).toBe('Ayer')
    expect(dayTitle('2026-12-31', '2027-01-01')).toBe('Ayer')
    expect(dayTitle('2026-12-26', '2026-12-28')).toBe('sáb 26 dic')
  })

  it('resolveDay: invalid, future or missing is today', () => {
    const today = '2026-12-28'
    expect(resolveDay('2026-12-26', today)).toBe('2026-12-26')
    expect(resolveDay(today, today)).toBe(today)
    for (const param of [null, '', 'ayer', '2026-02-29', '2026-12-29', '2027-01-01'])
      expect(resolveDay(param, today), String(param)).toBe(today)
  })
})

test('goes back to today if more than 30 minutes have passed or the date changed', () => {
  const at = (day: number, hour: number, minute: number, second = 0) => new Date(2026, 2, day, hour, minute, second).getTime()
  expect(awayTooLong(at(10, 12, 0), at(10, 12, 5))).toBe(false)
  expect(awayTooLong(at(10, 12, 0), at(10, 12, 30))).toBe(false)
  expect(awayTooLong(at(10, 12, 0), at(10, 12, 30, 1))).toBe(true)
  expect(awayTooLong(at(10, 23, 59), at(11, 0, 1))).toBe(true)
})
