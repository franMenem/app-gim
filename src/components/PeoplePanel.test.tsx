import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Account as AccountScreen } from '../app/routes/Account'
import { setActiveAccount, type Account } from '../data/accounts/device'
import { createFakeCloud, type FakeCloud, type FakeDevice } from '../data/accounts/fakeCloud'
import { CloudProvider } from '../data/CloudProvider'
import { db } from '../data/db'
import { markConnected } from '../data/sync/cloud'
import { installFakeLocks } from '../test/fakeLocks'
import { renderScreen, resetDb } from '../test/renderScreen'

const PASSWORD = 'una clave larga'
const nav = navigator as unknown as Record<string, unknown>

let cloud: FakeCloud
let device: FakeDevice
let owner: Account
let beto: Account
let uninstall: () => void

beforeEach(async () => {
  await resetDb()
  localStorage.clear()
  uninstall = installFakeLocks()
  cloud = createFakeCloud()
  device = cloud.device()
  owner = cloud.add('ana', PASSWORD, { isOwner: true })
  beto = cloud.add('beto', PASSWORD)
})
afterEach(async () => {
  cleanup()
  await settle()
  uninstall()
  Reflect.deleteProperty(nav, 'share')
  Reflect.deleteProperty(nav, 'clipboard')
  vi.restoreAllMocks()
})

const settle = () => act(() => new Promise<void>(resolve => setTimeout(resolve, 30)))
const paths = () => device.requests.map(r => r.path)

/**
 * "Cuenta", with `account` signed in and the cookie set. `userEvent` brings its own clipboard: `clipboard` is set
 * afterwards.
 */
async function renderAccount(account = owner, { problem }: { problem?: string } = {}) {
  await device.page().accounts.login(account.username, PASSWORD)
  setActiveAccount(account)
  await markConnected(db)
  if (problem) await db.meta.put({ key: 'syncProblem', value: problem })
  await db.outbox.clear()
  device.requests = []
  const { accounts, api } = device.page(account.id)
  return renderScreen('/cuenta', {
    '/cuenta': (
      <CloudProvider db={db} api={api} accounts={accounts} account={account} reload={() => {}}>
        <AccountScreen />
      </CloudProvider>
    ),
  })
}

async function openPeople(account = owner) {
  const view = await renderAccount(account)
  await view.user.click(await screen.findByRole('button', { name: 'Personas' }))
  await people()
  return view
}

/** There are more lists on the screen: this is the accounts one. */
const people = () => screen.findByRole('list', { name: 'Personas' })
const row = (name: string) => screen.getByText(name, { selector: 'li span' }).closest('li')!
const linkField = () => screen.findByRole('textbox', { name: 'Link' })
const setShare = (share: unknown) => Object.defineProperty(nav, 'share', { configurable: true, value: share })
const setClipboard = (writeText: unknown) => Object.defineProperty(nav, 'clipboard', { configurable: true, value: { writeText } })

test('appears only on the owner account', async () => {
  await renderAccount(beto)
  await screen.findByRole('button', { name: 'Salir' })
  await settle()
  expect(screen.queryByRole('button', { name: 'Personas' })).not.toBeInTheDocument()
})

test('with expired access it does not appear', async () => {
  await renderAccount(owner, { problem: 'no_access' })
  await screen.findByLabelText('Contraseña')
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Personas' })).not.toBeInTheDocument())
})

test('starts closed and is requested on opening; it is not saved on the device', async () => {
  const { user } = await renderAccount()
  const toggle = await screen.findByRole('button', { name: 'Personas' })
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await settle()
  expect(paths()).toEqual([])
  await user.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(await people()).toBeInTheDocument()
  expect(paths()).toEqual(['/api/people'])
  expect(JSON.stringify([{ ...localStorage }, await db.meta.toArray()])).not.toContain('beto')
})

test.each(['on opening it', 'on an action'])('if the server no longer recognizes it (%s), Account asks for the password', async when => {
  const { user } = when === 'on opening it' ? await renderAccount() : await openPeople()
  await screen.findByRole('button', { name: 'Personas' })
  await settle()
  device.cookie = undefined
  await user.click(screen.getByRole('button', { name: when === 'on opening it' ? 'Personas' : 'Invitar a alguien' }))
  expect(await screen.findByLabelText('Contraseña')).toBeInTheDocument()
})

