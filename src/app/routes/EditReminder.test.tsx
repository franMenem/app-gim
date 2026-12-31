import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, test } from 'vitest'
import { EditReminder } from './EditReminder'
import { db } from '../../data/db'
import { renderScreen, repos, resetDb } from '../../test/renderScreen'

const render = (path = '/avisos/nuevo') =>
  renderScreen(path, { '/avisos/nuevo': <EditReminder />, '/avisos/:id': <EditReminder /> })
const save = () => screen.getByRole('button', { name: 'Guardar' })
const name = () => screen.getByLabelText('Qué te recuerdo')
const day = (label: string) => screen.getByRole('button', { name: label })

beforeEach(resetDb)

describe('aviso nuevo', () => {
  test('arranca con todos los días y sin nombre; los ejemplos lo completan; guarda y vuelve', async () => {
    const { user, currentPath } = render()
    expect(screen.getByRole('heading', { name: 'Nuevo aviso' })).toBeInTheDocument()
    for (const label of ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']) {
      expect(day(label)).toHaveAttribute('aria-pressed', 'true')
    }
    expect(screen.queryByRole('button', { name: 'Borrar aviso' })).not.toBeInTheDocument()
    expect(save()).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Omega 3' }))
    expect(name()).toHaveValue('Omega 3')
    fireEvent.change(screen.getByLabelText('A qué hora'), { target: { value: '13:30' } })
    await user.click(day('domingo'))
    await user.click(save())
    await waitFor(() => expect(currentPath()).toBe('/avisos'))
    expect(await db.reminders.toArray()).toMatchObject([{ name: 'Omega 3', timeOfDay: '13:30', days: [1, 2, 3, 4, 5, 6], isActive: true }])
  })

  test('sin ningún día no se puede guardar, y Todos los días los vuelve a marcar', async () => {
    const { user } = render()
    await user.type(name(), 'Creatina')
    for (const label of ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']) await user.click(day(label))
    expect(save()).toBeDisabled()
    expect(screen.getByText('Elegí al menos un día.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Todos los días' }))
    expect(save()).toBeEnabled()
  })

  test.each(['   ', ''])('con el nombre "%s" no se puede guardar', async value => {
    render()
    fireEvent.change(name(), { target: { value } })
    expect(save()).toBeDisabled()
  })

  test('sin hora no se puede guardar', async () => {
    const { user } = render()
    await user.type(name(), 'Creatina')
    fireEvent.change(screen.getByLabelText('A qué hora'), { target: { value: '' } })
    expect(save()).toBeDisabled()
  })

  test('con 50 activos explica el tope', async () => {
    for (let i = 0; i < 50; i++) await repos.reminders.create({ name: `Aviso ${i}`, timeOfDay: '09:00', days: [1] })
    const { user, currentPath } = render()
    await user.type(name(), 'Uno más')
    await user.click(save())
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya tenés 50 avisos activos. Pausá o borrá alguno.')
    expect(currentPath()).toBe('/avisos/nuevo')
  }, 15_000)
})

describe('cambiar un aviso', () => {
  const create = () => repos.reminders.create({ name: 'Magnesio', timeOfDay: '22:00', days: [1, 3, 5] })

  test('arranca con lo que tiene y guardar lo cambia sin reactivarlo', async () => {
    const reminder = await create()
    await repos.reminders.setActive(reminder.id, false)
    const { user, currentPath } = render(`/avisos/${reminder.id}`)
    expect(await screen.findByDisplayValue('Magnesio')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Cambiar aviso' })).toBeInTheDocument()
    expect(screen.getByLabelText('A qué hora')).toHaveValue('22:00')
    expect(day('martes')).toHaveAttribute('aria-pressed', 'false')
    await user.click(day('martes'))
    await user.click(save())
    await waitFor(() => expect(currentPath()).toBe('/avisos'))
    expect(await db.reminders.get(reminder.id)).toMatchObject({ days: [1, 2, 3, 5], isActive: false })
  })

  test('Borrar pide confirmación, aclara que lo tomado queda, y borra', async () => {
    const reminder = await create()
    await repos.reminders.markTaken(reminder.id, '2026-12-28')
    const { user, currentPath } = render(`/avisos/${reminder.id}`)
    await user.click(await screen.findByRole('button', { name: 'Borrar aviso' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Borrar aviso' }))
    expect(dialog.getByText(/Lo que ya marcaste como tomado queda en el historial/)).toBeInTheDocument()
    await user.click(dialog.getByRole('button', { name: 'Cancelar' }))
    expect(await db.reminders.count()).toBe(1)

    await user.click(screen.getByRole('button', { name: 'Borrar aviso' }))
    await user.click(screen.getByRole('button', { name: 'Sí, borrar' }))
    await waitFor(() => expect(currentPath()).toBe('/avisos'))
    expect(await db.reminders.count()).toBe(0)
    expect(await db.reminderLogs.count()).toBe(1)
  })

  test('un aviso que no existe vuelve a Avisos', async () => {
    const { currentPath } = render('/avisos/no-existe')
    await waitFor(() => expect(currentPath()).toBe('/avisos'))
  })
})
