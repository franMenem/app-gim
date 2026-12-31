import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { App } from '../App'
import { AccountLink } from './AccountLink'
import { activeAccount, setActiveAccount, type Account } from '../../data/accounts/device'
import { createFakeCloud, type FakeCloud, type FakeDevice } from '../../data/accounts/fakeCloud'
import { CloudProvider } from '../../data/CloudProvider'
import { db } from '../../data/db'
import { markConnected } from '../../data/sync/cloud'
import { createRepos } from '../../data/createRepos'
import { ReposProvider } from '../../data/ReposProvider'
import { sampleDraft } from '../../data/testFixtures'
import { resetDb } from '../../test/renderScreen'

const PASSWORD = 'una clave larga'
const GONE = 'Este link ya no sirve. Pedí uno nuevo.'
const TRY = 'Si ya creaste tu cuenta, probá entrar.'
const INSTALL = /Compartir → Agregar a inicio/

const nav = navigator as unknown as Record<string, unknown>
let cloud: FakeCloud
let device: FakeDevice

beforeEach(async () => {
  await resetDb()
  localStorage.clear()
  cloud = createFakeCloud()
  device = cloud.device()
})
afterEach(async () => {
  cleanup()
  await settle()
  Reflect.deleteProperty(nav, 'standalone')
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

const settle = () => act(() => new Promise<void>(resolve => setTimeout(resolve, 30)))
const paths = () => device.requests.map(r => r.path)

function Location() {
  return <div data-testid="ubicacion">{useLocation().pathname}</div>
}

/** La app abierta en el link: la dirección real tiene el token después del `#`. */
function open(token: string, { account, strict = false }: { account?: Account; strict?: boolean } = {}) {
  window.history.replaceState(null, '', token ? `/cuenta/link#${token}` : '/cuenta/link')
  const { accounts, api } = device.page(account?.id)
  const page = (
    <CloudProvider db={db} api={api} accounts={accounts} account={account} reload={() => {}}>
      <ReposProvider repos={createRepos()}>
        <MemoryRouter useTransitions={false} initialEntries={['/cuenta/link']}>
          <AccountLink />
          <Location />
        </MemoryRouter>
      </ReposProvider>
    </CloudProvider>
  )
  const user = userEvent.setup()
  return { user, ...render(strict ? <StrictMode>{page}</StrictMode> : page) }
}

async function fill(user: ReturnType<typeof open>['user'], username: string, password = PASSWORD) {
  await user.type(await screen.findByLabelText('Usuario'), username)
  await user.type(screen.getByLabelText('Contraseña'), password)
}
async function create(user: ReturnType<typeof open>['user'], username = 'beto', password = PASSWORD) {
  await fill(user, username, password)
  await user.click(screen.getByRole('button', { name: 'Crear cuenta' }))
}

test('la ruta /cuenta/link abre la página del link', async () => {
  render(
    <ReposProvider repos={createRepos()}>
      <MemoryRouter useTransitions={false} initialEntries={['/cuenta/link']}>
        <App />
      </MemoryRouter>
    </ReposProvider>,
  )
  expect(await screen.findByText(GONE)).toBeInTheDocument()
})

test('los campos tienen autocomplete username y new-password; en el link de contraseña el usuario va en un campo de solo lectura', async () => {
  const view = open(cloud.link('invite'))
  const username = await screen.findByLabelText('Usuario')
  expect(username).toHaveAttribute('name', 'username')
  expect(username).toHaveAttribute('autocomplete', 'username')
  expect(username).toHaveAttribute('autocapitalize', 'none')
  expect(username).not.toHaveAttribute('readonly')
  const password = screen.getByLabelText('Contraseña')
  expect(password).toHaveAttribute('type', 'password')
  expect(password).toHaveAttribute('name', 'password')
  expect(password).toHaveAttribute('autocomplete', 'new-password')
  expect(screen.getByRole('button', { name: 'Crear cuenta' })).toBeDisabled()
  view.unmount()

  open(cloud.link('reset', cloud.add('ana', PASSWORD).id))
  const fixed = await screen.findByLabelText('Usuario')
  expect(fixed).toHaveAttribute('autocomplete', 'username')
  expect(fixed).toHaveAttribute('readonly')
  expect(screen.getByLabelText('Contraseña nueva')).toHaveAttribute('autocomplete', 'new-password')
  expect(screen.getByLabelText('Contraseña nueva')).toHaveAttribute('name', 'new-password')
})

test.each([false, true])('lee el token, lo saca de la dirección y lo comprueba una vez (StrictMode: %s)', async strict => {
  const token = cloud.link('invite')
  const { user } = open(token, { strict })
  expect(await screen.findByRole('button', { name: 'Crear cuenta' })).toBeInTheDocument()
  await settle()
  expect(window.location.hash).toBe('')
  expect(window.location.pathname).toBe('/cuenta/link')
  expect(paths()).toEqual(['/api/links/check'])
  expect(JSON.stringify([window.history.state, { ...localStorage }, { ...sessionStorage }])).not.toContain(token)
  // el token sigue en memoria
  await create(user)
  expect(await screen.findByText('Tu cuenta está lista')).toBeInTheDocument()
})

test('otro link con la página abierta reemplaza al anterior', async () => {
  open('no-existe')
  expect(await screen.findByText(GONE)).toBeInTheDocument()
  act(() => {
    window.location.hash = cloud.link('invite')
  })
  expect(await screen.findByRole('button', { name: 'Crear cuenta' })).toBeInTheDocument()
  expect(window.location.hash).toBe('')
  expect(paths()).toEqual(['/api/links/check', '/api/links/check'])
})

test('otro link mientras el anterior se está comprobando: la respuesta del viejo no pisa al nuevo', async () => {
  const ana = cloud.add('ana', PASSWORD)
  let release = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  let answered = 0
  device.afterServer = () => (answered++ === 0 ? held : undefined)
  open(cloud.link('reset', ana.id))
  await waitFor(() => expect(answered).toBe(1))
  act(() => {
    window.location.hash = cloud.link('invite')
  })
  expect(await screen.findByRole('button', { name: 'Crear cuenta' })).toBeInTheDocument()
  release()
  await settle()
  expect(screen.getByRole('button', { name: 'Crear cuenta' })).toBeInTheDocument()
  expect(screen.queryByLabelText('Contraseña nueva')).not.toBeInTheDocument()
})

test('el link de contraseña de una cuenta que se volvió a crear ya no sirve', async () => {
  const ana = cloud.add('ana', PASSWORD)
  const token = cloud.link('reset', ana.id)
  cloud.recreate(ana.id)
  open(token)
  expect(await screen.findByText(GONE)).toBeInTheDocument()
})

test.each(['invite', 'owner'] as const)('link %s: crear muestra "Tu cuenta está lista" y no entra', async kind => {
  const { user } = open(cloud.link(kind))
  await create(user)
  expect(await screen.findByText('Tu cuenta está lista')).toBeInTheDocument()
  expect(cloud.find('beto')?.password).toBe(PASSWORD)
  expect(cloud.find('beto')?.account.isOwner).toBe(kind === 'owner')
  expect(device.cookie).toBeUndefined()
  expect(activeAccount()).toBeUndefined()
  expect(screen.queryByLabelText('Contraseña')).not.toBeInTheDocument()
  expect(paths()).toEqual(['/api/links/check', '/api/links/use'])
})

test('en Safari de iPhone sin instalar explica Compartir → Agregar a inicio', async () => {
  nav.standalone = false
  const { user } = open(cloud.link('invite'))
  await create(user)
  expect(await screen.findByText(INSTALL)).toHaveTextContent('Instalá la app')
})

test('fuera de Safari de iPhone dice que ya puede entrar y cómo instalarla en el iPhone', async () => {
  const { user } = open(cloud.link('invite'))
  await create(user)
  expect(await screen.findByText(INSTALL)).toHaveTextContent('Ya podés entrar')
})

test('sin cuenta, "Entrar acá" lleva a Entrar', async () => {
  const { user } = open(cloud.link('invite'))
  await create(user)
  await user.click(await screen.findByRole('link', { name: 'Entrar acá' }))
  expect(screen.getByTestId('ubicacion').textContent).toBe('/')
})

describe('sin cuenta, siempre hay un enlace a Entrar', () => {
  const entrar = () => screen.getByRole('link', { name: 'Entrar' })

  test('mientras comprueba el link, con el formulario y si ya no sirve', async () => {
    let release!: () => void
    device.beforeServer = () => new Promise<void>(resolve => { release = resolve })
    open(cloud.link('invite'))
    expect(await screen.findByText('Comprobando el link…')).toBeInTheDocument()
    expect(entrar()).toHaveAttribute('href', '/')
    await waitFor(() => expect(release).toBeDefined())
    release()
    await screen.findByRole('button', { name: 'Crear cuenta' })
    expect(entrar()).toHaveAttribute('href', '/')
    cleanup()

    device.beforeServer = undefined
    open('no-existe')
    await screen.findByText(GONE)
    expect(entrar()).toHaveAttribute('href', '/')
  })

  test('si no se pudo comprobar', async () => {
    device.online = false
    open(cloud.link('invite'))
    await screen.findByRole('button', { name: 'Reintentar' })
    expect(entrar()).toHaveAttribute('href', '/')
  })

  test('con una cuenta activa no: está la barra', async () => {
    const ana = cloud.add('ana', PASSWORD)
    setActiveAccount(ana)
    open(cloud.link('invite'), { account: ana })
    await screen.findByRole('button', { name: 'Crear cuenta' })
    expect(screen.queryByRole('link', { name: 'Entrar' })).not.toBeInTheDocument()
  })
})

describe('con datos cargados sin cuenta', () => {
  const FIRST = 'Entrá primero acá, para sumar a tu cuenta lo que ya cargaste en Safari. Después instalá la app: Compartir → Agregar a inicio.'
  const guestData = () => createRepos().routines.importDraft(sampleDraft(), 'Mía')

  test('en Safari sin instalar pide entrar ahí antes de instalar, apenas se crea la cuenta', async () => {
    nav.standalone = false
    await guestData()
    const { user } = open(cloud.link('invite'))
    await create(user)
    await screen.findByText('Tu cuenta está lista')
    expect(screen.getByRole('status')).toHaveTextContent(FIRST)
  })

  test('fuera de Safari, el texto de siempre', async () => {
    await guestData()
    const { user } = open(cloud.link('invite'))
    await create(user)
    expect(await screen.findByText(INSTALL)).toHaveTextContent('Ya podés entrar')
    expect(screen.queryByText(FIRST)).not.toBeInTheDocument()
  })

  test('con otra cuenta activa, el texto de siempre', async () => {
    nav.standalone = false
    await guestData()
    const ana = cloud.add('ana', PASSWORD)
    setActiveAccount(ana)
    const { user } = open(cloud.link('invite'), { account: ana })
    await create(user)
    expect(await screen.findByText(INSTALL)).toHaveTextContent('Instalá la app')
    expect(screen.queryByText(FIRST)).not.toBeInTheDocument()
  })

  test('en un link de contraseña no cambia', async () => {
    nav.standalone = false
    await guestData()
    const { user } = open(cloud.link('reset', cloud.add('ana', PASSWORD).id))
    await user.type(await screen.findByLabelText('Contraseña nueva'), 'otra clave bien larga')
    await user.click(screen.getByRole('button', { name: 'Guardar contraseña' }))
    expect(await screen.findByText('Ya podés entrar con la contraseña nueva.')).toBeInTheDocument()
    expect(screen.queryByText(FIRST)).not.toBeInTheDocument()
  })
})

test('ningún texto del link manda a Mis rutinas', async () => {
  nav.standalone = false
  const { user } = open(cloud.link('invite'))
  await create(user)
  await screen.findByText('Tu cuenta está lista')
  expect(screen.getByRole('status')).toHaveTextContent('entrá con tu usuario y contraseña.')
  expect(document.body).not.toHaveTextContent('Mis rutinas')
})

test('con otra cuenta activa dice que primero hay que salir', async () => {
  const ana = cloud.add('ana', PASSWORD)
  setActiveAccount(ana)
  const { user } = open(cloud.link('invite'), { account: ana })
  await create(user)
  expect(await screen.findByText(/primero salí de ana/)).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Entrar acá' })).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Ir a Cuenta' })).toHaveAttribute('href', '/cuenta')
  expect(activeAccount()?.id).toBe(ana.id)
})

