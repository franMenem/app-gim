import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, parsePath, useLocation, useNavigate, type NavigateFunction } from 'react-router-dom'
import { CloudProvider } from '../data/CloudProvider'
import { db } from '../data/db'
import { ReposProvider } from '../data/ReposProvider'
import { resetDb } from '../test/renderScreen'
import { App } from './App'
import { useGoToNotedDay } from './foodDay'

/* The day that "Comida" shows, with the whole app: each case ends by tapping a meal and checks where it would log. */

const at = (day: number, hour: number, minute = 0) => new Date(2026, 2, day, hour, minute)
const account = { id: 'a1', username: 'ana', isOwner: false }

let navigate: NavigateFunction
let location = ''
let goToNotedDay: (day: string) => void
function Probe() {
  navigate = useNavigate()
  goToNotedDay = useGoToNotedDay()
  const { pathname, search } = useLocation()
  location = pathname + search
  return null
}

function open(path: string, below: string[] = [], state?: unknown) {
  const user = userEvent.setup()
  const view = render(
    <CloudProvider account={account}>
      <ReposProvider>
        <MemoryRouter useTransitions={false} initialEntries={[...below, { ...parsePath(path), state }]} initialIndex={below.length}>
          <App />
          <Probe />
        </MemoryRouter>
      </ReposProvider>
    </CloudProvider>,
  )
  return { user, ...view }
}

function setVisibility(state: DocumentVisibilityState) {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)
  act(() => void document.dispatchEvent(new Event('visibilitychange')))
}
const leave = () => setVisibility('hidden')
function comeBack(when: Date) {
  vi.setSystemTime(when)
  setVisibility('visible')
}

/** Taps the "+" of dinner and tells which day it would land on. */
async function dinnerDay(user: ReturnType<typeof userEvent.setup>, heading: string): Promise<string | null> {
  await user.click(screen.getByRole('link', { name: 'Agregar a cena' }))
  expect(screen.getByRole('heading', { level: 1, name: heading })).toBeInTheDocument()
  return new URLSearchParams(location.split('?')[1]).get('dia')
}

const goBack = () => act(() => void navigate(-1))
const previousDay = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Día anterior' }))

