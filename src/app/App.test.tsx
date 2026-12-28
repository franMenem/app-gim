import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { ReposProvider } from '../data/ReposProvider'
import { App } from './App'

test('la navegación inferior lleva a cada sección', async () => {
  const user = userEvent.setup()
  render(
    <ReposProvider>
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>
    </ReposProvider>,
  )
  await user.click(screen.getByRole('link', { name: 'Mis rutinas' }))
  expect(screen.getByRole('heading', { name: 'Mis rutinas' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Mis rutinas' })).toHaveAttribute('aria-current', 'page')
})

const at = (path: string) =>
  render(
    <ReposProvider>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </ReposProvider>,
  )

test.each([['/rutinas/agregar', 'Agregar rutina'], ['/rutinas/agregar/', 'Agregar rutina'], ['/cuenta', 'Cuenta'], ['/cuenta/', 'Cuenta']])(
  '%s tiene su pantalla, con volver a Mis rutinas y sin barra',
  (path, title) => {
    at(path)
    expect(screen.getByRole('heading', { name: title, level: 1 })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver a Mis rutinas' })).toHaveAttribute('href', '/rutinas')
    expect(screen.queryByRole('navigation', { name: 'Secciones' })).not.toBeInTheDocument()
  },
)

test('en la página del link se sigue viendo la barra', () => {
  at('/cuenta/link')
  expect(screen.getByRole('navigation', { name: 'Secciones' })).toBeInTheDocument()
})
