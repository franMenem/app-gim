import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { History } from './History'
import { Progress } from './Progress'
import { Routines } from './Routines'
import { repos, renderScreen, resetDb, seedRoutine } from '../../test/renderScreen'
import { sampleDraft } from '../../data/testFixtures'
import { parseRoutineCsv } from '../../domain/csv/parse'
import { db } from '../../data/db'
import { CloudProvider } from '../../data/CloudProvider'
import { shareOrDownload } from '../../lib/share'
import { exerciseKey } from '../../domain/text'
import { DOUBLE_TAP_MS } from '../../lib/touch'

vi.mock('../../lib/share', () => ({ shareOrDownload: vi.fn() }))
const share = vi.mocked(shareOrDownload)

const ACCOUNT = { id: 'a1', username: 'ana', isOwner: false }

function renderRoutines() {
  return renderScreen('/rutinas', { '/rutinas': <CloudProvider account={ACCOUNT}><Routines /></CloudProvider> })
}

async function openOptions(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Más opciones' }))
}

const scroll = vi.fn()
beforeEach(async () => {
  await resetDb()
  share.mockReset()
  scroll.mockReset()
  vi.stubGlobal('scrollTo', scroll) // jsdom does not implement it
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('active and previous routines', () => {
  test('"Exportar CSV" shares within the tap, without waiting for anything', async () => {
    await seedRoutine()
    share.mockResolvedValue('shared')
    const { user } = renderRoutines()
    await openOptions(user)
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }))
    expect(share).toHaveBeenCalledTimes(1)
  })

  test('"Exportar CSV" shares a file that imports back the same', async () => {
    await seedRoutine()
    share.mockResolvedValue('shared')
    const { user } = renderRoutines()

    await openOptions(user)
    await user.click(screen.getByRole('button', { name: 'Exportar CSV' }))

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1))
    const file = share.mock.calls[0][0]
    expect(file.name).toBe('Rutina 5 días.csv')
    const parsed = parseRoutineCsv(await file.text())
    expect(parsed.ok && parsed.draft).toEqual(sampleDraft())
  })

  test('shows the active one with its counts, and using a saved one changes it', async () => {
    const first = await repos.routines.importDraft(sampleDraft(), 'Rutina vieja')
    await seedRoutine()
    const { user } = renderRoutines()

    const card = await screen.findByRole('region', { name: 'Rutina en uso' })
    expect(within(card).getByRole('heading', { level: 2, name: 'Rutina 5 días' })).toBeInTheDocument()
    expect(within(card).getByText('5 ejercicios')).toBeInTheDocument()
    expect(within(within(card).getByRole('list', { name: 'Días' })).getAllByRole('listitem')).toHaveLength(2)
    expect(within(card).getByRole('link', { name: 'Ver y editar' })).toHaveAttribute('href', '/rutina')
    expect(screen.queryByText(/Importada el/)).not.toBeInTheDocument()
    await openOptions(user)
    expect(within(card).getByText(/Importada el /)).toBeInTheDocument()

    const saved = screen.getByText('Rutina vieja').closest('li')!
    expect(await within(saved).findByText('2 días · Todavía sin usar')).toBeInTheDocument()

    await user.click(within(saved).getByRole('button', { name: 'Usar Rutina vieja' }))
    await waitFor(async () => expect((await repos.routines.getActiveTree())?.routine.id).toBe(first.id))
    expect(await screen.findByRole('button', { name: 'Usar Rutina 5 días' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { level: 2, name: 'Rutina vieja' })).toBeInTheDocument()
  })

  test('if a routine cannot be activated, it warns', async () => {
    await repos.routines.importDraft(sampleDraft(), 'Rutina vieja')
    await seedRoutine()
    vi.spyOn(repos.routines, 'activate').mockRejectedValue(new Error('failure'))
    const { user } = renderRoutines()
    await user.click(await screen.findByRole('button', { name: 'Usar Rutina vieja' }))
    expect(await screen.findByText('No se pudo activar la rutina')).toBeInTheDocument()
  })

  test('if the duration cannot be saved, it warns', async () => {
    await seedRoutine()
    vi.spyOn(repos.routines, 'setDuration').mockRejectedValue(new Error('failure'))
    const { user } = renderRoutines()
    await openOptions(user)
    await user.type(await screen.findByLabelText('Duración en semanas'), '8')
    await user.tab()
    expect(await screen.findByText('No se pudo guardar la duración')).toBeInTheDocument()
  })

  test('saved ones count their finished sessions and say until when they were used', async () => {
    const { routine, tree } = await seedRoutine()
    const s = await repos.sessions.start(routine.id, tree.days[0].id)
    await repos.sessions.logSet({ sessionId: s.id, exerciseName: 'Back Squat', setNumber: 1, reps: 5, doneAt: new Date().toISOString() })
    await repos.sessions.finish(s.id, {})
    await repos.routines.importDraft(sampleDraft(), 'Rutina nueva')
    renderRoutines()
    expect(await screen.findByText(/^2 días · Usada hasta el .* · 1 sesión$/)).toBeInTheDocument()
  })

  test('the duration is edited and saved; empty goes back to "Sin duración"', async () => {
    const { routine } = await seedRoutine()
    const { user } = renderRoutines()
    await openOptions(user)
    const input = screen.getByLabelText('Duración en semanas')
    expect(input).toHaveValue('')
    expect(input).toHaveAttribute('placeholder', 'Sin duración')

    await user.type(input, '8')
    await user.tab()
    await waitFor(async () => expect((await repos.routines.getTree(routine.id))?.routine.durationWeeks).toBe(8))
    expect(await screen.findByText('8 semanas · 5 ejercicios')).toBeInTheDocument()

    await user.clear(screen.getByLabelText('Duración en semanas'))
    await user.tab()
    await waitFor(async () => expect((await repos.routines.getTree(routine.id))?.routine.durationWeeks).toBeUndefined())
  })

  test('what is changed while the previous duration is being saved is not lost', async () => {
    const { routine } = await seedRoutine()
    const original = repos.routines.setDuration.bind(repos.routines)
    let release!: () => void
    // The first save stays hanging until `release`; the following ones queue up behind, in order.
    let queue = new Promise<void>((resolve) => { release = resolve })
    const save = vi.spyOn(repos.routines, 'setDuration').mockImplementation((id, weeks) => (queue = queue.then(() => original(id, weeks))))
    const { user } = renderRoutines()
    await openOptions(user)
    const input = screen.getByLabelText('Duración en semanas')

    await user.type(input, '8')
    await user.tab()
    await user.clear(input)
    await user.tab()
    release()
    await queue

    expect(save.mock.calls.map(([, weeks]) => weeks)).toEqual([8, undefined])
    await waitFor(async () => expect((await repos.routines.getTree(routine.id))?.routine.durationWeeks).toBeUndefined())
    await waitFor(() => expect(input).toHaveValue(''))
  })

  test('if the saved duration changes, the field shows it without remounting', async () => {
    const { routine } = await seedRoutine()
    const { user } = renderRoutines()
    await openOptions(user)
    const input = screen.getByLabelText('Duración en semanas')
    input.focus()

    await repos.routines.setDuration(routine.id, 5)

    await waitFor(() => expect(input).toHaveValue('5'))
    expect(input).toHaveFocus()
  })

  test('an invalid duration is not saved and warns', async () => {
    const { routine } = await seedRoutine()
    const { user } = renderRoutines()
    await openOptions(user)
    await user.type(await screen.findByLabelText('Duración en semanas'), '2,5')
    await user.tab()
    expect(await screen.findByText('Poné un número entero de semanas, 1 o más.')).toBeInTheDocument()
    expect((await repos.routines.getTree(routine.id))?.routine.durationWeeks).toBeUndefined()
  })
})

