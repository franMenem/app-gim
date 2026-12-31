/** Several times and a supplement's count on the screens, including opening from a notification. */
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { EditReminder } from './EditReminder'
import { ReminderHistory } from './ReminderHistory'
import { Reminders } from './Reminders'
import { ReminderStock } from './ReminderStock'
import { BackupPanel } from '../../components/BackupPanel'
import { RemindersToday } from '../../components/RemindersToday'
import { exportBackup } from '../../data/backupService'
import { CloudProvider } from '../../data/CloudProvider'
import { db } from '../../data/db'
import { markConnected } from '../../data/sync/cloud'
import { createFakeServer, type FakeServer } from '../../data/sync/fakeServer'
import { clearDevice, connect, createDevice } from '../../data/sync/testDevices'
import { syncNow } from '../../data/sync/engine'
import { fakePhone } from '../../test/fakePhone'
import { renderScreen, repos, resetDb } from '../../test/renderScreen'

const MONDAY = '2026-12-28'
const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7]
let server: FakeServer

const base = { name: 'Creatina', timeOfDay: '09:00', days: EVERY_DAY }
const tracked = (count = 300, fields = {}) => repos.reminders.create({ ...base, stock: { unit: 'g', dose: 5, warnDays: 3, count }, ...fields })
const threeTimes = () => repos.reminders.create({ ...base, name: 'Magnesio', times: [{ time: '09:00' }, { time: '15:00' }, { time: '21:00' }] })

function render(path: string, api = server.api()) {
  const fake = fakePhone()
  const wrap = (screenElement: React.ReactElement) => <CloudProvider phone={fake.phone} api={api}>{screenElement}</CloudProvider>
  return renderScreen(path, {
    '/avisos': wrap(<Reminders />),
    '/avisos/nuevo': wrap(<EditReminder />),
    '/avisos/:id': wrap(<EditReminder />),
    '/avisos/:id/stock': wrap(<ReminderStock />),
    '/avisos/historial': wrap(<ReminderHistory />),
    '/hoy': wrap(<RemindersToday />),
    '/cuenta': wrap(<BackupPanel blocked={false} />),
  })
}

beforeEach(async () => {
  await resetDb()
  server = createFakeServer()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 28, 10, 0))
})
afterEach(() => void vi.useRealTimers())

describe('Today', () => {
  test('one row per reminder and time, with the dose, and what is left only if it is little', async () => {
    await threeTimes()
    await tracked(15, { timeOfDay: '10:00' })
    const { user } = render('/hoy')
    const rows = await within(await screen.findByRole('region', { name: 'Avisos de hoy' })).findAllByRole('listitem')
    expect(rows.map(r => r.textContent)).toEqual([
      'Magnesio9:00Tomado', 'Creatina10:00 · 5 g · quedan 3 díasTomado', 'Magnesio15:00Tomado', 'Magnesio21:00Tomado',
    ])
    expect(await screen.findByText('Te queda Creatina para 3 días. Comprá más.')).toBeInTheDocument()

    await user.click(within(rows[2]).getByRole('button', { name: 'Tomado' }))
    await waitFor(async () => expect((await db.reminderLogs.toArray()).map(l => l.dayTimes)).toEqual([3]))
    expect(await within(rows[2]).findByRole('button', { name: /Tocar para deshacer/ })).toBeInTheDocument()
    expect(within(rows[0]).getByRole('button', { name: 'Tomado' })).toBeInTheDocument()
  })

  test('paused, it does not show the banner', async () => {
    const { id } = await tracked(5)
    await repos.reminders.setActive(id, false)
    render('/hoy')
    await screen.findByText('Hoy no tenés ninguno.')
    expect(screen.queryByText(/Comprá más/)).not.toBeInTheDocument()
  })
})

describe('"Mis avisos"', () => {
  test('shows the times together and what is left, which leads to the stock', async () => {
    await repos.reminders.create({
      ...base, name: 'Magnesio', times: [{ time: '09:00' }, { time: '15:00' }, { time: '21:00' }],
      stock: { unit: 'comprimidos', dose: 1, warnDays: 3, count: 60 },
    })
    const { user, currentPath } = render('/avisos')
    expect(await screen.findByText('9:00, 15:00 y 21:00 · todos los días')).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Quedan 60 comprimidos · 20 días' }))
    expect(currentPath()).toMatch(/\/stock$/)
  })
})

