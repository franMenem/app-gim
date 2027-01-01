import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Reminders } from './Reminders'
import { CloudProvider } from '../../data/CloudProvider'
import { db } from '../../data/db'
import type { PhoneState } from '../../data/reminders/phone'
import { fakePhone } from '../../test/fakePhone'
import { renderScreen, repos, resetDb } from '../../test/renderScreen'

const MONDAY = '2026-12-28'
let go: (to: string) => void

function Screen() {
  go = useNavigate()
  return <Reminders />
}

function renderReminders(state: Partial<PhoneState> = {}, path = '/avisos', fake = fakePhone(state)) {
  const view = renderScreen(path, { '/avisos': <CloudProvider phone={fake.phone}><Screen /></CloudProvider> })
  return { ...view, ...fake }
}

const create = (name: string, timeOfDay = '09:00', days = [1, 2, 3, 4, 5, 6, 7]) => repos.reminders.create({ name, timeOfDay, days })
const phoneSwitch = () => screen.getByRole('switch', { name: 'Avisos en este teléfono' })
const ready = () => waitFor(() => expect(phoneSwitch()).toBeEnabled())

beforeEach(async () => {
  await resetDb()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 28, 10, 0))
})
afterEach(() => void vi.useRealTimers())

describe("this phone's switch", () => {
  test('cannot be touched and does not call enable until the key is there; then, within the same tap', async () => {
    const fake = fakePhone()
    let release!: () => void
    fake.phone.loadKey.mockImplementation(() => new Promise<undefined>(resolve => { release = () => resolve(undefined) }))
    renderReminders({}, '/avisos', fake)
    expect(fake.phone.loadKey).toHaveBeenCalled()
    expect(phoneSwitch()).toBeDisabled()
    fireEvent.click(phoneSwitch())
    expect(fake.phone.enable).not.toHaveBeenCalled()

    act(() => release())
    await ready()
    fireEvent.click(phoneSwitch())
    expect(fake.phone.enable).toHaveBeenCalledTimes(1) // without waiting for anything
  })

  test('off and on, with their text', async () => {
    const { user, phone, set } = renderReminders()
    await ready()
    expect(phoneSwitch()).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByText('Apagados. Los de la lista no te llegan acá.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mandar uno de prueba' })).not.toBeInTheDocument()

    act(() => set({ status: 'on' }))
    expect(phoneSwitch()).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText('Prendidos. Llegan con la app cerrada.')).toBeInTheDocument()
    await user.click(phoneSwitch())
    expect(phone.disable).toHaveBeenCalled()
  })

  test('can be turned off even if the key does not arrive', async () => {
    const fake = fakePhone({ status: 'on' })
    fake.phone.loadKey.mockImplementation(() => new Promise(() => undefined))
    const { user } = renderReminders({}, '/avisos', fake)
    await user.click(phoneSwitch())
    expect(fake.phone.disable).toHaveBeenCalled()
  })

  test('while checking or working it is disabled', async () => {
    const { set, phone } = renderReminders({ status: 'loading' })
    await waitFor(() => expect(phone.loadKey).toHaveBeenCalled())
    expect(phoneSwitch()).toBeDisabled()
    expect(screen.getByText('Comprobando…')).toBeInTheDocument()
    act(() => set({ status: 'off', busy: true }))
    expect(phoneSwitch()).toBeDisabled()
  })

  test.each([
    ['install', 'Falta instalar la app', 'En Safari tocá Compartir y después Agregar a inicio. Los avisos solo llegan con la app instalada.'],
    ['blocked', 'El iPhone tiene bloqueados los avisos', 'Abrí Ajustes, Notificaciones, Gimnasio y prendé Permitir notificaciones.'],
    ['unavailable', 'Todavía no están disponibles', 'Tus avisos quedan guardados y podés marcarlos igual.'],
    ['unsupported', 'Este navegador no puede recibir avisos', 'Tus avisos quedan guardados y podés marcarlos igual.'],
    ['stopped', 'Este teléfono dejó de recibir avisos', 'A veces el iPhone corta el permiso.'],
    ['expired', 'Falta tu contraseña', 'Este teléfono no va a sonar hasta que la pongas.'],
  ] as const)('%s: a card instead of the switch', async (status, title, text) => {
    renderReminders({ status })
    expect(await screen.findByText(title)).toBeInTheDocument()
    expect(screen.getByText(text)).toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: 'Avisos en este teléfono' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mandar uno de prueba' })).not.toBeInTheDocument()
  })

  test('stopped receiving: "Volver a prender" calls enable', async () => {
    const { user, phone } = renderReminders({ status: 'stopped' })
    const button = await screen.findByRole('button', { name: 'Volver a prender' })
    await waitFor(() => expect(button).toBeEnabled())
    await user.click(button)
    expect(phone.enable).toHaveBeenCalled()
  })

  test('expired access: "Ir a Cuenta"', async () => {
    renderReminders({ status: 'expired' })
    expect(await screen.findByRole('link', { name: 'Ir a Cuenta' })).toHaveAttribute('href', '/cuenta')
  })

  test.each([
    ['offline', 'Sin señal. Probá de nuevo cuando vuelva.'],
    ['failed', 'No se pudo. Probá de nuevo.'],
  ] as const)('%s error next to the switch', async (error, text) => {
    renderReminders({ error })
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
  })
})

