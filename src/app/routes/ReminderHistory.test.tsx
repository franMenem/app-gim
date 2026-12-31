import { screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ReminderHistory } from './ReminderHistory'
import { db } from '../../data/db'
import { renderScreen, repos, resetDb } from '../../test/renderScreen'

const render = () => renderScreen('/avisos/historial', { '/avisos/historial': <ReminderHistory /> })

/** Marks `name` on `day` at `hour`:`minute`. */
async function taken(id: string, day: string, hour = 9, minute = 4) {
  const [y, m, d] = day.split('-').map(Number)
  vi.setSystemTime(new Date(y, m - 1, d, hour, minute))
  await repos.reminders.markTaken(id, day)
  vi.setSystemTime(new Date(2026, 11, 28, 20, 0))
}
const create = (name: string, timeOfDay = '09:00') => repos.reminders.create({ name, timeOfDay, days: [1, 2, 3, 4, 5, 6, 7] })
const month = (name: string) => screen.findByRole('heading', { name, level: 2 })
const cell = (label: string) => screen.getByRole('img', { name: label })

beforeEach(async () => {
  await resetDb()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 28, 20, 0))
})
afterEach(() => void vi.useRealTimers())

test('by name, in time order, with the current month, the taken days and the latest ones', async () => {
  const omega = await create('Omega 3', '13:30')
  const creatina = await create('Creatina')
  await taken(creatina.id, '2026-12-28')
  await taken(creatina.id, '2026-12-27', 11, 40)
  await taken(creatina.id, '2026-12-26', 9, 3)
  await taken(creatina.id, '2026-12-02')
  await taken(omega.id, '2026-12-05')
  const { user, currentPath } = render()

  await month('Diciembre')
  expect(await screen.findByText('Tomado 4 días en diciembre')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Creatina' })).toHaveAttribute('aria-pressed', 'true')
  expect(cell('1: sin tomar')).toHaveTextContent('1')
  expect(cell('2: tomado')).toBeInTheDocument()
  expect(cell('28: hoy, tomado')).toBeInTheDocument()
  expect(screen.queryByRole('img', { name: /^29:/ })).not.toBeInTheDocument()
  const last = within(screen.getByRole('region', { name: 'Últimos' })).getAllByRole('listitem')
  expect(last.map(li => li.textContent)).toEqual([
    'HoyTomado a las 9:04', 'Dom 27 dicTomado a las 11:40', 'Sáb 26 dicTomado a las 9:03',
  ])

  await user.click(screen.getByRole('button', { name: 'Omega 3' }))
  expect(screen.getByText('Tomado 1 día en diciembre')).toBeInTheDocument()

  await user.click(screen.getByRole('link', { name: 'Volver a Avisos' }))
  expect(currentPath()).toBe('/avisos')
})

test('the calendar starts on Monday', async () => {
  await create('Creatina')
  render()
  await month('Diciembre')
  const grid = (await screen.findByRole('img', { name: '1: sin tomar' })).parentElement!
  // 7 headers and, since 1 December 2026 is a Tuesday, one gap
  expect([...grid.children].slice(0, 7).map(c => c.textContent)).toEqual(['L', 'M', 'M', 'J', 'V', 'S', 'D'])
  expect(grid.children[7]).toBeEmptyDOMElement()
  expect(grid.children[8]).toBe(cell('1: sin tomar'))
})

test('does not go past the current month, an empty month says so and the chosen name is kept', async () => {
  await create('Creatina')
  const omega = await create('Omega 3', '13:30')
  await taken(omega.id, '2026-10-03')
  const { user } = render()
  await month('Diciembre')
  expect(screen.getByRole('button', { name: 'Mes siguiente' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Omega 3' }))

  await user.click(screen.getByRole('button', { name: 'Mes anterior' }))
  await month('Noviembre')
  expect(await screen.findByText('Nada tomado en noviembre')).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Últimos' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Omega 3' })).toHaveAttribute('aria-pressed', 'true')
  expect(cell('30: sin tomar')).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Mes anterior' }))
  expect(await screen.findByText('Tomado 1 día en octubre')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Mes siguiente' }))
  await month('Noviembre')
})

test('without choosing anything, changing month keeps the one that was being viewed', async () => {
  const creatina = await create('Creatina')
  await create('Omega 3', '13:30')
  await taken(creatina.id, '2026-11-03')
  await repos.reminders.remove(creatina.id)
  const { user } = render()
  await month('Diciembre')
  await user.click(screen.getByRole('button', { name: 'Mes anterior' }))
  await month('Noviembre')
  expect(await screen.findByRole('button', { name: 'Creatina' })).toBeInTheDocument() // deleted, with what was taken
  expect(screen.getByRole('button', { name: 'Omega 3' })).toHaveAttribute('aria-pressed', 'true')
})

test('two reminders with the same name go together: the total counts days and the day says how many doses', async () => {
  const morning = await create('Creatina')
  const night = await create('Creatina', '22:00')
  await taken(morning.id, '2026-12-28')
  await taken(night.id, '2026-12-28', 22, 0)
  render()
  expect(await screen.findByText('Tomado 1 día en diciembre')).toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: 'Creatina' })).toHaveLength(1)
  expect(cell('28: hoy, tomado 2 veces')).toHaveTextContent('2')
})

test('a paused reminder with nothing taken that month is not offered', async () => {
  await create('Creatina')
  const paused = await create('Vitamina D', '10:00')
  await repos.reminders.setActive(paused.id, false)
  await taken(paused.id, '2026-11-01')
  const { user } = render()
  await screen.findByText('Nada tomado en diciembre')
  expect(screen.queryByRole('button', { name: 'Vitamina D' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Mes anterior' }))
  expect(await screen.findByRole('button', { name: 'Vitamina D' })).toBeInTheDocument()
})

test('from another year it says the year', async () => {
  await create('Creatina')
  const { user } = render()
  await month('Diciembre')
  for (let i = 0; i < 12; i++) await user.click(screen.getByRole('button', { name: 'Mes anterior' }))
  await month('Diciembre 2025')
  expect(await screen.findByText('Nada tomado en diciembre de 2025')).toBeInTheDocument()
  expect(await db.reminders.count()).toBe(1)
})

test('without reminders or anything taken, the empty month', async () => {
  render()
  expect(await screen.findByText('Nada tomado en diciembre')).toBeInTheDocument()
})