describe('with an open session', () => {
  test('"Usar" is disabled with "Terminá la sesión abierta para hacer esto"', async () => {
    const { routine, tree } = await seedRoutine()
    await repos.routines.importDraft(sampleDraft(), 'Rutina nueva')
    await repos.sessions.start(routine.id, tree.days[0].id)
    renderRoutines()

    expect(await screen.findByText('Terminá la sesión abierta para hacer esto')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: /^Usar / })).toBeDisabled()
    expect(screen.getByRole('button', { name: /^Usar / })).toHaveAccessibleDescription(/Terminá la sesión abierta/)
  })
})

describe('header and footer', () => {
  test('the user\'s initial opens Account and "Agregar rutina" is always there', async () => {
    await repos.meta.set('lastSyncAt', new Date().toISOString())
    renderRoutines()
    const account = screen.getByRole('link', { name: 'Tu cuenta' })
    expect(account).toHaveAttribute('href', '/cuenta')
    expect(account).toHaveTextContent('A')
    expect(screen.getByRole('link', { name: 'Agregar rutina' })).toHaveAttribute('href', '/rutinas/agregar')
    expect(await screen.findByText('Todavía no tenés rutinas.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Agregar rutina' })).toBeInTheDocument()
  })
})

const NO_ACCESS = 'Poné tu contraseña para seguir sincronizando.'
const NEW_VERSION = 'Hay una versión nueva de la app y hace falta para sincronizar. Tocá Actualizar en Hoy o en Mis rutinas. Si no aparece, cerrá la app y volvé a abrirla.'
const REJECTED = '1 cambio no se pudo subir. Hacé un respaldo y avisá.'

