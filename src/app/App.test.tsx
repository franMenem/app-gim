import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { CloudProvider } from '../data/CloudProvider'
import { ReposProvider } from '../data/ReposProvider'
import { App } from './App'

const ana = { id: 'a1', username: 'ana', isOwner: false }

// with an account: without one only "Entrar" is shown (`SignIn.test.tsx`)
const at = (path: string) =>
  render(
    <CloudProvider account={ana}>
      <ReposProvider>
        <MemoryRouter useTransitions={false} initialEntries={[path]}>
          <App />
        </MemoryRouter>
      </ReposProvider>
    </CloudProvider>,
  )

test('the bottom navigation leads to "Mis rutinas"', async () => {
  const user = userEvent.setup()
  at('/')
  await user.click(screen.getByRole('link', { name: 'Mis rutinas' }))
  expect(screen.getByRole('heading', { name: 'Mis rutinas' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Mis rutinas' })).toHaveAttribute('aria-current', 'page')
})

test.each([['/rutinas/agregar', 'Agregar rutina'], ['/rutinas/agregar/', 'Agregar rutina'], ['/cuenta', 'Cuenta'], ['/cuenta/', 'Cuenta']])(
  '%s has its own screen, with a link back to "Mis rutinas" and no navigation bar',
  (path, title) => {
    at(path)
    expect(screen.getByRole('heading', { name: title, level: 1 })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver a Mis rutinas' })).toHaveAttribute('href', '/rutinas')
    expect(screen.queryByRole('navigation', { name: 'Secciones' })).not.toBeInTheDocument()
  },
)

test('the navigation bar still shows on the link page', () => {
  at('/cuenta/link')
  expect(screen.getByRole('navigation', { name: 'Secciones' })).toBeInTheDocument()
})

test.each(['/cuenta/link', '/cuenta/link/'])('signed out, %s shows the link page without the navigation bar', async path => {
  render(
    <ReposProvider>
      <MemoryRouter useTransitions={false} initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </ReposProvider>,
  )
  expect(await screen.findByText('Este link ya no sirve. Pedí uno nuevo.')).toBeInTheDocument()
  expect(screen.queryByRole('navigation', { name: 'Secciones' })).not.toBeInTheDocument()
})

test('Progress sits between Food and "Mis rutinas"', async () => {
  const user = userEvent.setup()
  at('/')
  const tabs = within(screen.getByRole('navigation', { name: 'Secciones' })).getAllByRole('link')
  expect(tabs.map((t) => t.textContent)).toEqual(['Hoy', 'Rutina', 'Comida', 'Progreso', 'Mis rutinas'])
  await user.click(screen.getByRole('link', { name: 'Progreso' }))
  expect(await screen.findByRole('heading', { name: 'Progreso', level: 1 })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Progreso' })).toHaveAttribute('aria-current', 'page')
})