describe('link de contraseña', () => {
  const NEXT = 'otra clave bien larga'

  async function change(user: ReturnType<typeof open>['user'], password = NEXT) {
    await user.type(await screen.findByLabelText('Contraseña nueva'), password)
    await user.click(screen.getByRole('button', { name: 'Guardar contraseña' }))
  }

  test('muestra el usuario fijo y pide solo la nueva', async () => {
    const ana = cloud.add('ana', PASSWORD)
    const { user } = open(cloud.link('reset', ana.id))
    expect(await screen.findByLabelText('Usuario')).toHaveValue('ana')
    expect(screen.queryByLabelText('Contraseña')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Contraseña actual')).not.toBeInTheDocument()
    await change(user)
    expect(await screen.findByText('Listo: cambiaste la contraseña.')).toBeInTheDocument()
    expect(screen.getByText('Ya podés entrar con la contraseña nueva.')).toBeInTheDocument()
    expect(screen.queryByText(INSTALL)).not.toBeInTheDocument()
    expect(cloud.account(ana.id).password).toBe(NEXT)
    expect(screen.getByRole('link', { name: 'Entrar acá' })).toHaveAttribute('href', '/')
  })

  test('con esa misma cuenta activa, al terminar sincroniza: Cuenta pide la contraseña nueva enseguida', async () => {
    const ana = cloud.add('ana', PASSWORD)
    await device.page().accounts.login('ana', PASSWORD)
    setActiveAccount(ana)
    await markConnected(db)
    const { user } = open(cloud.link('reset', ana.id), { account: ana })
    await change(user)
    await screen.findByRole('link', { name: 'Entrar acá' })
    await waitFor(async () => expect((await db.meta.get('syncProblem'))?.value).toBe('no_access'))
  })

  test.each([
    ['ana', 'Entrar acá'],
    ['beto', 'Ir a Cuenta'],
  ])('de ana con %s activa ofrece "%s"', async (active, name) => {
    const ana = cloud.add('ana', PASSWORD)
    const other = active === 'ana' ? ana : cloud.add(active, PASSWORD)
    setActiveAccount(other)
    const { user } = open(cloud.link('reset', ana.id), { account: other })
    await change(user)
    expect(await screen.findByRole('link', { name })).toHaveAttribute('href', '/cuenta')
    expect(activeAccount()?.id).toBe(other.id)
  })
})

test.each([
  ['beto!', PASSWORD, /de 3 a 30 caracteres/],
  ['ana', PASSWORD, 'Ese usuario ya existe. Elegí otro.'],
  ['beto', 'corta', 'La contraseña tiene que tener 10 caracteres o más.'],
])('usuario repetido o clave débil (%s): muestra el texto y deja corregir', async (username, password, text) => {
  cloud.add('ana', PASSWORD)
  const { user } = open(cloud.link('invite'))
  await create(user, username, password)
  expect(await screen.findByRole('alert')).toHaveTextContent(text)
  expect(screen.getByLabelText('Usuario')).toHaveValue(username)
  expect(screen.getByLabelText('Contraseña')).toHaveValue('')

  await user.clear(screen.getByLabelText('Usuario'))
  await create(user, 'carla')
  expect(await screen.findByText('Tu cuenta está lista')).toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test.each(['no-existe', ''])('link que no sirve o sin token (%o)', async token => {
  open(token)
  expect(await screen.findByText(GONE)).toBeInTheDocument()
  expect(screen.getByText(TRY)).toBeInTheDocument()
  expect(screen.queryByLabelText('Usuario')).not.toBeInTheDocument()
  expect(paths()).toEqual(token ? ['/api/links/check'] : [])
})

test('un link que deja de servir entre comprobarlo y usarlo muestra lo mismo', async () => {
  const token = cloud.link('invite')
  const { user } = open(token)
  await fill(user, 'beto')
  const other = cloud.device().page().accounts
  await other.useLink(token, { username: 'carla', password: PASSWORD })
  await user.click(screen.getByRole('button', { name: 'Crear cuenta' }))
  expect(await screen.findByText(GONE)).toBeInTheDocument()
  expect(screen.getByText(TRY)).toBeInTheDocument()
  expect(cloud.find('beto')).toBeUndefined()
})

test('sin señal al comprobarlo: deja reintentar', async () => {
  device.online = false
  const { user } = open(cloud.link('invite'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Sin conexión. Probá de nuevo cuando tengas señal.')
  expect(screen.queryByText(GONE)).not.toBeInTheDocument()
  device.online = true
  await user.click(screen.getByRole('button', { name: 'Reintentar' }))
  expect(await screen.findByRole('button', { name: 'Crear cuenta' })).toBeInTheDocument()
})

test('sin señal al crear: avisa, conserva el usuario y deja reintentar', async () => {
  const { user } = open(cloud.link('invite'))
  await fill(user, 'beto')
  device.online = false
  await user.click(screen.getByRole('button', { name: 'Crear cuenta' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Sin conexión. Probá de nuevo cuando tengas señal.')
  expect(screen.getByLabelText('Usuario')).toHaveValue('beto')
  device.online = true
  await user.type(screen.getByLabelText('Contraseña'), PASSWORD)
  await user.click(screen.getByRole('button', { name: 'Crear cuenta' }))
  expect(await screen.findByText('Tu cuenta está lista')).toBeInTheDocument()
})

test('dos toques en Crear cuenta hacen un solo pedido', async () => {
  const { user } = open(cloud.link('invite'))
  await fill(user, 'beto')
  const form = screen.getByRole('button', { name: 'Crear cuenta' }).closest('form')!
  act(() => {
    fireEvent.submit(form)
    fireEvent.submit(form)
  })
  await waitFor(() => expect(screen.getByText('Tu cuenta está lista')).toBeInTheDocument())
  await settle()
  expect(paths()).toEqual(['/api/links/check', '/api/links/use'])
})