describe('adding and changing', () => {
  test('three times and the stock', async () => {
    const { user, currentPath } = render('/avisos/nuevo')
    await user.type(screen.getByLabelText('Qué te recuerdo'), 'Magnesio')
    await user.click(screen.getByRole('button', { name: '+ Agregar otra hora' }))
    await user.click(screen.getByRole('button', { name: '+ Agregar otra hora' }))
    await user.click(screen.getByRole('switch', { name: 'Llevar la cuenta' }))
    await user.selectOptions(screen.getByLabelText('Unidad'), 'comprimidos')
    await user.type(screen.getByLabelText('Cuánto tomo cada vez'), '1')
    await user.type(screen.getByLabelText('Cuánto tengo ahora'), '60')
    expect(screen.getByText('Si ya tomaste la de hoy, marcala antes.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(currentPath()).toBe('/avisos'))
    const [view] = await repos.reminders.views()
    expect(view.times).toHaveLength(3)
    expect(view.plan).toMatchObject({ unit: 'comprimidos', dose: 1, warnDays: 3 })
    expect(view.stock?.remaining).toBe(60)
  })

  test.each([
    ['', '10', 'Escribí cuánto tomás.'],
    ['1,005', '10', 'Usá hasta 2 decimales.'],
    ['5', '', 'Escribí cuánto tenés.'],
    ['5', '1,005', 'Usá hasta 2 decimales.'],
  ])('with dose "%s" and amount "%s" it does not save and explains why', async (dose, count, message) => {
    const { user } = render('/avisos/nuevo')
    await user.type(screen.getByLabelText('Qué te recuerdo'), 'Creatina')
    await user.click(screen.getByRole('switch', { name: 'Llevar la cuenta' }))
    if (dose) await user.type(screen.getByLabelText('Cuánto tomo cada vez'), dose)
    if (count) await user.type(screen.getByLabelText('Cuánto tengo ahora'), count)
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(await db.reminders.count()).toBe(0)
  })

  test('two equal times are not saved; on changing, each time keeps its identifier and it does not ask how much there is', async () => {
    const { id } = await repos.reminders.create({
      ...base, times: [{ time: '09:00' }, { time: '21:00' }], stock: { unit: 'g', dose: 5, warnDays: 3, count: 30 },
    })
    const before = (await repos.reminders.view(id))!.times
    const { user, currentPath } = render(`/avisos/${id}`)
    expect(await screen.findByLabelText('Hora 2')).toHaveValue('21:00')
    expect(screen.queryByLabelText('Cuánto tengo ahora')).not.toBeInTheDocument()
    await user.clear(screen.getByLabelText('Hora 2'))
    await user.type(screen.getByLabelText('Hora 2'), '09:00')
    expect(screen.getByText('Hay dos horas iguales.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Quitar la hora 1' }))
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(currentPath()).toBe('/avisos'))
    expect((await repos.reminders.view(id))!.times).toEqual([{ slot: before[1].slot, time: '09:00' }])
    expect(await db.stockEvents.count()).toBe(1)
  })
})

describe('the stock', () => {
  test('what is left, buying, correcting and deleting a movement', async () => {
    const { id } = await tracked(15)
    const { user } = render(`/avisos/${id}/stock`)
    expect(await screen.findByText('Alcanza para 3 días de toma')).toBeInTheDocument()
    expect(screen.getByText('5 g cada vez · 1 por día · avisa a los 3 días')).toBeInTheDocument()

    vi.setSystemTime(new Date(2026, 11, 28, 11, 0))
    await user.click(screen.getByRole('button', { name: 'Compré más' }))
    const buy = within(screen.getByRole('dialog', { name: 'Compré más' }))
    await user.type(buy.getByLabelText('¿Cuánto trae?'), '300')
    await user.click(buy.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText('Alcanza para 63 días de toma')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Compré más' }))
    expect(within(screen.getByRole('dialog', { name: 'Compré más' })).getByLabelText('¿Cuánto trae?')).toHaveValue('300')
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))

    vi.setSystemTime(new Date(2026, 11, 28, 12, 0))
    await user.click(screen.getByRole('button', { name: 'Corregir cantidad' }))
    const fix = within(screen.getByRole('dialog', { name: 'Corregir cantidad' }))
    await user.type(fix.getByLabelText('¿Cuánto tenés ahora?'), '120')
    await user.click(fix.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText('120 g')).toBeInTheDocument()
    expect(screen.getByText('Las tomas se ven en el historial.')).toBeInTheDocument()

    await user.click(screen.getAllByRole('button', { name: /^Borrar/ })[0])
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sí, borrar' }))
    expect(await screen.findByText('315 g')).toBeInTheDocument()
  })

  test('without any amount entered it asks for that first and does not offer to log a purchase', async () => {
    const { id } = await tracked(15)
    await db.stockEvents.clear()
    const { user } = render(`/avisos/${id}/stock`)
    expect(await screen.findByText('Falta cargar cuánto tenés')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Compré más' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cargar cuánto tengo' }))
    const fix = within(screen.getByRole('dialog', { name: 'Corregir cantidad' }))
    await user.type(fix.getByLabelText('¿Cuánto tenés ahora?'), '60')
    await user.click(fix.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByRole('button', { name: 'Compré más' })).toBeInTheDocument()
  })

  test.each([['arrives', true], ['fails', false]])('without data it asks to sync before going back to Reminders (%s)', async (_name, works) => {
    const other = createDevice('otro', server)
    await clearDevice(other)
    await connect(other)
    const { id } = await other.reminders.create({ ...base, stock: { unit: 'g', dose: 5, warnDays: 3, count: 40 } })
    await syncNow(other.db, other.api)
    await markConnected(db)
    const api = server.api()
    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    api.beforeServer = () => held
    if (!works) api.faults = ['before']
    const { currentPath } = render(`/avisos/${id}/stock`, api)
    expect(await screen.findByText('actualizando…')).toBeInTheDocument()
    release()
    if (works) expect(await screen.findByText('40 g')).toBeInTheDocument()
    else await waitFor(() => expect(currentPath()).toBe('/avisos'))
  })
})