beforeEach(async () => {
  await resetDb()
  localStorage.clear()
  await db.meta.put({ key: 'lastSyncAt', value: at(10, 8).toISOString() })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(at(10, 12))
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

test('the next day it shows the new day', async () => {
  const { user } = open('/comida')
  leave()
  comeBack(at(11, 9))
  expect(location).toBe('/comida')
  expect(await dinnerDay(user, 'Hoy · Cena')).toBe('2026-03-11')
})

test('the next day, having been left on an earlier one, goes to today without adding a history entry', async () => {
  const { user } = open('/rutina')
  await act(() => void navigate('/comida'))
  await previousDay(user)
  leave()
  comeBack(at(11, 9))
  expect(location).toBe('/comida')
  goBack()
  expect(location).toBe('/rutina')
  await act(() => void navigate('/comida'))
  expect(await dinnerDay(user, 'Hoy · Cena')).toBe('2026-03-11')
})

test('the same day, 31 minutes later and having been left on yesterday, goes to today', async () => {
  const { user } = open('/comida')
  await previousDay(user)
  leave()
  comeBack(at(10, 12, 31))
  expect(location).toBe('/comida')
  expect(await dinnerDay(user, 'Hoy · Cena')).toBe('2026-03-10')
})

test('5 minutes later it stays on yesterday', async () => {
  const { user } = open('/comida')
  await previousDay(user)
  leave()
  comeBack(at(10, 12, 5))
  expect(location).toBe('/comida?dia=2026-03-09')
  expect(await dinnerDay(user, 'Ayer · Cena')).toBe('2026-03-09')
})

test('the next day on yesterday\'s "Agregar": it keeps its own day and, going back, goes to today', async () => {
  const { user } = open('/comida')
  await previousDay(user)
  await user.click(screen.getByRole('link', { name: 'Agregar a cena' }))
  leave()
  comeBack(at(11, 9))
  expect(location).toBe('/comida/agregar?dia=2026-03-09&comida=cena')
  expect(screen.getByRole('heading', { level: 1, name: 'lun 9 mar · Cena' })).toBeInTheDocument()
  goBack()
  expect(location).toBe('/comida')
  expect(await dinnerDay(user, 'Hoy · Cena')).toBe('2026-03-11')
})

test('the same when going back with the "Agregar" arrow', async () => {
  const { user } = open('/comida')
  await previousDay(user)
  await user.click(screen.getByRole('link', { name: 'Agregar a cena' }))
  leave()
  comeBack(at(10, 13))
  await user.click(screen.getByRole('link', { name: 'Volver a Comida' }))
  expect(location).toBe('/comida')
  expect(await dinnerDay(user, 'Hoy · Cena')).toBe('2026-03-10')
})

test('applies even if the app was hidden on another screen', async () => {
  const { user } = open('/comida?dia=2026-03-09')
  await act(() => void navigate('/rutina'))
  leave()
  comeBack(at(10, 13))
  goBack()
  expect(location).toBe('/comida')
  expect(await dinnerDay(user, 'Hoy · Cena')).toBe('2026-03-10')
})

test("reloading yesterday's /comida?dia= the next day goes to today", async () => {
  const first = open('/comida?dia=2026-03-09')
  leave()
  first.unmount()
  vi.setSystemTime(at(11, 9))
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const { user } = open('/comida?dia=2026-03-09')
  expect(location).toBe('/comida')
  expect(await dinnerDay(user, 'Hoy · Cena')).toBe('2026-03-11')
})

/** What the screens that log, save or delete do when they finish. */
const finishNoting = (day: string) => act(() => goToNotedDay(day))

test.each([
  ['sin haberse ocultado', false],
  ['habiéndose ocultado antes de la medianoche', true],
])('a dinner started before midnight and saved at 0:10 (%s) shows its day, and in the morning goes to today', async (_, hidden) => {
  vi.setSystemTime(at(10, 23, 50))
  const { user } = open('/comida')
  await user.click(screen.getByRole('link', { name: 'Agregar a cena' }))
  if (hidden) {
    leave()
    comeBack(at(11, 0, 10))
  } else vi.setSystemTime(at(11, 0, 10))
  await finishNoting('2026-03-10')
  expect(location).toBe('/comida?dia=2026-03-10')
  expect(screen.getByText('Ayer')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Agregar a cena' })).toHaveAttribute('href', '/comida/agregar?dia=2026-03-10&comida=cena')

  leave()
  comeBack(at(11, 8))
  expect(location).toBe('/comida')
  expect(await dinnerDay(user, 'Hoy · Cena')).toBe('2026-03-11')
})

test('the exception for what was just logged applies only once', async () => {
  const { user } = open('/comida/agregar?dia=2026-03-09&comida=cena')
  await finishNoting('2026-03-09')
  await act(() => void navigate('/rutina'))
  leave()
  comeBack(at(10, 13))
  goBack()
  expect(location).toBe('/comida')
  expect(await dinnerDay(user, 'Hoy · Cena')).toBe('2026-03-10')
})

test('going back to the day never overwrites another section', async () => {
  open('/comida/agregar?dia=2026-03-09&comida=cena', ['/rutina'], { pasos: 1 })
  await finishNoting('2026-03-09')
  expect(location).toBe('/rutina')
})

test('if storage fails, the app keeps working', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('bloqueado') })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('bloqueado') })
  const { user } = open('/comida')
  leave()
  comeBack(at(11, 9))
  expect(await dinnerDay(user, 'Hoy · Cena')).toBe('2026-03-11')
})

test('with storage failing, being left on yesterday and coming back 31 minutes later shows today', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('bloqueado') })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('bloqueado') })
  const { user } = open('/comida')
  await previousDay(user)
  leave()
  comeBack(at(10, 12, 31))
  expect(location).toBe('/comida')
  expect(await dinnerDay(user, 'Hoy · Cena')).toBe('2026-03-10')
})

test('the first hidden time counts: another tab removed the mark and there were two "hidden" in a row', async () => {
  const { user } = open('/comida')
  await previousDay(user)
  leave()
  localStorage.clear()
  vi.setSystemTime(at(10, 12, 20))
  leave()
  comeBack(at(10, 12, 31))
  expect(location).toBe('/comida')
})

test.each(['/comida/agregar', '/comida/agregar?dia=2026-03-11&comida=cena', '/comida/agregar?dia=2026-03-09&comida=postre'])(
  '%s goes to the day',
  (path) => {
    open(path)
    expect(location).toBe('/comida')
  },
)

test('the menu: Food between Routine and Progress, visible on /comida and not on "Agregar"', async () => {
  const { user } = open('/rutina')
  const names = () => [...screen.getByRole('navigation', { name: 'Secciones' }).querySelectorAll('a')].map((a) => a.textContent)
  expect(names()).toEqual(['Hoy', 'Rutina', 'Comida', 'Progreso', 'Mis rutinas'])
  await user.click(screen.getByRole('link', { name: 'Comida' }))
  expect(screen.getByRole('heading', { level: 1, name: 'Comida' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Comida' })).toHaveAttribute('aria-current', 'page')
  await user.click(screen.getByRole('link', { name: 'Agregar a cena' }))
  expect(screen.queryByRole('navigation', { name: 'Secciones' })).not.toBeInTheDocument()
})
