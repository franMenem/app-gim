/** What concerns reminders on "Hoy". */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Home } from './Home'
import { CloudProvider } from '../../data/CloudProvider'
import { db } from '../../data/db'
import { fakePhone } from '../../test/fakePhone'
import { renderScreen, repos, resetDb, seedRoutine } from '../../test/renderScreen'
import type { PhoneState } from '../../data/reminders/phone'

const MONDAY = '2026-12-28'

function renderHome(state: Partial<PhoneState> = {}) {
  const fake = fakePhone(state)
  const view = renderScreen('/', { '/': <CloudProvider phone={fake.phone}><Home /></CloudProvider> })
  return { ...view, ...fake }
}

const create = (name: string, timeOfDay = '09:00', days = [1, 2, 3, 4, 5, 6, 7]) => repos.reminders.create({ name, timeOfDay, days })
const section = () => screen.findByRole('region', { name: 'Avisos de hoy' })
const logs = () => db.reminderLogs.toArray()

beforeEach(async () => {
  await resetDb()
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 28, 10, 0))
  await seedRoutine()
})
afterEach(() => void vi.useRealTimers())

describe('"Avisos de hoy"', () => {
  test('lists today\'s by time, below the day that is up, and "Ver todos" leads to Reminders', async () => {
    await create('Omega 3', '13:30')
    await create('Creatina')
    await create('De los martes', '08:00', [2])
    const { user, currentPath } = renderHome()

    const list = within(await section())
    const rows = await list.findAllByRole('listitem')
    expect(rows.map(r => r.textContent)).toEqual(['Creatina9:00Tomado', 'Omega 313:30Tomado'])
    const featured = screen.getByRole('heading', { name: 'Lunes' })
    expect(featured.compareDocumentPosition(rows[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await user.click(list.getByRole('link', { name: 'Ver todos' }))
    expect(currentPath()).toBe('/avisos')
  })

  test('"Tomado" shows the time and tapping it undoes it', async () => {
    await create('Creatina')
    const { user } = renderHome()
    vi.setSystemTime(new Date(2026, 11, 28, 9, 4))
    await user.click(await screen.findByRole('button', { name: 'Tomado' }))
    const taken = await screen.findByRole('button', { name: 'Tomado a las 9:04. Tocar para deshacer' })
    expect(taken).toHaveTextContent('9:04')
    expect(taken).toHaveAccessibleDescription('Creatina')
    expect(await logs()).toMatchObject([{ day: MONDAY }])

    await user.click(taken)
    expect(await screen.findByRole('button', { name: 'Tomado' })).toBeInTheDocument()
    expect(await logs()).toEqual([])
  })

  test('tapping right after midnight marks the day the row shows', async () => {
    vi.setSystemTime(new Date(2026, 11, 28, 23, 59, 59))
    await create('Magnesio', '22:00')
    renderHome()
    const button = await screen.findByRole('button', { name: 'Tomado' })
    vi.setSystemTime(new Date(2026, 11, 29, 0, 0, 30))
    fireEvent.click(button)
    await waitFor(async () => expect(await logs()).toMatchObject([{ day: MONDAY }]))
  })

  test('on returning to the app another day the list changes', async () => {
    await create('Creatina')
    await create('De los martes', '08:00', [2])
    await repos.reminders.markTaken((await repos.reminders.list())[1].id, MONDAY)
    renderHome()
    await screen.findByRole('button', { name: /Tocar para deshacer/ })
    expect(screen.queryByText('De los martes')).not.toBeInTheDocument()

    vi.setSystemTime(new Date(2026, 11, 29, 8, 0))
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    expect(await screen.findByText('De los martes')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Tocar para deshacer/ })).not.toBeInTheDocument()
  })

  test('without any reminder created there is a single row that leads to Reminders', async () => {
    const { user, currentPath } = renderHome()
    await user.click(await screen.findByRole('link', { name: 'Avisos y suplementos' }))
    expect(screen.queryByText('Avisos de hoy')).not.toBeInTheDocument()
    expect(currentPath()).toBe('/avisos')
  })

  test('with reminders but none today it says so and "Ver todos" stays', async () => {
    await create('De los martes', '08:00', [2])
    renderHome()
    const found = within(await section())
    expect(await found.findByText('Hoy no tenés ninguno.')).toBeInTheDocument()
    expect(found.getByRole('link', { name: 'Ver todos' })).toBeInTheDocument()
  })

  test('is there with an open session too', async () => {
    await create('Creatina')
    const tree = (await repos.routines.getActiveTree())!
    await repos.sessions.start(tree.routine.id, tree.days[0].id)
    renderHome()
    expect(await screen.findByText('Sesión en curso')).toBeInTheDocument()
    expect(within(await section()).getByText('Creatina')).toBeInTheDocument()
  })

  test('is there without a routine too', async () => {
    await resetDb()
    await create('Creatina')
    renderHome()
    expect(await screen.findByText(/Todavía no tenés una rutina/)).toBeInTheDocument()
    expect(within(await section()).getByText('Creatina')).toBeInTheDocument()
  })

  test('is there with the open session of a routine that is no longer active too', async () => {
    await create('Creatina')
    const tree = (await repos.routines.getActiveTree())!
    await repos.sessions.start(tree.routine.id, tree.days[0].id)
    await db.routines.update(tree.routine.id, { isActive: false })
    renderHome()
    expect(await screen.findByRole('button', { name: 'Seguir lunes' })).toBeInTheDocument()
    expect(within(await section()).getByText('Creatina')).toBeInTheDocument()
  })

  test('a name without spaces can break', async () => {
    await create('x'.repeat(80))
    renderHome()
    expect(await screen.findByText('x'.repeat(80))).toHaveClass('[overflow-wrap:anywhere]')
  })
})

describe('reminders turned off on this phone', () => {
  const off = 'Apagados en este teléfono.'

  test('says so below the title, leads to Reminders and can be closed', async () => {
    await create('Creatina')
    const { user, phone } = renderHome()
    const notice = await screen.findByText(off, { exact: false })
    expect(screen.getByRole('link', { name: 'Prender' })).toHaveAttribute('href', '/avisos')
    expect(screen.getByRole('heading', { level: 1 }).compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Cerrar' }))
    expect(phone.hideNotice).toHaveBeenCalled()
    expect(screen.queryByText(off, { exact: false })).not.toBeInTheDocument()
  })

  test.each([
    { status: 'off', hasKey: false },
    { status: 'off', noticeHidden: true },
    { status: 'on' },
    { status: 'install' },
    { status: 'unavailable' },
  ] as const)('%j: does not say it', async state => {
    await create('Creatina')
    renderHome(state)
    await screen.findByRole('button', { name: 'Tomado' })
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(screen.queryByText(off, { exact: false })).not.toBeInTheDocument()
  })

  test('without active reminders it says nothing, neither turned off nor expired access', async () => {
    const paused = await create('Creatina')
    await repos.reminders.setActive(paused.id, false)
    const view = renderHome()
    await section()
    expect(screen.queryByText(off, { exact: false })).not.toBeInTheDocument()
    act(() => view.set({ status: 'expired' }))
    expect(screen.queryByText(/contraseña/)).not.toBeInTheDocument()
  })

  test.each(['stopped', 'blocked'] as const)('%s: says it stopped receiving, leads to Reminders and they can be left off', async status => {
    await create('Creatina')
    const { user, phone } = renderHome({ status, wasOn: true, noticeHidden: true })
    expect(await screen.findByText('Este teléfono dejó de recibir avisos.', { exact: false })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver cómo arreglarlo' })).toHaveAttribute('href', '/avisos')
    await user.click(screen.getByRole('button', { name: 'Dejarlos apagados en este teléfono' }))
    expect(phone.disable).toHaveBeenCalled()
  })

  test('blocked without having turned them on here: says nothing', async () => {
    await create('Creatina')
    renderHome({ status: 'blocked' })
    await screen.findByRole('button', { name: 'Tomado' })
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(screen.queryByText(/dejó de recibir/)).not.toBeInTheDocument()
  })

  test('with expired access it says it will not ring, with the link to Account', async () => {
    await create('Creatina')
    renderHome({ status: 'expired', noticeHidden: true })
    expect(await screen.findByText('Este teléfono no va a sonar hasta que pongas tu contraseña.', { exact: false })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ir a Cuenta' })).toHaveAttribute('href', '/cuenta')
  })
})

test('a reminder not uploaded says so only after 3 seconds', async () => {
  await create('Creatina')
  renderHome()
  await screen.findByRole('button', { name: 'Tomado' })
  expect(screen.queryByText(/Sin subir todavía/)).not.toBeInTheDocument()
  expect(await screen.findByText('9:00 · Sin subir todavía', {}, { timeout: 4500 })).toBeInTheDocument()
}, 10_000)
