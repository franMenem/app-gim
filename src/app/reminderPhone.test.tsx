/** What `App` does for the phone's reminders. */
import { act, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { CloudProvider } from '../data/CloudProvider'
import { ReposProvider } from '../data/ReposProvider'
import { fakePhone } from '../test/fakePhone'
import { repos, resetDb } from '../test/renderScreen'
import { App } from './App'

const ana = { id: 'a1', username: 'ana', isOwner: false }
const { phone } = fakePhone()
const { loadKey } = phone

function Where() {
  const { pathname, search } = useLocation()
  return <output>{pathname + search}</output>
}

const app = () =>
  render(
    <CloudProvider account={ana} phone={phone}>
      <ReposProvider>
        <MemoryRouter useTransitions={false} initialEntries={['/rutinas']}>
          <App />
          <Where />
        </MemoryRouter>
      </ReposProvider>
    </CloudProvider>,
  )

beforeEach(async () => {
  await resetDb()
  loadKey.mockClear()
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: new EventTarget() })
})
afterEach(() => void Reflect.deleteProperty(navigator, 'serviceWorker'))

const post = (data: unknown) => act(() => void navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data })))

test('tapping a notification with the app open navigates to the reminder', () => {
  app()
  post({ type: 'AVISOS_NAVEGAR', url: `${location.origin}/avisos?aviso=x&dia=2026-12-28` })
  expect(document.querySelector('output')!.textContent).toBe('/avisos?aviso=x&dia=2026-12-28')
  expect(screen.getByRole('heading', { level: 1, name: 'Avisos' })).toBeInTheDocument()
})

test.each([
  { type: 'AVISOS_NAVEGAR', url: 'https://otro.example/avisos' },
  { type: 'AVISOS_NAVEGAR', url: 'http://localhost:3000/api/logout' },
  { type: 'AVISOS_NAVEGAR', url: 7 },
  { type: 'OTRA_COSA', url: '/avisos' },
  null,
])('%j does not move the app', data => {
  app()
  post(data)
  expect(document.querySelector('output')!.textContent).toBe('/rutinas')
})

test('with active reminders it asks for the key on opening; without them it does not', async () => {
  const view = app()
  await new Promise(resolve => setTimeout(resolve, 20))
  expect(loadKey).not.toHaveBeenCalled()
  view.unmount()
  await repos.reminders.create({ name: 'Creatina', timeOfDay: '09:00', days: [1] })
  app()
  await waitFor(() => expect(loadKey).toHaveBeenCalled())
})