const problem = (value: string) => db.meta.put({ key: 'syncProblem', value })
const rejected = () => {
  const now = new Date().toISOString()
  return db.outbox.put({ key: 'sessions:x', table: 'sessions', id: 'x', op: 'delete', updatedAt: now, queuedAt: now, token: 'x', blocked: 'no' })
}

describe('account notice', () => {
  test.each([
    ['access expired', 'no_access', NO_ACCESS],
    ['there is a new version', 'update_required', NEW_VERSION],
  ])('if %s, it says so with a link to Account', async (_, value, text) => {
    await seedRoutine()
    await problem(value)
    renderRoutines()
    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver Cuenta' })).toHaveAttribute('href', '/cuenta')
  })

  test('if the server rejected changes, it says so', async () => {
    await rejected()
    renderRoutines()
    expect(await screen.findByText(REJECTED)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver Cuenta' })).toBeInTheDocument()
  })

  test('both things together go in one box with a single link', async () => {
    await problem('no_access')
    await rejected()
    renderRoutines()
    expect(await screen.findByText(REJECTED)).toBeInTheDocument()
    expect(screen.getByText(NO_ACCESS)).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Ver Cuenta' })).toHaveLength(1)
  })

  test.each(['offline', 'server_error'])('with %s it warns nothing here', async (value) => {
    await seedRoutine()
    await problem(value)
    await repos.meta.set('lastSyncAt', new Date().toISOString())
    renderRoutines()
    await screen.findByRole('heading', { level: 2, name: 'Rutina 5 días' })
    expect(screen.queryByRole('link', { name: 'Ver Cuenta' })).not.toBeInTheDocument()
  })
})

const NOT_FETCHED = 'Todavía no pudimos traer los datos de tu cuenta.'

describe('without routines, before the first sync', () => {
  test('while it can still arrive, it says it is fetching the data', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(0)
    renderRoutines()
    expect(await screen.findByText('Trayendo tus datos…')).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByText('Todavía no tenés rutinas.')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Agregar rutina' })).toBeInTheDocument()
  })

  test('if it failed, it says so with the way to Account', async () => {
    await problem('offline')
    renderRoutines()
    expect(await screen.findByText(NOT_FETCHED)).toBeInTheDocument()
    expect(screen.getByText('Todavía no tenés rutinas.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver Cuenta' })).toHaveAttribute('href', '/cuenta')
  })

  test('if the account notice is already above, it does not repeat the link', async () => {
    await problem('no_access')
    renderRoutines()
    expect(await screen.findByText(NOT_FETCHED)).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Ver Cuenta' })).toHaveLength(1)
  })
})

