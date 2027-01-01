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

describe('new reminder', () => {
  test('starts with every day and no name; the examples fill it in; saves and goes back', async () => {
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

  test('without any day it cannot be saved, and "Todos los días" checks them again', async () => {
    const { user } = render()
    await user.type(name(), 'Creatina')
    for (const label of ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']) await user.click(day(label))
    expect(save()).toBeDisabled()
    expect(screen.getByText('Elegí al menos un día.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Todos los días' }))
    expect(save()).toBeEnabled()
  })

  test.each(['   ', ''])('with the name "%s" it cannot be saved', async value => {
    render()
    fireEvent.change(name(), { target: { value } })
    expect(save()).toBeDisabled()
  })

  test('without a time it cannot be saved', async () => {
    const { user } = render()
    await user.type(name(), 'Creatina')
    fireEvent.change(screen.getByLabelText('A qué hora'), { target: { value: '' } })
    expect(save()).toBeDisabled()
  })

  test('with 50 active it explains the limit', async () => {
    for (let i = 0; i < 50; i++) await repos.reminders.create({ name: `Aviso ${i}`, timeOfDay: '09:00', days: [1] })
    const { user, currentPath } = render()
    await user.type(name(), 'Uno más')
    await user.click(save())
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya tenés 50 avisos activos. Pausá o borrá alguno.')
    expect(currentPath()).toBe('/avisos/nuevo')
  }, 15_000)
})

describe('changing a reminder', () => {
  const create = () => repos.reminders.create({ name: 'Magnesio', timeOfDay: '22:00', days: [1, 3, 5] })

  test('starts with what it has, and saving changes it without reactivating it', async () => {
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

  test('"Borrar" asks to confirm, says what was taken stays, and deletes', async () => {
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

  test('a reminder that does not exist goes back to Reminders', async () => {
    const { currentPath } = render('/avisos/no-existe')
    await waitFor(() => expect(currentPath()).toBe('/avisos'))
  })
})
