import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../app/App'
import { CloudProvider } from '../data/CloudProvider'
import { ReposProvider } from '../data/ReposProvider'
import { fakeServiceWorker } from '../test/fakeServiceWorker'
import { repos, resetDb, seedRoutine } from '../test/renderScreen'

const ana = { id: 'a1', username: 'ana', isOwner: false }
const TEXT = 'Hay una versión nueva'

let sw: ReturnType<typeof fakeServiceWorker>

beforeEach(resetDb)
afterEach(() => {
  cleanup()
  sw.stop()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const withNewVersion = () => (sw = fakeServiceWorker({ setup: (r) => void r.newVersion() }))

const at = (path: string) =>
  render(
    <CloudProvider account={ana}>
      <ReposProvider repos={repos}>
        <MemoryRouter initialEntries={[path]}>
          <App />
        </MemoryRouter>
      </ReposProvider>
    </CloudProvider>,
  )

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)))
const button = () => screen.queryByRole('button', { name: 'Actualizar' })
const openSession = async () => {
  const { routine, tree } = await seedRoutine()
  return repos.sessions.start(routine.id, tree.days[0].id)
}

describe('el cartel de versión nueva', () => {
  test.each(['/', '/rutina', '/rutinas', '/rutinas/'])('aparece en %s', async (path) => {
    withNewVersion()
    at(path)
    expect(await screen.findByText(TEXT)).toBeInTheDocument()
    expect(button()).toBeInTheDocument()
  })

  test.each(['/cuenta', '/cuenta/link', '/rutinas/agregar', '/historial/press', '/no-existe'])('no aparece en %s', async (path) => {
    withNewVersion()
    at(path)
    await settle()
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument()
    expect(button()).not.toBeInTheDocument()
  })

  test('sin cuenta no hay cartel', async () => {
    withNewVersion()
    render(
      <ReposProvider repos={repos}>
        <MemoryRouter>
          <App />
        </MemoryRouter>
      </ReposProvider>,
    )
    await settle()
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument()
  })

  test('el lugar donde se anuncia está antes de que haya algo que decir, y no roba el foco', async () => {
    sw = fakeServiceWorker()
    at('/rutinas')
    await settle()
    const status = screen.getAllByRole('status').find((element) => element.textContent === '')!
    expect(status).toBeDefined()
    act(() => void sw.registration.newVersion())
    await waitFor(() => expect(status).toHaveTextContent(TEXT))
    expect(document.body).toHaveFocus()
  })

  test('mientras no se sabe si hay una sesión abierta no aparece', async () => {
    withNewVersion()
    vi.spyOn(repos.sessions, 'getOpen').mockReturnValue(new Promise(() => {}))
    at('/rutinas')
    await settle()
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument()
  })

  test('con un entrenamiento abierto espera, y aparece al terminarlo', async () => {
    withNewVersion()
    const session = await openSession()
    at('/')
    await screen.findByText('Sesión en curso')
    await settle()
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument()
    await act(async () => void (await repos.sessions.finish(session.id, {})))
    expect(await screen.findByText(TEXT)).toBeInTheDocument()
  })

  test('tocar Actualizar muestra "Actualizando…" sin botón y manda a activar', async () => {
    withNewVersion()
    const user = userEvent.setup()
    at('/rutinas')
    await user.click(await screen.findByRole('button', { name: 'Actualizar' }))
    expect(screen.getByText('Actualizando…')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Actualizar|Probar/ })).not.toBeInTheDocument()
    expect(sw.registration.waiting!.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
  })

  test('si no se activa lo dice y deja probar de nuevo', async () => {
    withNewVersion()
    at('/rutinas')
    const update = await screen.findByRole('button', { name: 'Actualizar' })
    vi.useFakeTimers()
    act(() => update.click())
    act(() => void vi.advanceTimersByTime(15_000))
    expect(screen.getByText('No se pudo. Cerrá la app y volvé a abrirla.')).toBeInTheDocument()
    act(() => screen.getByRole('button', { name: 'Probar de nuevo' }).click())
    expect(screen.getByText('Actualizando…')).toBeInTheDocument()
    expect(sw.registration.waiting!.postMessage).toHaveBeenCalledTimes(2)
  })

  test('con la base rota no hay cartel y la pantalla sigue en pie; al cambiar de sección vuelve a probar', async () => {
    withNewVersion()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = vi.spyOn(repos.sessions, 'getOpen').mockRejectedValue(new Error('rota'))
    const user = userEvent.setup()
    at('/rutinas')
    await settle()
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Secciones' })).toBeInTheDocument()
    broken.mockRestore()
    await user.click(screen.getByRole('link', { name: 'Hoy' }))
    expect(await screen.findByText(TEXT)).toBeInTheDocument()
  })
})