describe('sending a test one', () => {
  test('confirms it went out', async () => {
    const { user, phone } = renderReminders({ status: 'on' })
    await user.click(await screen.findByRole('button', { name: 'Mandar uno de prueba' }))
    expect(phone.sendTest).toHaveBeenCalled()
    expect(await screen.findByRole('status')).toHaveTextContent('Listo: salió. Tiene que llegar en un momento.')
  })

  test.each([
    ['wait', 'Esperá unos segundos y probá de nuevo.'],
    ['offline', 'Sin señal. Probá de nuevo cuando vuelva.'],
  ] as const)('if it does not go out (%s) it says so below the button, only once', async (error, text) => {
    const fake = fakePhone({ status: 'on' })
    fake.phone.sendTest.mockImplementation(async () => { fake.set({ error }); return false })
    const { user } = renderReminders({}, '/avisos', fake)
    const button = await screen.findByRole('button', { name: 'Mandar uno de prueba' })
    await user.click(button)
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(text)
    expect(button.compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('list', () => {
  test('each reminder with time and days, its switch and the name to change it', async () => {
    await create('Creatina')
    const magnesio = await create('Magnesio', '22:00', [1, 3, 5])
    const paused = await create('Vitamina D', '10:00', [7])
    await repos.reminders.setActive(paused.id, false)
    const { user, currentPath } = renderReminders()
    expect(await screen.findByText('9:00 · todos los días')).toBeInTheDocument()
    expect(screen.getByText('22:00 · lun, mié y vie')).toBeInTheDocument()
    expect(screen.getByText('10:00 · dom · en pausa')).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Vitamina D' })).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByText('Tocá el nombre para cambiarlo o borrarlo.')).toBeInTheDocument()

    await user.click(screen.getByRole('switch', { name: 'Magnesio' }))
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Magnesio' })).toHaveAttribute('aria-checked', 'false'))
    expect((await repos.reminders.get(magnesio.id))!.isActive).toBe(false)

    await user.click(screen.getByRole('link', { name: /Magnesio/ }))
    expect(currentPath()).toBe(`/avisos/${magnesio.id}`)
  })

  test('paused ones go last', async () => {
    const paused = await create('Vitamina D', '08:00')
    await repos.reminders.setActive(paused.id, false)
    await create('Creatina')
    await create('Magnesio', '22:00')
    renderReminders()
    await screen.findByRole('switch', { name: 'Magnesio' })
    expect(screen.getAllByRole('switch').slice(1).map(s => s.getAttribute('aria-label'))).toEqual(['Creatina', 'Magnesio', 'Vitamina D'])
  })

  test.each([
    ['Agregar aviso', '/avisos/nuevo'],
    [/Historial/, '/avisos/historial'],
    ['Volver a Hoy', '/'],
  ] as const)('%s leads to %s', async (name, path) => {
    const { user, currentPath } = renderReminders()
    await user.click(await screen.findByRole('link', { name }))
    expect(currentPath()).toBe(path)
  })

  test('without reminders it says so', async () => {
    renderReminders()
    expect(await screen.findByText('Todavía no creaste ninguno.')).toBeInTheDocument()
  })

  test('reactivating the 51st explains the limit', async () => {
    for (let i = 0; i < 50; i++) await create(`Aviso ${i}`)
    const extra = await repos.reminders.create({ name: 'Pausado', timeOfDay: '23:00', days: [1], isActive: false })
    const { user } = renderReminders()
    await user.click(await screen.findByRole('switch', { name: 'Pausado' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya tenés 50 avisos activos. Pausá o borrá alguno.')
    expect((await repos.reminders.get(extra.id))!.isActive).toBe(false)
  }, 15_000)

  test('what was not uploaded is marked after 3 seconds, with a single line of explanation', async () => {
    await create('Creatina')
    await create('Omega 3', '13:30')
    renderReminders()
    await screen.findByText('9:00 · todos los días')
    const line = 'Lo que falta subir todavía no cambia lo que suena.'
    expect(screen.queryByText(line)).not.toBeInTheDocument()
    expect(await screen.findByText(line, {}, { timeout: 4500 })).toBeInTheDocument()
    expect(screen.getByText('9:00 · todos los días · Sin subir todavía')).toBeInTheDocument()
    expect(screen.getAllByText(line)).toHaveLength(1)
    await act(() => db.outbox.clear())
    await waitFor(() => expect(screen.queryByText(line)).not.toBeInTheDocument())
  }, 10_000)
})

describe('on tapping a notification', () => {
  const big = (name: string) => screen.findByRole('heading', { name, level: 2 })

  test('shows that reminder large and the rest of that day, without the list', async () => {
    await create('Creatina')
    const magnesio = await create('Magnesio', '22:00')
    const { user } = renderReminders({}, `/avisos?aviso=${magnesio.id}&dia=${MONDAY}`)
    expect(await big('Magnesio')).toBeInTheDocument()
    expect(screen.getByText('Hoy a las 22:00')).toBeInTheDocument()
    const rest = within(await screen.findByRole('region', { name: 'Lo demás de hoy' }))
    expect(rest.getByText('Creatina')).toBeInTheDocument()
    expect(rest.queryByText('Magnesio')).not.toBeInTheDocument()
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()

    await user.click(screen.getAllByRole('button', { name: 'Tomado' })[0])
    await screen.findByRole('button', { name: 'Tomado a las 10:00. Tocar para deshacer' })
    expect(await db.reminderLogs.toArray()).toMatchObject([{ reminderId: magnesio.id, day: MONDAY }])
  })

  test("after midnight, and paused, it still shows that day's", async () => {
    const magnesio = await create('Magnesio', '22:00')
    await repos.reminders.markTaken(magnesio.id, MONDAY)
    await repos.reminders.setActive(magnesio.id, false)
    vi.setSystemTime(new Date(2026, 11, 29, 0, 10))
    const { user } = renderReminders({}, `/avisos?aviso=${magnesio.id}&dia=${MONDAY}`)
    expect(await screen.findByText('Ayer a las 22:00')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Tomado a las 10:00. Tocar para deshacer' }))
    await user.click(await screen.findByRole('button', { name: 'Tomado' }))
    await waitFor(async () => expect(await db.reminderLogs.toArray()).toMatchObject([{ day: MONDAY }]))
  })

  test('from an older day it puts the date', async () => {
    await create('Creatina')
    const magnesio = await create('Magnesio', '22:00')
    renderReminders({}, `/avisos?aviso=${magnesio.id}&dia=2026-12-21`)
    expect(await screen.findByText('Lun 21 dic a las 22:00')).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'Lo demás del lun 21 dic' })).toBeInTheDocument()
  })

  test.each(['dia=2026-13-01', 'dia=hoy', ''])('with "%s" the normal list shows', async query => {
    const magnesio = await create('Magnesio', '22:00')
    renderReminders({}, `/avisos?aviso=${magnesio.id}&${query}`)
    expect(await screen.findByRole('switch', { name: 'Magnesio' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Magnesio', level: 2 })).not.toBeInTheDocument()
  })

  test('a reminder that does not exist: the normal list, with the key requested', async () => {
    await create('Creatina')
    const { phone } = renderReminders({}, `/avisos?aviso=no-existe&dia=${MONDAY}`)
    expect(await screen.findByRole('switch', { name: 'Creatina' })).toBeInTheDocument()
    await ready()
    expect(phone.loadKey).toHaveBeenCalled()
  })

  test('if another one arrives with the screen open, it changes', async () => {
    const creatina = await create('Creatina')
    const magnesio = await create('Magnesio', '22:00')
    renderReminders({}, `/avisos?aviso=${magnesio.id}&dia=${MONDAY}`)
    await big('Magnesio')
    act(() => go(`/avisos?aviso=${creatina.id}&dia=${MONDAY}`))
    expect(await big('Creatina')).toBeInTheDocument()
  })
})
