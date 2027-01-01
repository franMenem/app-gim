import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter } from 'react-router-dom'
import { App } from '../app/App'
import { CloudProvider } from '../data/CloudProvider'
import { ReposProvider } from '../data/ReposProvider'
import { fakeServiceWorker } from '../test/fakeServiceWorker'
import { repos, resetDb, seedRoutine } from '../test/renderScreen'
import { UpdateBanner } from './UpdateBanner'

const ana = { id: 'a1', username: 'ana', isOwner: false }
const TEXT = 'Hay una versión nueva'
const ALL_TEXTS = [TEXT, 'Actualizando…', 'No se pudo. Cerrá la app y volvé a abrirla.']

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
        <MemoryRouter useTransitions={false} initialEntries={[path]}>
          <App />
        </MemoryRouter>
      </ReposProvider>
    </CloudProvider>,
  )

const alone = () =>
  render(
    <ReposProvider repos={repos}>
      <MemoryRouter useTransitions={false} initialEntries={['/rutinas']}>
        <UpdateBanner />
        <Link to="/">Hoy</Link>
      </MemoryRouter>
    </ReposProvider>,
  )

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)))
const button = () => screen.queryByRole('button', { name: 'Actualizar' })
const openSession = async () => {
  const { routine, tree } = await seedRoutine()
  return repos.sessions.start(routine.id, tree.days[0].id)
}

describe('the new version banner', () => {
  test.each(['/', '/rutina', '/comida', '/progreso', '/rutinas', '/rutinas/'])('shows on %s', async (path) => {
    withNewVersion()
    at(path)
    expect(await screen.findByText(TEXT)).toBeInTheDocument()
    expect(button()).toBeInTheDocument()
  })

  test.each(['/cuenta', '/cuenta/link', '/rutinas/agregar', '/historial/press', '/no-existe'])('does not show on %s', async (path) => {
    withNewVersion()
    at(path)
    await settle()
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument()
    expect(button()).not.toBeInTheDocument()
  })

  // on "Entrar" the version is applied by itself: a banner there would say "Actualizando…"
  test.each(['/', '/cuenta/link'])('without an account there is no banner on %s', async (path) => {
    withNewVersion()
    render(
      <ReposProvider repos={repos}>
        <MemoryRouter useTransitions={false} initialEntries={[path]}>
          <App />
        </MemoryRouter>
      </ReposProvider>,
    )
    await settle()
    for (const text of ALL_TEXTS) expect(screen.queryByText(text)).not.toBeInTheDocument()
  })

  test('the place where it is announced is there before there is anything to say, and does not steal focus', async () => {
    sw = fakeServiceWorker()
    at('/rutinas')
    await settle()
    // the banner's one is outside the screen's `main`: "Mis rutinas" has its own
    const status = screen.getAllByRole('status').find((element) => !element.closest('main') && element.textContent === '')!
    expect(status).toBeDefined()
    act(() => void sw.registration.newVersion())
    await waitFor(() => expect(status).toHaveTextContent(TEXT))
    expect(document.body).toHaveFocus()
  })

  test('while it is unknown whether there is an open session it does not show', async () => {
    withNewVersion()
    vi.spyOn(repos.sessions, 'getOpen').mockReturnValue(new Promise(() => {}))
    at('/rutinas')
    await settle()
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument()
  })

  test('with an open workout it waits, and shows on finishing it', async () => {
    withNewVersion()
    const session = await openSession()
    at('/')
    await screen.findByText('Sesión en curso')
    await settle()
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument()
    await act(async () => void (await repos.sessions.finish(session.id, {})))
    expect(await screen.findByText(TEXT)).toBeInTheDocument()
  })

  test('tapping "Actualizar" shows "Actualizando…" without a button and sends the activation', async () => {
    withNewVersion()
    const user = userEvent.setup()
    at('/rutinas')
    await user.click(await screen.findByRole('button', { name: 'Actualizar' }))
    expect(screen.getByText('Actualizando…')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Actualizar|Probar/ })).not.toBeInTheDocument()
    expect(sw.registration.waiting!.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
  })

  test('if it does not activate it says so and lets you try again', async () => {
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

  test('with a broken database it draws nothing, not even an error message; on changing section it tries again', async () => {
    withNewVersion()
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = vi.spyOn(repos.sessions, 'getOpen').mockRejectedValue(new Error('broken'))
    const user = userEvent.setup()
    // only the banner: otherwise the section's screen also crashes and hides what the banner's does
    alone()
    await settle()
    expect(logged).toHaveBeenCalled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Recargar' })).not.toBeInTheDocument()
    for (const text of ALL_TEXTS) expect(screen.queryByText(text)).not.toBeInTheDocument()
    broken.mockRestore()
    await user.click(screen.getByRole('link', { name: 'Hoy' }))
    expect(await screen.findByText(TEXT)).toBeInTheDocument()
  })

  test('leaves room at the end of the page only when there is a banner', async () => {
    sw = fakeServiceWorker()
    const { container } = alone()
    const space = () => container.querySelector('div[aria-hidden="true"]')
    await settle()
    expect(space()).not.toBeInTheDocument()
    act(() => void sw.registration.newVersion())
    await screen.findByText(TEXT)
    expect(space()).toBeInTheDocument()
  })
})
