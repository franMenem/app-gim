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

describe('validar', () => {
  test('nombre: sin espacios en las puntas y de 1 a 80 caracteres por code point', () => {
    for (const name of ['a', 'Creatina 5 g', 'a'.repeat(80), '💊'.repeat(80)]) expect([name, validateName(name)]).toEqual([name, true])
    for (const name of ['', ' ', ' a', 'a ', 'a'.repeat(81), '💊'.repeat(81), 'a\u0000b', 'a\ud800']) {
      expect([name, validateName(name)]).toEqual([name, false])
    }
  })

  test('el aviso entero: nombre, hora y días', () => {
    const good = { name: 'Magnesio', timeOfDay: '23:59', days: [7, 1] }
    expect(validateReminder(good)).toBe(true)
    for (const bad of [{ name: '' }, { timeOfDay: '24:00' }, { timeOfDay: '9:00' }, { days: [] }, { days: [0] }, { days: [8] }, { days: [1, 1] }, { days: [1.5] }]) {
      expect([bad, validateReminder({ ...good, ...bad })]).toEqual([bad, false])
    }
  })

  test('los días quedan ordenados y sin repetir', () => {
    expect(normalizeDays([5, 1, 5, 3, 1])).toEqual([1, 3, 5])
  })
})

describe('el día', () => {
  test('es el local del teléfono, no el de UTC', () => {
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
    expect(localDay(new Date(2026, 11, 31, 0, 0))).toBe('2026-12-31')
  })

  test('el id de lo tomado sale del aviso y el día', () => {
    expect(reminderLogId('abc', '2026-12-28')).toBe('abc:2026-12-28')
  })

  test('tocan los activos de ese día de la semana, por hora y después nombre', () => {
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

test('los días para la lista', () => {
  expect(formatDays([1, 2, 3, 4, 5, 6, 7])).toBe('todos los días')
  expect(formatDays([5, 1, 3])).toBe('lun, mié y vie')
  expect(formatDays([7])).toBe('dom')
  expect(formatDays([6, 7])).toBe('sáb y dom')
  expect(formatDays([2, 4])).toBe('mar y jue')
})

test('resumen del mes: por nombre, los días tomados, cuántas veces y el total de días', () => {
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

describe('las horas de un aviso (los mismos casos que el servidor)', () => {
  test.each(hours)('$nombre', ({ aviso: reminderInput, plan, horas: times }) => {
    expect(reminderTimes(reminderInput, plan as ReminderPlan | null ?? undefined)).toEqual(times)
  })

  test('el id de lo tomado lleva la hora solo si no es la de siempre', () => {
    expect(reminderLogId('a', '2027-01-05')).toBe('a:2027-01-05')
    expect(reminderLogId('a', '2027-01-05', 'k3')).toBe('a:2027-01-05:k3')
    expect(logSlot('a:2027-01-05')).toBe('')
    expect(logSlot('a:2027-01-05:k3')).toBe('k3')
  })
})

describe('historial con varias horas', () => {
  const taken = (reminderId: string, day: string, slot: string, dayTimes?: number, name = reminderId): ReminderLog =>
    ({ ...log(name, day, reminderId), id: reminderLogId(reminderId, day, slot), ...(dayTimes ? { dayTimes } : {}) })

  test('dice cuántas se esperaban ese día', () => {
    const logs = [taken('a', '2027-01-05', '', 3), taken('a', '2027-01-05', 'b', 3), taken('a', '2027-01-06', '', 1)]
    expect(monthSummary(logs, '2027-01')[0].days).toEqual([
      { day: '2027-01-05', count: 2, expected: 3 }, { day: '2027-01-06', count: 1, expected: 1 },
    ])
  })

  test('sin el dato cuenta como una, y dos avisos con el mismo nombre se suman', () => {
    const logs = [taken('a', '2027-01-05', '', undefined, 'Magnesio'), taken('b', '2027-01-05', '', 2, 'Magnesio')]
    expect(monthSummary(logs, '2027-01')[0].days).toEqual([{ day: '2027-01-05', count: 2, expected: 3 }])
  })

  test('usa el nombre actual del aviso si todavía existe', () => {
    const logs = [taken('a', '2027-01-05', '', 1, 'Viejo'), taken('a', '2027-01-06', '', 1, 'Nuevo'), taken('z', '2027-01-06', '', 1, 'Borrado')]
    expect(monthSummary(logs, '2027-01', new Map([['a', 'Nuevo']])).map(s => [s.name, s.total])).toEqual([['Borrado', 1], ['Nuevo', 2]])
  })
})
