import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Routines } from './Routines'
import { repos, renderScreen, resetDb, seedRoutine } from '../../test/renderScreen'
import { sampleDraft } from '../../data/testFixtures'
import { parseRoutineCsv } from '../../domain/csv/parse'
import { db } from '../../data/db'
import { CloudProvider } from '../../data/CloudProvider'
import { shareOrDownload } from '../../lib/share'

vi.mock('../../lib/share', () => ({ shareOrDownload: vi.fn() }))
const share = vi.mocked(shareOrDownload)

const ACCOUNT = { id: 'a1', username: 'ana', isOwner: false }

function renderRoutines() {
  return renderScreen('/rutinas', { '/rutinas': <CloudProvider account={ACCOUNT}><Routines /></CloudProvider> })
}

async function openOptions(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Más opciones' }))
}

beforeEach(async () => {
  await resetDb()
  share.mockReset()
})
afterEach(() => vi.restoreAllMocks())

describe('rutina activa y anteriores', () => {
  test('Exportar CSV comparte dentro del toque, sin esperar nada', async () => {
    await seedRoutine()
    share.mockResolvedValue('shared')
    const { user } = renderRoutines()
    await openOptions(user)
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }))
    expect(share).toHaveBeenCalledTimes(1)
  })

  test('Exportar CSV comparte un archivo que vuelve a importarse igual', async () => {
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

  test('muestra la activa con sus conteos y usar una guardada la cambia', async () => {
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

  test('si no se puede activar una rutina, lo avisa', async () => {
    await repos.routines.importDraft(sampleDraft(), 'Rutina vieja')
    await seedRoutine()
    vi.spyOn(repos.routines, 'activate').mockRejectedValue(new Error('falla'))
    const { user } = renderRoutines()
    await user.click(await screen.findByRole('button', { name: 'Usar Rutina vieja' }))
    expect(await screen.findByText('No se pudo activar la rutina')).toBeInTheDocument()
  })

  test('si no se puede guardar la duración, lo avisa', async () => {
    await seedRoutine()
    vi.spyOn(repos.routines, 'setDuration').mockRejectedValue(new Error('falla'))
    const { user } = renderRoutines()
    await openOptions(user)
    await user.type(await screen.findByLabelText('Duración en semanas'), '8')
    await user.tab()
    expect(await screen.findByText('No se pudo guardar la duración')).toBeInTheDocument()
  })

  test('las guardadas cuentan sus sesiones terminadas y dicen hasta cuándo se usaron', async () => {
    const { routine, tree } = await seedRoutine()
    const s = await repos.sessions.start(routine.id, tree.days[0].id)
    await repos.sessions.logSet({ sessionId: s.id, exerciseName: 'Back Squat', setNumber: 1, reps: 5, doneAt: new Date().toISOString() })
    await repos.sessions.finish(s.id, {})
    await repos.routines.importDraft(sampleDraft(), 'Rutina nueva')
    renderRoutines()
    expect(await screen.findByText(/^2 días · Usada hasta el .* · 1 sesión$/)).toBeInTheDocument()
  })

  test('la duración se edita y se guarda; vacía vuelve a "Sin duración"', async () => {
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

  test('lo que se cambia mientras la duración anterior se está guardando no se pierde', async () => {
    const { routine } = await seedRoutine()
    const original = repos.routines.setDuration.bind(repos.routines)
    let release!: () => void
    // El primer guardado queda en el aire hasta `release`; los siguientes hacen cola detrás, en orden.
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

  test('si la duración guardada cambia, el campo la muestra sin volver a montarse', async () => {
    const { routine } = await seedRoutine()
    const { user } = renderRoutines()
    await openOptions(user)
    const input = screen.getByLabelText('Duración en semanas')
    input.focus()

    await repos.routines.setDuration(routine.id, 5)

    await waitFor(() => expect(input).toHaveValue('5'))
    expect(input).toHaveFocus()
  })

  test('una duración inválida no se guarda y avisa', async () => {
    const { routine } = await seedRoutine()
    const { user } = renderRoutines()
    await openOptions(user)
    await user.type(await screen.findByLabelText('Duración en semanas'), '2,5')
    await user.tab()
    expect(await screen.findByText('Poné un número entero de semanas, 1 o más.')).toBeInTheDocument()
    expect((await repos.routines.getTree(routine.id))?.routine.durationWeeks).toBeUndefined()
  })
})

describe('con una sesión abierta', () => {
  test('Usar está deshabilitado con "Terminá la sesión abierta para hacer esto"', async () => {
    const { routine, tree } = await seedRoutine()
    await repos.routines.importDraft(sampleDraft(), 'Rutina nueva')
    await repos.sessions.start(routine.id, tree.days[0].id)
    renderRoutines()

    expect(await screen.findByText('Terminá la sesión abierta para hacer esto')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: /^Usar / })).toBeDisabled()
    expect(screen.getByRole('button', { name: /^Usar / })).toHaveAccessibleDescription(/Terminá la sesión abierta/)
  })
})

describe('encabezado y pie', () => {
  test('la inicial del usuario abre Cuenta y Agregar rutina está siempre', async () => {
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

describe('aviso de la cuenta', () => {
  test.each([
    ['el acceso venció', 'no_access', NO_ACCESS],
    ['hay una versión nueva', 'update_required', NEW_VERSION],
  ])('si %s, lo dice con un enlace a Cuenta', async (_, value, text) => {
    await seedRoutine()
    await problem(value)
    renderRoutines()
    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver Cuenta' })).toHaveAttribute('href', '/cuenta')
  })

  test('si el servidor rechazó cambios, lo dice', async () => {
    await rejected()
    renderRoutines()
    expect(await screen.findByText(REJECTED)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver Cuenta' })).toBeInTheDocument()
  })

  test('las dos cosas juntas van en una caja con un solo enlace', async () => {
    await problem('no_access')
    await rejected()
    renderRoutines()
    expect(await screen.findByText(REJECTED)).toBeInTheDocument()
    expect(screen.getByText(NO_ACCESS)).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Ver Cuenta' })).toHaveLength(1)
  })

  test.each(['offline', 'server_error'])('con %s no avisa nada acá', async (value) => {
    await seedRoutine()
    await problem(value)
    await repos.meta.set('lastSyncAt', new Date().toISOString())
    renderRoutines()
    await screen.findByRole('heading', { level: 2, name: 'Rutina 5 días' })
    expect(screen.queryByRole('link', { name: 'Ver Cuenta' })).not.toBeInTheDocument()
  })
})

const NOT_FETCHED = 'Todavía no pudimos traer los datos de tu cuenta.'

describe('sin rutinas, antes de la primera sincronización', () => {
  test('mientras puede llegar, dice que está trayendo los datos', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(0)
    renderRoutines()
    expect(await screen.findByText('Trayendo tus datos…')).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByText('Todavía no tenés rutinas.')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Agregar rutina' })).toBeInTheDocument()
  })

  test('si falló, lo dice con el camino a Cuenta', async () => {
    await problem('offline')
    renderRoutines()
    expect(await screen.findByText(NOT_FETCHED)).toBeInTheDocument()
    expect(screen.getByText('Todavía no tenés rutinas.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver Cuenta' })).toHaveAttribute('href', '/cuenta')
  })

  test('si arriba ya está el aviso de cuenta, no repite el enlace', async () => {
    await problem('no_access')
    renderRoutines()
    expect(await screen.findByText(NOT_FETCHED)).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Ver Cuenta' })).toHaveLength(1)
  })
})

describe('días y guardadas', () => {
  const draftWith = (...names: string[]) => ({
    days: names.map((name) => ({ name, items: sampleDraft().days[0].items })),
  })

  test('los días de la semana van en dos letras y los demás nombres enteros; el nombre completo siempre se lee', async () => {
    await repos.routines.importDraft(draftWith('Lunes', 'miercoles', 'Torso y brazos'), 'Libre')
    renderRoutines()
    const items = within(await screen.findByRole('list', { name: 'Días' })).getAllByRole('listitem')
    const visible = items.map((li) => li.querySelector('[aria-hidden="true"]')?.textContent)
    const spoken = items.map((li) => li.querySelector('.sr-only')?.textContent)
    expect(visible).toEqual(['Lu', 'Mi', 'Torso y brazos'])
    expect(spoken).toEqual(['Lunes', 'miercoles', 'Torso y brazos'])
  })

  test('cada guardada dice cuántos días tiene', async () => {
    await repos.routines.importDraft(draftWith('Lunes'), 'Un día')
    await repos.routines.importDraft(draftWith('A', 'B', 'C'), 'Tres días')
    await seedRoutine()
    renderRoutines()
    expect(await screen.findByText('1 día · Todavía sin usar')).toBeInTheDocument()
    expect(screen.getByText('3 días · Todavía sin usar')).toBeInTheDocument()
  })
})