describe('days and saved routines', () => {
  const draftWith = (...names: string[]) => ({
    days: names.map((name) => ({ name, items: sampleDraft().days[0].items })),
  })

  test('weekdays go in two letters and other names in full; the full name is always read out', async () => {
    await repos.routines.importDraft(draftWith('Lunes', 'miercoles', 'Torso y brazos'), 'Libre')
    renderRoutines()
    const items = within(await screen.findByRole('list', { name: 'Días' })).getAllByRole('listitem')
    const visible = items.map((li) => li.querySelector('[aria-hidden="true"]')?.textContent)
    const spoken = items.map((li) => li.querySelector('.sr-only')?.textContent)
    expect(visible).toEqual(['Lu', 'Mi', 'Torso y brazos'])
    expect(spoken).toEqual(['Lunes', 'miercoles', 'Torso y brazos'])
  })

  test('each saved one says how many days it has', async () => {
    await repos.routines.importDraft(draftWith('Lunes'), 'Un día')
    await repos.routines.importDraft(draftWith('A', 'B', 'C'), 'Tres días')
    await seedRoutine()
    renderRoutines()
    expect(await screen.findByText('1 día · Todavía sin usar')).toBeInTheDocument()
    expect(screen.getByText('3 días · Todavía sin usar')).toBeInTheDocument()
  })
})

/** Lets the time pass in which a second tap is still the same gesture. */
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, DOUBLE_TAP_MS + 20)))
const shield = () => screen.queryByTestId('touch-shield')
const sheet = () => screen.queryByRole('dialog')
const title = () => screen.getByRole('heading', { level: 1, name: 'Mis rutinas' })
const names = async () => (await repos.routines.list()).map((r) => r.name).sort()

/** One saved routine per name, in the order they are seen, and "Rutina 5 días" in use. */
async function seedSaved(...saved: string[]) {
  for (const [i, name] of saved.entries()) {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(Date.UTC(2026, 9, 20 - i)))
    await repos.routines.importDraft(sampleDraft(), name)
  }
  vi.useRealTimers()
  return seedRoutine()
}

/** The sheet open and already taking taps. */
async function askDelete(user: ReturnType<typeof userEvent.setup>, name: string) {
  await screen.findAllByText(/\d días? · /)
  await user.click(screen.getByRole('button', { name: `Borrar ${name}` }))
  const dialog = screen.getByRole('dialog', { name: `¿Borrar "${name}"?` })
  await settle()
  return dialog
}