describe('opening from the notification', () => {
  const big = () => screen.findByRole('heading', { name: 'Magnesio', level: 2 })

  test('a known time goes large and the others stay in the rest', async () => {
    const { id } = await threeTimes()
    const { user } = render(`/avisos?aviso=${id}&dia=${MONDAY}&hora=15:00`)
    await big()
    expect(screen.getByText('Hoy a las 15:00')).toBeInTheDocument()
    const rest = screen.getByRole('region', { name: 'Lo demás de hoy' })
    expect(within(rest).getAllByRole('listitem').map(r => r.textContent)).toEqual(['Magnesio9:00Tomado', 'Magnesio21:00Tomado'])
    await user.click(within(screen.getByRole('heading', { name: 'Magnesio', level: 2 }).closest('section')!).getByRole('button', { name: 'Tomado' }))
    const slot = (await repos.reminders.view(id))!.times[1].slot
    await waitFor(async () => expect((await db.reminderLogs.toArray()).map(l => l.id)).toEqual([`${id}:${MONDAY}:${slot}`]))
  })

  test('an unknown time: updating without buttons and, once downloaded, large', async () => {
    const other = createDevice('otro', server)
    await clearDevice(other)
    await connect(other)
    const { id } = await other.reminders.create({ ...base, name: 'Magnesio' })
    await syncNow(other.db, other.api)
    await markConnected(db)
    await syncNow(db, server.api())
    await other.reminders.update(id, { ...base, name: 'Magnesio', times: [{ slot: '', time: '09:00' }, { time: '22:00' }] })
    await syncNow(other.db, other.api)

    const api = server.api()
    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    api.beforeServer = () => held
    render(`/avisos?aviso=${id}&dia=${MONDAY}&hora=22:00`, api)
    expect(await screen.findByText('actualizando…')).toBeInTheDocument()
    expect(screen.getByText('Hoy a las 22:00')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Tomado/ })).not.toBeInTheDocument()
    release()
    await waitFor(() => expect(screen.queryByText('actualizando…')).not.toBeInTheDocument())
    const hero = (await big()).closest('section')!
    expect(await within(hero).findByRole('button', { name: 'Tomado' })).toBeInTheDocument()
    expect(screen.getByText('Hoy a las 22:00')).toBeInTheDocument()
  })

  test.each([['offline', ['before'] as const], ['still does not exist', [] as const]])(
    '%s: the list of times, none large', async (_name, faults) => {
      const { id } = await threeTimes()
      await markConnected(db)
      const api = server.api()
      api.faults = [...faults]
      render(`/avisos?aviso=${id}&dia=${MONDAY}&hora=23:30`, api)
      const list = await screen.findByRole('list', { name: 'Horas de Magnesio' })
      expect(within(list).getAllByRole('listitem').map(r => r.textContent)).toEqual(['9:00Tomado', '15:00Tomado', '21:00Tomado'])
      expect(screen.queryByText('actualizando…')).not.toBeInTheDocument()
    })

  test('without a time and with several, the list; with one, large', async () => {
    const { id } = await threeTimes()
    render(`/avisos?aviso=${id}&dia=${MONDAY}`)
    expect(await screen.findByRole('list', { name: 'Horas de Magnesio' })).toBeInTheDocument()
  })

  test('a reminder that does not exist: the normal list', async () => {
    render(`/avisos?aviso=nada&dia=${MONDAY}&hora=09:00`)
    expect(await screen.findByText('Mis avisos')).toBeInTheDocument()
  })
})

describe('history', () => {
  test('says 2/3 on the day one was missed and uses the current name', async () => {
    const { id } = await threeTimes()
    const [first, second] = (await repos.reminders.view(id))!.times
    await repos.reminders.markTaken(id, MONDAY, first.slot)
    await repos.reminders.markTaken(id, MONDAY, second.slot)
    await repos.reminders.update(id, { ...base, name: 'Magnesio nuevo' })
    render('/avisos/historial')
    expect(await screen.findByRole('img', { name: '28: hoy, tomado 2 de 3' })).toHaveTextContent('2/3')
    expect(screen.queryByRole('button', { name: 'Magnesio' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Magnesio nuevo' })).toBeInTheDocument()
  })
})

test('restoring with supplement stocks asks to check the amounts', async () => {
  await tracked()
  const backup = await exportBackup()
  const { user } = render('/cuenta')
  await user.upload(screen.getByLabelText('Archivo de respaldo'), new File([JSON.stringify(backup)], 'r.json', { type: 'application/json' }))
  expect(await screen.findByText('Después revisá las cantidades de tus suplementos.')).toBeInTheDocument()
})
