import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { ErrorBoundary, RouteErrorBoundary } from './ErrorBoundary'

function Boom(): never {
  throw new Error('se rompió')
}

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}))
afterEach(() => vi.restoreAllMocks())

test('si una pantalla falla muestra el aviso y un botón para recargar', async () => {
  const reload = vi.fn()
  vi.stubGlobal('location', { ...window.location, reload })
  render(<ErrorBoundary><Boom /></ErrorBoundary>)
  expect(screen.getByText('Algo falló al mostrar esta pantalla. Tus datos están guardados.')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Recargar' }))
  expect(reload).toHaveBeenCalledTimes(1)
  vi.unstubAllGlobals()
})

test('sin errores muestra la pantalla normal', () => {
  render(<ErrorBoundary><p>Todo bien</p></ErrorBoundary>)
  expect(screen.getByText('Todo bien')).toBeInTheDocument()
})

test('al navegar a otra ruta el aviso se limpia', async () => {
  render(
    <MemoryRouter useTransitions={false} initialEntries={['/mala']}>
      <Link to="/buena">ir</Link>
      <RouteErrorBoundary>
        <Routes>
          <Route path="/mala" element={<Boom />} />
          <Route path="/buena" element={<p>Pantalla buena</p>} />
        </Routes>
      </RouteErrorBoundary>
    </MemoryRouter>,
  )
  expect(screen.getByRole('alert')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('link', { name: 'ir' }))
  expect(screen.getByText('Pantalla buena')).toBeInTheDocument()
})