describe('deleting a saved one', () => {
  test('asks to confirm and, on accepting, deletes it, announces it and leaves focus on the title without scrolling', async () => {
    await seedSaved('Vieja', 'Otra')
    const { user } = renderRoutines()
    await screen.findAllByText('2 días · Todavía sin usar')
    expect(screen.getByRole('button', { name: 'Borrar Vieja' })).toHaveAccessibleDescription('2 días · Todavía sin usar')

    const dialog = await askDelete(user, 'Vieja')
    expect(within(dialog).getByText('2 días · Todavía sin usar')).toBeInTheDocument()
    expect(within(dialog).getByText('Se borran sus días y ejercicios, también en tus otros dispositivos.')).toBeInTheDocument()
    expect(within(dialog).getByText('Tus entrenamientos y el progreso de cada ejercicio quedan guardados. No se puede deshacer.')).toBeInTheDocument()
    expect(await names()).toContain('Vieja')
    const status = screen.getByRole('status')
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')

    await user.click(within(dialog).getByRole('button', { name: 'Sí, borrar' }))

    await waitFor(() => expect(sheet()).not.toBeInTheDocument())
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Borrar Vieja' })).not.toBeInTheDocument())
    expect(await names()).toEqual(['Otra', 'Rutina 5 días'])
    expect(screen.getByRole('status')).toBe(status)
    expect(status).toHaveTextContent('Borraste Vieja')
    expect(status).toHaveClass('sr-only')
    expect(title()).toHaveFocus()
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true })
    expect(scroll).not.toHaveBeenCalled()
  })

  test('deleting the last saved one removes the section', async () => {
    await seedSaved('Vieja')
    const { user } = renderRoutines()
    await user.click(within(await askDelete(user, 'Vieja')).getByRole('button', { name: 'Sí, borrar' }))
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Guardadas' })).not.toBeInTheDocument())
    expect(await names()).toEqual(['Rutina 5 días'])
  })

  test('cancelling does not delete and returns focus to the trash button', async () => {
    await seedSaved('Vieja')
    const { user } = renderRoutines()
    await user.click(within(await askDelete(user, 'Vieja')).getByRole('button', { name: 'Cancelar' }))
    expect(sheet()).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Borrar Vieja' })).toHaveFocus()
    expect(await names()).toContain('Vieja')
  })

  test('the second tap of a double tap on the trash button neither closes the bottom sheet nor deletes', async () => {
    await seedSaved('Vieja')
    const remove = vi.spyOn(repos.routines, 'removeSaved')
    const { user } = renderRoutines()
    await user.click(await screen.findByRole('button', { name: 'Borrar Vieja' }))
    const dialog = screen.getByRole('dialog')

    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
    await user.click(dialog.parentElement!)
    await user.click(within(dialog).getByRole('button', { name: 'Sí, borrar' }))

    expect(sheet()).toBeInTheDocument()
    expect(remove).not.toHaveBeenCalled()
    await settle()
    await user.click(dialog.parentElement!)
    expect(sheet()).not.toBeInTheDocument()
  })

  test('while deleting it does not take another tap and cannot be closed', async () => {
    await seedSaved('Vieja')
    let release!: () => void
    const remove = vi.spyOn(repos.routines, 'removeSaved')
      .mockImplementation(() => new Promise((done) => { release = () => done('removed') }))
    const { user } = renderRoutines()
    const dialog = await askDelete(user, 'Vieja')
    const yes = within(dialog).getByRole('button', { name: 'Sí, borrar' })

    fireEvent.click(yes)
    fireEvent.click(yes)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
    fireEvent.click(dialog.parentElement!)
    fireEvent.keyDown(dialog, { key: 'Escape' })

    expect(remove).toHaveBeenCalledTimes(1)
    expect(sheet()).toBeInTheDocument()
    await act(async () => release())
    expect(sheet()).not.toBeInTheDocument()
  })

  test.each(['Sí, borrar', 'Cancelar'])('after "%s" a layer covers the whole window because of the double tap', async (button) => {
    await seedSaved('Vieja', 'Otra')
    const { user } = renderRoutines()
    const dialog = await askDelete(user, 'Vieja')
    expect(shield()).not.toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: button }))

    await waitFor(() => expect(sheet()).not.toBeInTheDocument())
    expect(shield()).toHaveClass('fixed', 'inset-0', 'z-40')
    await settle()
    expect(shield()).not.toBeInTheDocument()
  })

  test('with an open session the trash button is disabled and it explains why', async () => {
    const { routine, tree } = await seedSaved('Vieja')
    await repos.sessions.start(routine.id, tree.days[0].id)
    renderRoutines()
    await screen.findByText('Terminá la sesión abierta para hacer esto')
    await screen.findByText('2 días · Todavía sin usar')
    const trash = screen.getByRole('button', { name: 'Borrar Vieja' })
    expect(trash).toBeDisabled()
    expect(trash).toHaveAccessibleDescription(/2 días · Todavía sin usar Terminá la sesión abierta/)
  })

  test('two with the same name are told apart by their line, and the chosen one is deleted', async () => {
    await seedSaved('Fuerza')
    await repos.routines.importDraft({ days: [{ name: 'Viernes', items: [] }] }, 'Fuerza')
    await repos.routines.activate((await repos.routines.list()).find((r) => r.name === 'Rutina 5 días')!.id)
    const { user } = renderRoutines()
    await screen.findByText('1 día · Todavía sin usar')
    const one = screen.getAllByRole('button', { name: 'Borrar Fuerza' })
      .find((b) => b.closest('li')!.textContent!.includes('1 día'))!

    await user.click(one)
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('1 día · Todavía sin usar')).toBeInTheDocument()
    await settle()
    await user.click(within(dialog).getByRole('button', { name: 'Sí, borrar' }))

    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Borrar Fuerza' })).toHaveLength(1))
    expect(screen.getByText('2 días · Todavía sin usar')).toBeInTheDocument()
  })

  test.each([
    ['there was another one', ['Vieja'], 'Para borrarla, primero usá otra rutina.'],
    ['it is the only one', [], 'Para borrarla, primero agregá otra.'],
  ])('the routine in use has no trash button and its panel says what to do if %s', async (_, saved, text) => {
    await seedSaved(...saved)
    const { user } = renderRoutines()
    await openOptions(user)
    const card = screen.getByRole('region', { name: 'Rutina en uso' })
    expect(await within(card).findByText(text)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Borrar Rutina 5 días' })).not.toBeInTheDocument()
  })

  test('if the deletion cannot be saved, it closes, warns at the top and scrolls up', async () => {
    await seedSaved('Vieja')
    vi.spyOn(repos.routines, 'removeSaved').mockRejectedValue(new Error('failure'))
    const { user } = renderRoutines()
    await user.click(within(await askDelete(user, 'Vieja')).getByRole('button', { name: 'Sí, borrar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo borrar la rutina. Probá de nuevo.')
    expect(sheet()).not.toBeInTheDocument()
    expect(title()).toHaveFocus()
    expect(scroll).toHaveBeenCalledWith(0, 0)

    // opening the sheet again removes the previous message
    await settle()
    await user.click(screen.getByRole('button', { name: 'Borrar Vieja' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('if it became the one in use while confirming, it does not delete it and says so', async () => {
    await seedSaved('Vieja')
    const { user } = renderRoutines()
    const dialog = await askDelete(user, 'Vieja')
    const old = (await repos.routines.list()).find((r) => r.name === 'Vieja')!
    await act(() => repos.routines.activate(old.id))
    // the sheet belongs to the screen: it stays even if the row is gone
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Borrar Vieja' })).not.toBeInTheDocument())
    expect(sheet()).toBeInTheDocument()
    expect(within(dialog).getByText('2 días · Todavía sin usar')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Sí, borrar' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Esa rutina ahora está en uso. Usá otra antes de borrarla.')
    expect(sheet()).not.toBeInTheDocument()
    expect(title()).toHaveFocus()
    expect(await names()).toContain('Vieja')
  })

  test('if an open session appeared, it does not delete and only the session notice remains', async () => {
    const { routine, tree } = await seedSaved('Vieja')
    const { user } = renderRoutines()
    const dialog = await askDelete(user, 'Vieja')
    await act(() => repos.sessions.start(routine.id, tree.days[0].id).then(() => undefined))

    await user.click(within(dialog).getByRole('button', { name: 'Sí, borrar' }))

    await waitFor(() => expect(sheet()).not.toBeInTheDocument())
    expect(await screen.findByText('Terminá la sesión abierta para hacer esto')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(title()).toHaveFocus()
    expect(scroll).toHaveBeenCalledWith(0, 0)
    expect(await names()).toContain('Vieja')
  })

  test('if another device already deleted it, it is as if it had been deleted here', async () => {
    await seedSaved('Vieja')
    const { user } = renderRoutines()
    const dialog = await askDelete(user, 'Vieja')
    const old = (await repos.routines.list()).find((r) => r.name === 'Vieja')!
    await act(() => repos.routines.remove(old.id))

    await user.click(within(dialog).getByRole('button', { name: 'Sí, borrar' }))

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Borraste Vieja'))
    expect(sheet()).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(title()).toHaveFocus()
    expect(scroll).not.toHaveBeenCalled()
  })

  test('cancelling when the row is already gone leaves focus on the title', async () => {
    await seedSaved('Vieja')
    const { user } = renderRoutines()
    const dialog = await askDelete(user, 'Vieja')
    const old = (await repos.routines.list()).find((r) => r.name === 'Vieja')!
    await act(() => repos.routines.remove(old.id))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Borrar Vieja' })).not.toBeInTheDocument())
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
    expect(title()).toHaveFocus()
  })

  test('the history and progress of an exercise done with that routine stay the same', async () => {
    await seedSaved()
    const old = await repos.routines.importDraft(sampleDraft(), 'Vieja')
    const tree = (await repos.routines.getTree(old.id))!
    const session = await repos.sessions.start(old.id, tree.days[0].id)
    await repos.sessions.logSet({
      sessionId: session.id, itemId: tree.days[0].items[0].id, exerciseName: 'Back Squat', setNumber: 1, weightKg: 75, reps: 5,
      doneAt: new Date().toISOString(),
    })
    await repos.sessions.finish(session.id, {})
    await repos.routines.activate((await repos.routines.list()).find((r) => r.name === 'Rutina 5 días')!.id)

    const shown = async () => {
      const read = async (path: string, routes: Record<string, JSX.Element>, ready: () => Promise<unknown>) => {
        const view = renderScreen(path, routes)
        await ready()
        await act(() => new Promise<void>((done) => setTimeout(done, 100)))
        const text = view.container.textContent
        cleanup()
        return text
      }
      return [
        await read('/progreso', { '/progreso': <Progress /> }, () => screen.findByText(/75 kg ×/)),
        await read(`/historial/${encodeURIComponent(exerciseKey('Back Squat'))}`, { '/historial/:exerciseKey': <History /> },
          () => screen.findAllByText(/75 kg/)),
      ]
    }
    const before = await shown()

    const { user } = renderRoutines()
    await user.click(within(await askDelete(user, 'Vieja')).getByRole('button', { name: 'Sí, borrar' }))
    await waitFor(() => expect(sheet()).not.toBeInTheDocument())
    cleanup()

    expect(await shown()).toEqual(before)
  })
})

describe('after tapping "Usar"', () => {
  test('scrolls to the top, says which one was set, leaves focus on the title and blocks the second tap', async () => {
    await seedSaved('Vieja')
    const { user } = renderRoutines()
    const use = await screen.findByRole('button', { name: 'Usar Vieja' })
    const status = screen.getByRole('status')
    expect(status).toBeEmptyDOMElement()

    await user.click(use)

    await waitFor(() => expect(status).toHaveTextContent('Ahora usás Vieja.'))
    expect(status).not.toHaveClass('sr-only')
    expect(status).toHaveClass('text-done')
    expect(scroll).toHaveBeenCalledWith(0, 0)
    expect(title()).toHaveFocus()
    expect(shield()).toHaveClass('fixed', 'inset-0', 'z-40')
    await settle()
    expect(shield()).not.toBeInTheDocument()

    // the notice goes away if the active one changes from elsewhere
    const other = (await repos.routines.list()).find((r) => r.name === 'Rutina 5 días')!
    await act(() => repos.routines.activate(other.id))
    await waitFor(() => expect(status).toBeEmptyDOMElement())
  })

  test('the activation error goes below the title, scrolls up and also blocks the second tap', async () => {
    await seedSaved('Vieja')
    vi.spyOn(repos.routines, 'activate').mockRejectedValue(new Error('failure'))
    const { user } = renderRoutines()
    await user.click(await screen.findByRole('button', { name: 'Usar Vieja' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('No se pudo activar la rutina')
    expect(alert.compareDocumentPosition(screen.getByRole('region', { name: 'Rutina en uso' }))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(scroll).toHaveBeenCalledWith(0, 0)
    expect(shield()).toBeInTheDocument()

    // opening the sheet removes the error
    await settle()
    await user.click(screen.getByRole('button', { name: 'Borrar Vieja' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