test('offline it says so and lets you retry', async () => {
  const { user } = await renderAccount()
  device.online = false
  await user.click(await screen.findByRole('button', { name: 'Personas' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Hace falta señal para ver las personas.')
  device.online = true
  await user.click(screen.getByRole('button', { name: 'Reintentar' }))
  expect(await people()).toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

describe('links', () => {
  const url = (token: string) => `${location.origin}/cuenta/link#${token}`

  test('"Invitar" creates the link and shows it with "Compartir" and "Copiar"; "Compartir" opens the share sheet within the same tap', async () => {
    const share = vi.fn(async () => {})
    setShare(share)
    const { user } = await openPeople()
    await user.click(screen.getByRole('button', { name: 'Invitar a alguien' }))
    const field = await linkField()
    expect(field).toHaveValue(url('token-invite-1'))
    expect(field).toHaveAttribute('readonly')
    expect(screen.getByText('Sirve una sola vez y dura 7 días.')).toBeInTheDocument()
    expect(paths()).toEqual(['/api/people', '/api/people/invite', '/api/people'])
    expect(screen.getByRole('button', { name: 'Copiar' })).toBeEnabled()

    // `fireEvent` runs the whole tap before returning: if something were awaited first, it would not have been called
    // yet
    fireEvent.click(screen.getByRole('button', { name: 'Compartir' }))
    expect(share).toHaveBeenCalledWith({ url: url('token-invite-1') })
    await settle()
    expect(paths()).toHaveLength(3)
  })

  test.each([
    ['AbortError', false],
    ['NotAllowedError', true],
  ])('sharing with %s: warns: %s', async (name, warns) => {
    setShare(vi.fn(async () => Promise.reject(Object.assign(new Error(), { name }))))
    const { user } = await openPeople()
    await user.click(screen.getByRole('button', { name: 'Invitar a alguien' }))
    await linkField()
    await user.click(screen.getByRole('button', { name: 'Compartir' }))
    await settle()
    expect(screen.queryByRole('alert') !== null).toBe(warns)
    if (warns) expect(screen.getByRole('alert')).toHaveTextContent('No se pudo compartir. Copiá el link.')
  })

  test('"Copiar" copies the link and says so', async () => {
    const { user } = await openPeople()
    const writeText = vi.fn(async () => {})
    setClipboard(writeText)
    await user.click(screen.getByRole('button', { name: 'Invitar a alguien' }))
    await linkField()
    fireEvent.click(screen.getByRole('button', { name: 'Copiar' }))
    expect(writeText).toHaveBeenCalledWith(url('token-invite-1'))
    expect(await screen.findByText('Copiado.')).toHaveAttribute('role', 'status')
  })

  test('without navigator.share only "Copiar" is left; if copying fails, the link can be selected', async () => {
    const { user } = await openPeople()
    setClipboard(vi.fn(async () => Promise.reject(new Error('no'))))
    await user.click(screen.getByRole('button', { name: 'Invitar a alguien' }))
    const field = (await linkField()) as HTMLInputElement
    expect(screen.queryByRole('button', { name: 'Compartir' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Copiar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo copiar. Seleccioná el link y copialo a mano.')
    act(() => field.focus())
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, field.value.length])
  })

  test('"Link de contraseña" says who it is for and how long it lasts', async () => {
    const { user } = await openPeople()
    await user.click(screen.getByRole('button', { name: 'Link de contraseña para beto' }))
    expect(await linkField()).toHaveValue(url('token-reset-1'))
    expect(screen.getByRole('group', { name: 'Link de contraseña para beto' })).toBeInTheDocument()
    expect(screen.getByText('Sirve una sola vez y dura 24 horas.')).toBeInTheDocument()
  })

  test('on closing the section the link leaves the screen', async () => {
    const { user } = await openPeople()
    await user.click(screen.getByRole('button', { name: 'Invitar a alguien' }))
    await linkField()
    await user.click(screen.getByRole('button', { name: 'Personas' }))
    expect(screen.queryByRole('textbox', { name: 'Link' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Personas' }))
    await people()
    expect(screen.queryByRole('textbox', { name: 'Link' })).not.toBeInTheDocument()
  })
})

describe('actions', () => {
  test('"Suspender" asks to confirm; "Suspendida" shows "Reactivar"; the owner has no buttons', async () => {
    const { user } = await openPeople()
    expect(within(row('ana')).getByText('Dueño')).toBeInTheDocument()
    expect(within(row('ana')).queryByRole('button')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Suspender a beto' }))
    const group = screen.getByRole('group', { name: /¿Suspender a beto\?/ })
    expect(group).toHaveFocus()
    await user.click(within(group).getByRole('button', { name: 'Cancelar' }))
    expect(cloud.account(beto.id).disabled).toBe(false)
    expect(paths()).toEqual(['/api/people'])

    await user.click(screen.getByRole('button', { name: 'Suspender a beto' }))
    await user.click(screen.getByRole('button', { name: 'Sí, suspender' }))
    expect(await screen.findByRole('button', { name: 'Reactivar a beto' })).toBeInTheDocument()
    expect(within(row('beto')).getByText('Suspendida')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Suspender a beto' })).not.toBeInTheDocument()
    expect(cloud.account(beto.id).disabled).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Reactivar a beto' }))
    expect(await screen.findByRole('button', { name: 'Suspender a beto' })).toBeInTheDocument()
    expect(cloud.account(beto.id).disabled).toBe(false)
    const access = `/api/people/${beto.id}/access`
    expect(paths()).toEqual(['/api/people', access, '/api/people', access, '/api/people'])
  })

  test('on cancelling or confirming "Suspender" the focus returns to a button of that person', async () => {
    const { user } = await openPeople()
    await user.click(screen.getByRole('button', { name: 'Suspender a beto' }))
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.getByRole('button', { name: 'Suspender a beto' })).toHaveFocus()

    await user.click(screen.getByRole('button', { name: 'Suspender a beto' }))
    await user.click(screen.getByRole('button', { name: 'Sí, suspender' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Reactivar a beto' })).toHaveFocus())
  })

  test('pending invitations with "Anular todas"', async () => {
    cloud.link('invite')
    const { user } = await openPeople()
    expect(screen.getByText('1 invitación pendiente')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Invitar a alguien' }))
    await linkField()
    expect(await screen.findByText('2 invitaciones pendientes')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Anular todas' }))
    await waitFor(() => expect(screen.queryByText(/pendiente/)).not.toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'Anular todas' })).not.toBeInTheDocument()
    // the one that was on screen is no longer valid either
    expect(screen.queryByRole('textbox', { name: 'Link' })).not.toBeInTheDocument()
  })

  test('a server error is shown without losing the list, which is requested again', async () => {
    const { user } = await openPeople()
    const other = cloud.add('carla', PASSWORD)
    cloud.account(beto.id).account.isOwner = true // the server does not let the owner be suspended
    await user.click(screen.getByRole('button', { name: 'Suspender a beto' }))
    await user.click(screen.getByRole('button', { name: 'Sí, suspender' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('La cuenta dueña no se puede suspender.')
    expect(await screen.findByText(other.username)).toBeInTheDocument()
  })

  test('without signal on an action: it warns and the list stays', async () => {
    const { user } = await openPeople()
    device.online = false
    await user.click(screen.getByRole('button', { name: 'Invitar a alguien' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Sin conexión. Probá de nuevo cuando tengas señal.')
    expect(row('beto')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Link' })).not.toBeInTheDocument()
    device.online = true
    await user.click(screen.getByRole('button', { name: 'Invitar a alguien' }))
    await linkField()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('two taps on "Invitar" make a single link', async () => {
    await openPeople()
    const button = screen.getByRole('button', { name: 'Invitar a alguien' })
    act(() => {
      fireEvent.click(button)
      fireEvent.click(button)
    })
    await linkField()
    await settle()
    expect(paths()).toEqual(['/api/people', '/api/people/invite', '/api/people'])
  })
})
