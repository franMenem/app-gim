/** The "Avisos" routes in the app. */
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, test } from 'vitest'
import { CloudProvider } from '../data/CloudProvider'
import { ReposProvider } from '../data/ReposProvider'
import { fakePhone } from '../test/fakePhone'
import { repos, resetDb } from '../test/renderScreen'
import { App } from './App'

const ana = { id: 'a1', username: 'ana', isOwner: false }

beforeEach(resetDb)

test.each([
  ['/avisos', 'Avisos'],
  ['/avisos/nuevo', 'Nuevo aviso'],
  ['/avisos/historial', 'Historial'],
  ['/avisos/x', 'Cambiar aviso'],
])('%s opens %s without the bottom bar', async (path, title) => {
  const reminder = await repos.reminders.create({ name: 'Creatina', timeOfDay: '09:00', days: [1] })
  render(
    <CloudProvider account={ana} phone={fakePhone().phone}>
      <ReposProvider>
        <MemoryRouter useTransitions={false} initialEntries={[path === '/avisos/x' ? `/avisos/${reminder.id}` : path]}>
          <App />
        </MemoryRouter>
      </ReposProvider>
    </CloudProvider>,
  )
  expect(await screen.findByRole('heading', { name: title, level: 1 })).toBeInTheDocument()
  expect(screen.queryByRole('navigation', { name: 'Secciones' })).not.toBeInTheDocument()
})
