import { describe, expect, test } from 'vitest'
import {
  formatDays, localDay, logSlot, monthSummary, normalizeDays, reminderLogId, remindersForDay, reminderTimes, validateName, validateReminder,
} from './reminders'
import hours from './fixtures/hours.json'
import type { Reminder, ReminderLog, ReminderPlan } from './types'

const stamp = { createdAt: '2026-12-20T10:00:00.000Z', updatedAt: '2026-12-20T10:00:00.000Z' }
const reminder = (id: string, fields: Partial<Reminder> = {}): Reminder =>
  ({ id, ...stamp, name: id, timeOfDay: '09:00', days: [1, 2, 3, 4, 5, 6, 7], isActive: true, ...fields })
const log = (name: string, day: string, reminderId = name): ReminderLog =>
  ({ id: `${reminderId}:${day}`, ...stamp, reminderId, name, day, takenAt: stamp.createdAt })

describe('validation', () => {
  test('name: no spaces at the ends and 1 to 80 characters by code point', () => {
    for (const name of ['a', 'Creatina 5 g', 'a'.repeat(80), '💊'.repeat(80)]) expect([name, validateName(name)]).toEqual([name, true])
    for (const name of ['', ' ', ' a', 'a ', 'a'.repeat(81), '💊'.repeat(81), 'a\u0000b', 'a\ud800']) {
      expect([name, validateName(name)]).toEqual([name, false])
    }
  })

  test('the whole reminder: name, time and days', () => {
    const good = { name: 'Magnesio', timeOfDay: '23:59', days: [7, 1] }
    expect(validateReminder(good)).toBe(true)
    for (const bad of [{ name: '' }, { timeOfDay: '24:00' }, { timeOfDay: '9:00' }, { days: [] }, { days: [0] }, { days: [8] }, { days: [1, 1] }, { days: [1.5] }]) {
      expect([bad, validateReminder({ ...good, ...bad })]).toEqual([bad, false])
    }
  })

  test('days end up sorted and without repeats', () => {
    expect(normalizeDays([5, 1, 5, 3, 1])).toEqual([1, 3, 5])
  })
})

describe('the day', () => {
  test("is the phone's local one, not the UTC one", () => {
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
    expect(localDay(new Date(2026, 11, 31, 0, 0))).toBe('2026-12-31')
  })

  test('the taken log id comes from the reminder and the day', () => {
    expect(reminderLogId('abc', '2026-12-28')).toBe('abc:2026-12-28')
  })

  test('the active ones for that weekday are due, by time and then name', () => {
    // 2026-12-28 is a Monday and 2026-12-27, a Sunday
    const list = [
      reminder('Zinc'),
      reminder('Magnesio', { timeOfDay: '22:00' }),
      reminder('Creatina'),
      reminder('Pausado', { isActive: false }),
      reminder('Martes', { days: [2] }),
      reminder('Domingo', { days: [7], timeOfDay: '07:00' }),
    ]
    expect(remindersForDay(list, '2026-12-28').map(r => r.name)).toEqual(['Creatina', 'Zinc', 'Magnesio'])
    expect(remindersForDay(list, '2026-12-27').map(r => r.name)).toEqual(['Domingo', 'Creatina', 'Zinc', 'Magnesio'])
  })
})

test('the days as shown in the list', () => {
  expect(formatDays([1, 2, 3, 4, 5, 6, 7])).toBe('todos los días')
  expect(formatDays([5, 1, 3])).toBe('lun, mié y vie')
  expect(formatDays([7])).toBe('dom')
  expect(formatDays([6, 7])).toBe('sáb y dom')
  expect(formatDays([2, 4])).toBe('mar y jue')
})

test('month summary: by name, the days taken, how many times and the total days', () => {
  const logs = [
    log('Magnesio', '2026-12-02'),
    log('Creatina', '2026-12-03', 'mañana'),
    log('Creatina', '2026-12-01', 'mañana'),
    log('Creatina', '2026-12-03', 'noche'),
    log('Creatina', '2026-11-30', 'mañana'),
    log('Creatina', '2027-01-01', 'mañana'),
  ]
  expect(monthSummary(logs, '2026-12')).toEqual([
    { name: 'Creatina', days: [{ day: '2026-12-01', count: 1, expected: 1 }, { day: '2026-12-03', count: 2, expected: 2 }], total: 2 },
    { name: 'Magnesio', days: [{ day: '2026-12-02', count: 1, expected: 1 }], total: 1 },
  ])
  expect(monthSummary([], '2026-12')).toEqual([])
})

describe('the times of a reminder (the same cases as the server)', () => {
  test.each(hours)('$nombre', ({ aviso: reminderInput, plan, horas: times }) => {
    expect(reminderTimes(reminderInput, plan as ReminderPlan | null ?? undefined)).toEqual(times)
  })

  test('the taken log id carries the time slot only if it is not the usual one', () => {
    expect(reminderLogId('a', '2027-01-05')).toBe('a:2027-01-05')
    expect(reminderLogId('a', '2027-01-05', 'k3')).toBe('a:2027-01-05:k3')
    expect(logSlot('a:2027-01-05')).toBe('')
    expect(logSlot('a:2027-01-05:k3')).toBe('k3')
  })
})

describe('history with several times', () => {
  const taken = (reminderId: string, day: string, slot: string, dayTimes?: number, name = reminderId): ReminderLog =>
    ({ ...log(name, day, reminderId), id: reminderLogId(reminderId, day, slot), ...(dayTimes ? { dayTimes } : {}) })

  test('says how many were expected that day', () => {
    const logs = [taken('a', '2027-01-05', '', 3), taken('a', '2027-01-05', 'b', 3), taken('a', '2027-01-06', '', 1)]
    expect(monthSummary(logs, '2027-01')[0].days).toEqual([
      { day: '2027-01-05', count: 2, expected: 3 }, { day: '2027-01-06', count: 1, expected: 1 },
    ])
  })

  test('without the data it counts as one, and two reminders with the same name add up', () => {
    const logs = [taken('a', '2027-01-05', '', undefined, 'Magnesio'), taken('b', '2027-01-05', '', 2, 'Magnesio')]
    expect(monthSummary(logs, '2027-01')[0].days).toEqual([{ day: '2027-01-05', count: 2, expected: 3 }])
  })

  test('uses the current name of the reminder if it still exists', () => {
    const logs = [taken('a', '2027-01-05', '', 1, 'Viejo'), taken('a', '2027-01-06', '', 1, 'Nuevo'), taken('z', '2027-01-06', '', 1, 'Borrado')]
    expect(monthSummary(logs, '2027-01', new Map([['a', 'Nuevo']])).map(s => [s.name, s.total])).toEqual([['Borrado', 1], ['Nuevo', 2]])
  })
})
