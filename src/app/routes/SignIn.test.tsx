import { StrictMode, type ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import Dexie from 'dexie'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { App } from '../App'
import { SignIn } from './SignIn'
import { activeAccount, dbNameFor, setActiveAccount } from '../../data/accounts/device'
import { createFakeCloud, type FakeCloud, type FakeDevice } from '../../data/accounts/fakeCloud'
import { inTurn, questionOpen } from '../../data/accounts/turn'
import type { Account } from '../../data/accounts/device'
import { CloudProvider } from '../../data/CloudProvider'
import { db, GymDb } from '../../data/db'
import { ApiError } from '../../data/sync/client'
import { markConnected } from '../../data/sync/cloud'
import { sampleDraft } from '../../data/testFixtures'
import { fakeServiceWorker } from '../../test/fakeServiceWorker'
import { shareOrDownload } from '../../lib/share'
import { installFakeLocks } from '../../test/fakeLocks'
import { renderScreen, repos, resetDb } from '../../test/renderScreen'
import { ReposProvider } from '../../data/ReposProvider'

vi.mock('../../lib/share', () => ({ shareOrDownload: vi.fn(async () => 'shared') }))

const PASSWORD = 'una clave larga'
const OPEN = 'Terminá o descartá el entrenamiento antes de entrar.'
const LEFT_OPEN = 'Quedó un entrenamiento sin terminar'
const DATA = 'En este teléfono hay datos cargados sin cuenta. Si son tuyos, los vas a poder sumar al entrar.'
const SAFARI_DATA = /Entrá acá para sumarlos a tu cuenta y después instalá la app\..*bajá un respaldo\./
const INSTALL = 'Antes de entrar, instalá la app: Compartir → Agregar a inicio. Después abrila desde ahí y entrá.'

const nav = navigator as unknown as Record<string, unknown>
let cloud: FakeCloud
let device: FakeDevice
let ana: Account
let uninstall: () => void
let reload: ReturnType<typeof vi.fn>

beforeEach(async () => {
  await resetDb()
  localStorage.clear()
  uninstall = installFakeLocks()
  cloud = createFakeCloud()
  device = cloud.device()
  ana = cloud.add('ana', PASSWORD)
  reload = vi.fn()
  vi.mocked(shareOrDownload).mockClear()
})
afterEach(async () => {
  cleanup()
  await settle()
  uninstall()
  sw?.stop()
  sw = undefined
  Reflect.deleteProperty(nav, 'standalone')
  vi.restoreAllMocks()
  for (const name of await Dexie.getDatabaseNames()) if (name !== db.name) await Dexie.delete(name)
})

let sw: ReturnType<typeof fakeServiceWorker> | undefined

const settle = () => act(() => new Promise<void>(resolve => setTimeout(resolve, 30)))

function cloudPage(children: ReactElement, account?: Account) {
  const { accounts, api } = device.page(account?.id)
  return (
    <CloudProvider db={db} api={api} accounts={accounts} account={account} reload={reload}>
      {children}
    </CloudProvider>
  )
}

/** The "Entrar" screen in the guest space. */
function renderSignIn({ strict = false } = {}) {
  const page = cloudPage(<SignIn />)
  return renderScreen('/', { '/': strict ? <StrictMode>{page}</StrictMode> : page })
}

function Location() {
  return <div data-testid="location">{useLocation().pathname}</div>
}

/** The whole app opened at `path`. */
function renderApp(path: string, account?: Account) {
  const user = userEvent.setup()
  render(cloudPage(
    <ReposProvider repos={repos}>
      <MemoryRouter useTransitions={false} initialEntries={[path]}>
        <App />
        <Location />
      </MemoryRouter>
    </ReposProvider>,
    account,
  ))
  return { user }
}

/** A routine and `sessions` finished sessions without an account. */
async function guestData(sessions = 0) {
  const routine = await repos.routines.importDraft(sampleDraft(), 'Mía')
  const tree = (await repos.routines.getTree(routine.id))!
  for (let i = 0; i < sessions; i++) {
    const session = await repos.sessions.start(routine.id, tree.days[0].id)
    await repos.sessions.finish(session.id, {})
  }
}

/** An unfinished workout with `sets` sets, and a rest running. */
async function openSession(sets = 0) {
  await guestData()
  const { routine, days } = (await repos.routines.getActiveTree())!
  const session = await repos.sessions.start(routine.id, days[0].id)
  const item = days[0].items[0]
  for (let setNumber = 1; setNumber <= sets; setNumber++) {
    await repos.sessions.logSet({ sessionId: session.id, itemId: item.id, exerciseName: item.name, setNumber, doneAt: new Date().toISOString() })
  }
  await repos.meta.set('restEndAt', new Date().toISOString())
  await repos.meta.set('restFor', '90')
  return session
}

type View = ReturnType<typeof renderSignIn>

async function fillLogin({ user }: Pick<View, 'user'>, password = PASSWORD, username = 'ana') {
  await user.type(await screen.findByLabelText('Usuario'), username)
  await user.type(screen.getByLabelText('Contraseña'), password)
}
async function enterAs(view: View, password = PASSWORD, username = 'ana') {
  await fillLogin(view, password, username)
  await view.user.click(screen.getByRole('button', { name: 'Entrar' }))
}

const paths = () => device.requests.map(r => r.path)
const released = () => waitFor(async () => expect(await questionOpen()).toBe(false))
const question = () => screen.findByRole('group', { name: /¿Son tuyas\?/ })
const signIn = () => screen.getByRole('button', { name: 'Entrar' })

describe('the gate', () => {
  test.each(['/', '/rutinas', '/rutinas/agregar', '/cuenta', '/dia/x', '/no-existe'])(
    'without an account, %s shows "Entrar", without a bar, and the URL stays at /',
    async path => {
      renderApp(path)
      expect(screen.getByRole('heading', { name: 'Gimnasio', level: 1 })).toBeInTheDocument()
      expect(screen.getByLabelText('Contraseña')).toBeInTheDocument()
      expect(screen.queryByRole('navigation', { name: 'Secciones' })).not.toBeInTheDocument()
      await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/'))
    },
  )

  test('with the active account already saved, the first paint is the app', async () => {
    // just as the previous version wrote it
    localStorage.setItem('cuentaActiva', '{"id":"cuenta-ana","username":"ana","isOwner":false}')
    vi.resetModules() // the account is read when the modules load
    const [{ App }, { ReposProvider }, { CloudProvider }, { db: accountDb }] = await Promise.all([
      import('../App'),
      import('../../data/ReposProvider'),
      import('../../data/CloudProvider'),
      import('../../data/db'),
    ])
    // `render` runs the effects before returning: everything that got to be on screen is looked at
    const observer = new MutationObserver(() => undefined)
    observer.observe(document.body, { childList: true, subtree: true })
    render(
      <CloudProvider>
        <ReposProvider>
          <MemoryRouter useTransitions={false} initialEntries={['/']}>
            <App />
          </MemoryRouter>
        </ReposProvider>
      </CloudProvider>,
    )
    // without waiting for anything
    expect(screen.getByRole('navigation', { name: 'Secciones' })).toBeInTheDocument()
    const drawn = observer.takeRecords().flatMap(record => [...record.addedNodes]) as Element[]
    observer.disconnect()
    expect(drawn.length).toBeGreaterThan(0)
    expect(drawn.filter(node => node.querySelector?.('input[type="password"]'))).toEqual([])
    expect(accountDb.name).toBe('app-gimnasio:cuenta-ana')
    cleanup()
    await settle()
    accountDb.close()
  })

  test.each(['no_access', 'offline', 'server_error'])('with %s, Today shows the routine and lets you start', async problem => {
    await guestData()
    await markConnected(db)
    await repos.meta.set('syncProblem', problem)
    const { user } = renderApp('/', ana)
    expect(await screen.findByRole('heading', { name: 'Mía' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Contraseña')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Empezar lunes' }))
    await waitFor(() => expect(screen.getByTestId('location').textContent).toMatch(/^\/dia\//))
  })
})

describe('the form', () => {
  test('username, password, "Entrar", "¿Olvidaste la contraseña?" and how to create an account', async () => {
    const view = renderSignIn()
    expect(screen.getByRole('heading', { name: 'Gimnasio' })).toBeInTheDocument()
    expect(screen.getByText('Para crear una cuenta necesitás un link de invitación.')).toBeInTheDocument()
    const username = screen.getByLabelText('Usuario')
    expect(username).toHaveAttribute('name', 'username')
    expect(username).toHaveAttribute('autocomplete', 'username')
    expect(username).toHaveAttribute('autocapitalize', 'none')
    const password = screen.getByLabelText('Contraseña')
    expect(password).toHaveAttribute('type', 'password')
    expect(password).toHaveAttribute('name', 'password')
    expect(password).toHaveAttribute('autocomplete', 'current-password')
    expect(signIn()).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Salir' })).not.toBeInTheDocument()
    expect(screen.queryByText('Pedile un link a quien te invitó.')).not.toBeInTheDocument()
    await view.user.click(screen.getByRole('button', { name: '¿Olvidaste la contraseña?' }))
    expect(screen.getByRole('status')).toHaveTextContent('Pedile un link a quien te invitó.')
  })

  test('signing in without previous data: it asks for the reload and the form stays still', async () => {
    const view = renderSignIn()
    await enterAs(view)
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    await settle()
    expect(activeAccount()?.id).toBe(ana.id)
    expect(screen.getByLabelText('Usuario')).toBeDisabled()
    expect(screen.getByLabelText('Contraseña')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Entrando…' })).toBeDisabled()
  })

  test('the password is cleared from the form on signing in or if it fails', async () => {
    const view = renderSignIn()
    await enterAs(view, 'otra clave mal')
    expect(await screen.findByRole('alert')).toHaveTextContent('Usuario o contraseña incorrectos.')
    expect(screen.getByLabelText('Contraseña')).toHaveValue('')
    expect(screen.getByLabelText('Usuario')).toHaveValue('ana')
    await view.user.type(screen.getByLabelText('Contraseña'), PASSWORD)
    await view.user.click(signIn())
    await waitFor(() => expect(reload).toHaveBeenCalled())
    expect(screen.getByLabelText('Contraseña')).toHaveValue('')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('offline it says so', async () => {
    device.online = false
    await enterAs(renderSignIn())
    expect(await screen.findByRole('alert')).toHaveTextContent('Sin conexión. Entrá cuando tengas señal.')
  })

  test('two taps in a row on "Entrar" make a single request', async () => {
    const view = renderSignIn()
    await fillLogin(view)
    const form = signIn().closest('form')!
    act(() => {
      fireEvent.submit(form)
      fireEvent.submit(form)
    })
    await waitFor(() => expect(reload).toHaveBeenCalled())
    await settle()
    expect(paths()).toEqual(['/api/login'])
  })

  test('with a database that cannot be read, the form works and gives the error', async () => {
    // a closed database is no use for testing: `liveQuery` swallows that error
    const filter = vi.spyOn(db.sessions, 'filter').mockImplementation(() => {
      throw new Error('ilegible')
    })
    const view = renderSignIn()
    await settle()
    expect(filter).toHaveBeenCalled()
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
    await enterAs(view)
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo entrar. Probá de nuevo.')
    expect(activeAccount()).toBeUndefined()
  })
})

describe('an open workout without an account', () => {
  const group = () => screen.findByRole('region', { name: 'Entrenamiento sin terminar' })
  const rest = async () => [await repos.meta.get('restEndAt'), await repos.meta.get('restFor')]
  /** There is no notice anymore and "Entrar" gets enabled. */
  async function canEnter(view: View) {
    await waitFor(() => expect(screen.queryByText(LEFT_OPEN)).not.toBeInTheDocument())
    await fillLogin(view)
    expect(signIn()).toBeEnabled()
    expect(await rest()).toEqual([undefined, undefined])
  }

  test('does not let you sign in and says why, although you can type', async () => {
    await openSession()
    const view = renderSignIn()
    expect(await screen.findByText(OPEN)).toBeInTheDocument()
    await fillLogin(view)
    expect(screen.getByLabelText('Contraseña')).toHaveValue(PASSWORD)
    expect(signIn()).toBeDisabled()
    expect(signIn()).toHaveAccessibleDescription(/antes de entrar/)
  })

  /** Lets the stretch pass in which a second tap does not count. */
  const later = () => {
    const now = Date.now() + 1000
    vi.spyOn(Date, 'now').mockReturnValue(now)
  }

  test('without sets it can only be discarded', async () => {
    await openSession()
    const view = renderSignIn()
    expect(within(await group()).getByText('Lunes · 0 series')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Terminarlo y guardarlo' })).not.toBeInTheDocument()
    await view.user.click(screen.getByRole('button', { name: 'Descartarlo' }))
    await canEnter(view)
    expect(await db.sessions.count()).toBe(0)
  })

  test('with sets, "Terminarlo y guardarlo" keeps them, with the routine\'s week', async () => {
    const session = await openSession(2)
    await repos.routines.setDuration(session.routineId, 6)
    await repos.routines.setWeek(session.routineId, 2)
    const view = renderSignIn()
    expect(within(await group()).getByText('Lunes · 2 series')).toBeInTheDocument()
    await view.user.click(screen.getByRole('button', { name: 'Terminarlo y guardarlo' }))
    await canEnter(view)
    expect((await db.sessions.get(session.id))?.finishedAt).toBeTruthy()
    expect((await db.sessions.get(session.id))?.week).toBe(2)
    expect(await db.setLogs.count()).toBe(2)
  })

  test('with sets, discarding asks to confirm, saying how many are deleted', async () => {
    await openSession(2)
    const view = renderSignIn()
    await view.user.click(await screen.findByRole('button', { name: 'Descartarlo' }))
    const confirm = screen.getByRole('group', { name: 'Se borran 2 series. No se puede deshacer.' })
    expect(confirm).toHaveFocus()
    await view.user.click(within(confirm).getByRole('button', { name: 'Cancelar' }))
    expect(await db.setLogs.count()).toBe(2)
    expect(screen.getByRole('button', { name: 'Descartarlo' })).toHaveFocus()
    await view.user.click(screen.getByRole('button', { name: 'Descartarlo' }))
    later()
    await view.user.click(screen.getByRole('button', { name: 'Sí, descartarlo' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Gimnasio' })).toHaveFocus())
    await canEnter(view)
    expect([await db.sessions.count(), await db.setLogs.count()]).toEqual([0, 0])
  })

  test.each(['Terminarlo y guardarlo', 'Descartarlo'])('without its day: "%s" works the same', async name => {
    await openSession(1)
    await db.routineDays.clear()
    const view = renderSignIn()
    expect(within(await group()).getByText('1 serie')).toBeInTheDocument()
    await view.user.click(screen.getByRole('button', { name }))
    if (name === 'Descartarlo') {
      later()
      await view.user.click(screen.getByRole('button', { name: 'Sí, descartarlo' }))
    }
    await canEnter(view)
  })

  test('the second tap of a double tap on "Descartarlo" does not confirm', async () => {
    await openSession(2)
    const view = renderSignIn()
    await view.user.click(await screen.findByRole('button', { name: 'Descartarlo' }))
    await view.user.click(screen.getByRole('button', { name: 'Sí, descartarlo' }))
    await settle()
    expect(await db.setLogs.count()).toBe(2)
    expect(screen.getByRole('button', { name: 'Sí, descartarlo' })).toBeEnabled()
  })

  test('two taps in a row make a single action', async () => {
    await openSession(1)
    const finish = vi.spyOn(repos.sessions, 'finish')
    renderSignIn()
    const button = await screen.findByRole('button', { name: 'Terminarlo y guardarlo' })
    act(() => {
      fireEvent.click(button)
      fireEvent.click(button)
    })
    await waitFor(() => expect(screen.queryByText(LEFT_OPEN)).not.toBeInTheDocument())
    expect(finish).toHaveBeenCalledTimes(1)
  })

  test('if it fails it says so and lets you retry', async () => {
    await openSession(1)
    vi.spyOn(repos.sessions, 'finish').mockRejectedValueOnce(new Error('no'))
    const view = renderSignIn()
    const button = await screen.findByRole('button', { name: 'Terminarlo y guardarlo' })
    await view.user.click(button)
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo. Probá de nuevo.')
    await view.user.click(button)
    await waitFor(() => expect(screen.queryByText(LEFT_OPEN)).not.toBeInTheDocument())
  })
})

describe('the notices', () => {
  const notice = () => screen.queryByRole('region', { name: 'Instalar la app' })

  test('in Safari without data it asks you to install before signing in, and it can be closed', async () => {
    nav.standalone = false
    const view = renderSignIn()
    expect(await screen.findByText(INSTALL)).toBeInTheDocument()
    expect(screen.queryByText(DATA)).not.toBeInTheDocument()
    await view.user.click(screen.getByRole('button', { name: 'Cerrar aviso' }))
    expect(notice()).not.toBeInTheDocument()
  })

  test('in Safari with data, everything goes in the data notice and it cannot be closed', async () => {
    nav.standalone = false
    await guestData()
    renderSignIn()
    expect(await screen.findByText(DATA)).toBeInTheDocument()
    expect(screen.getByText(SAFARI_DATA)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /respaldo|Preparando/ })).toBeInTheDocument()
    expect(notice()).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cerrar aviso' })).not.toBeInTheDocument()
  })

  test('in Safari with an open workout it neither asks for nor offers a backup', async () => {
    nav.standalone = false
    await openSession()
    renderSignIn()
    expect(await screen.findByText(DATA)).toBeInTheDocument()
    expect(screen.queryByText(SAFARI_DATA)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /respaldo|Preparando/ })).not.toBeInTheDocument()
    expect(notice()).not.toBeInTheDocument()
  })

  test('outside Safari: with data only the data notice; without data, none', async () => {
    renderSignIn()
    await settle()
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
    await act(async () => void (await guestData()))
    expect(await screen.findByText(DATA)).toBeInTheDocument()
    expect(screen.queryByText(SAFARI_DATA)).not.toBeInTheDocument()
    expect(notice()).not.toBeInTheDocument()
  })

  test('"Bajar un respaldo" shares the file built beforehand', async () => {
    await guestData()
    vi.mocked(shareOrDownload).mockResolvedValueOnce('downloaded')
    const view = renderSignIn()
    const button = await screen.findByRole('button', { name: 'Bajar un respaldo' })
    await view.user.click(button)
    expect(await screen.findByText(/Se descargó el respaldo/)).toBeInTheDocument()
    expect(vi.mocked(shareOrDownload).mock.calls[0][0].name).toMatch(/\.json$/)
  })

  test('if the backup fails it says so', async () => {
    await guestData()
    vi.mocked(shareOrDownload).mockRejectedValueOnce(new Error('no'))
    const view = renderSignIn()
    await view.user.click(await screen.findByRole('button', { name: 'Bajar un respaldo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo hacer el respaldo. Probá de nuevo.')
  })
})

describe('a new version waiting', () => {
  /** `apply` counts the times a version is told to activate. */
  const applier = () => {
    sw = fakeServiceWorker()
    return vi.fn()
  }
  const newVersion = (apply: ReturnType<typeof vi.fn>) => act(async () => {
    sw!.registration.newVersion().postMessage.mockImplementation(apply)
    await new Promise<void>(resolve => setTimeout(resolve, 30))
  })

  test('the one already waiting is applied on opening', async () => {
    const apply = applier()
    await newVersion(apply)
    renderSignIn()
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1))
    expect(apply).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
  })

  test('it is applied if it arrives after mounting', async () => {
    const apply = applier()
    renderSignIn()
    await settle()
    expect(apply).not.toHaveBeenCalled()
    await newVersion(apply)
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1))
  })

  test('not with an open workout; on discarding it, yes', async () => {
    const apply = applier()
    await openSession()
    await newVersion(apply)
    const view = renderSignIn()
    const discard = await screen.findByRole('button', { name: 'Descartarlo' })
    await settle()
    expect(apply).not.toHaveBeenCalled()
    await view.user.click(discard)
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1))
  })

  test.each(['Usuario', 'Contraseña'])('not if something was already typed in %s', async field => {
    const apply = applier()
    const view = renderSignIn()
    await view.user.type(screen.getByLabelText(field), 'a')
    await newVersion(apply)
    await settle()
    expect(apply).not.toHaveBeenCalled()
  })

  test('not while a backup is being shared, nor afterwards', async () => {
    const apply = applier()
    await repos.routines.importDraft(sampleDraft(), 'Vieja')
    let shared!: (outcome: 'downloaded') => void
    vi.mocked(shareOrDownload).mockReturnValueOnce(new Promise(resolve => { shared = resolve }))
    const view = renderSignIn()
    await view.user.click(await screen.findByRole('button', { name: 'Bajar un respaldo' }))
    await newVersion(apply)
    expect(apply).not.toHaveBeenCalled()
    await act(async () => shared('downloaded'))
    expect(await screen.findByText(/Se descargó el respaldo/)).toBeInTheDocument()
    await settle()
    expect(apply).not.toHaveBeenCalled()
  })

  test.each([true, false])('not while the database is being read, and afterwards only if nothing was typed (typed: %s)', async types => {
    nav.standalone = false
    const apply = applier()
    await newVersion(apply)
    let release!: (count: number) => void
    const held = new Promise<number>(resolve => { release = resolve })
    const count = vi.spyOn(db.routines, 'count').mockReturnValue(held as ReturnType<typeof db.routines.count>)
    const view = renderSignIn()
    await settle()
    expect(count).toHaveBeenCalled()
    expect(apply).not.toHaveBeenCalled()
    if (types) await view.user.type(screen.getByLabelText('Usuario'), 'a')
    release(0)
    // the install notice shows that the database has already been read
    await screen.findByText(INSTALL)
    await settle()
    expect(apply).toHaveBeenCalledTimes(types ? 0 : 1)
  })

  test('not with the question open; after "Cancelar", yes', async () => {
    const apply = applier()
    await guestData()
    const view = renderSignIn()
    await enterAs(view)
    await question()
    await newVersion(apply)
    await settle()
    expect(apply).not.toHaveBeenCalled()
    await view.user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.getByRole('heading', { name: 'Gimnasio' })).toHaveFocus()
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1))
    await released()
  })
})

describe('the question', () => {
  test('the question shows the counts and has no option selected', async () => {
    await guestData(2)
    await enterAs(renderSignIn())
    const group = await question()
    expect(within(group).getByText('En este teléfono hay 1 rutina y 2 sesiones sin cuenta.')).toBeInTheDocument()
    expect(group).toHaveFocus()
    const yes = within(group).getByRole('button', { name: 'Sí, sumarlas a mi cuenta' })
    const no = within(group).getByRole('button', { name: 'No, dejarlas aparte' })
    expect(yes.className).toBe(no.className)
    expect(screen.queryByLabelText('Contraseña')).not.toBeInTheDocument()
    expect(screen.queryByText(DATA)).not.toBeInTheDocument()
  })

  test.each([
    [{ routines: 1, sessions: 0 }, 'En este teléfono hay 1 rutina sin cuenta.'],
    [{ routines: 0, sessions: 1 }, 'En este teléfono hay 1 sesión sin cuenta.'],
    [{ routines: 0, sessions: 0 }, 'En este teléfono hay 2 series sin cuenta.'],
  ])('omits what is at zero (%o)', async (has, text) => {
    const now = new Date().toISOString()
    const stamps = { createdAt: now, updatedAt: now }
    if (has.routines) await db.routines.add({ ...stamps, id: 'r', name: 'R', formatVersion: 1, isActive: true })
    if (has.sessions) await db.sessions.add({ ...stamps, id: 's', routineId: 'r', dayId: 'd', startedAt: now, finishedAt: now, overrides: { swaps: {}, joins: [] } })
    if (!has.routines && !has.sessions) {
      const log = { ...stamps, sessionId: 's', itemId: 'i', exerciseName: 'Remo', exerciseKey: 'remo', setNumber: 1, doneAt: now }
      await db.setLogs.bulkAdd([{ ...log, id: 'l1' }, { ...log, id: 'l2', setNumber: 2 }])
    }
    await enterAs(renderSignIn())
    expect(await screen.findByText(text)).toBeInTheDocument()
  })

  test.each(['Sí, sumarlas a mi cuenta', 'No, dejarlas aparte'])('answering "%s" signs in and keeps the question still until the reload', async name => {
    await guestData()
    const view = renderSignIn()
    await enterAs(view)
    await view.user.click(await screen.findByRole('button', { name }))
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    await settle()
    expect(screen.getByRole('button', { name })).toBeDisabled()
    expect(await repos.routines.list()).toHaveLength(name.startsWith('Sí') ? 0 : 1)
  })

  test('with the question open, what fails with `asking` leaves the question and it can be answered again', async () => {
    await guestData()
    const view = renderSignIn()
    await enterAs(view)
    const group = await question()
    const tree = (await repos.routines.getActiveTree())!
    const session = await repos.sessions.start(tree.routine.id, tree.days[0].id)
    // the notice appears above the question, which is still open
    const warning = await screen.findByRole('region', { name: 'Entrenamiento sin terminar' })
    expect(warning.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await view.user.click(screen.getByRole('button', { name: 'Sí, sumarlas a mi cuenta' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(OPEN)
    expect(await questionOpen()).toBe(true)
    await repos.sessions.finish(session.id, {})
    await view.user.click(screen.getByRole('button', { name: 'Sí, sumarlas a mi cuenta' }))
    await waitFor(() => expect(reload).toHaveBeenCalled())
  })

  test('if it fails without `asking`, goes back to the form with the error', async () => {
    await guestData()
    const view = renderSignIn()
    await enterAs(view)
    await question()
    setActiveAccount(ana) // another tab signed in meanwhile
    await view.user.click(screen.getByRole('button', { name: 'Sí, sumarlas a mi cuenta' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('La cuenta cambió en otra pestaña. Recargá la app.')
    expect(screen.getByLabelText('Contraseña')).toHaveValue('')
    expect(screen.queryByRole('button', { name: 'Sí, sumarlas a mi cuenta' })).not.toBeInTheDocument()
    await released()
  })

  test.each(['sale bien', 'falla'])(
    '"Cancelar" returns right away; another account waits for the previous sign-out (%s) and takes no data',
    async outcome => {
      await guestData()
      const beto = cloud.add('beto', PASSWORD)
      let release!: () => void
      device.beforeServer = path => path === '/api/logout'
        ? new Promise<void>((resolve, reject) => { release = outcome === 'falla' ? () => reject(new ApiError('offline')) : resolve })
        : undefined
      const view = renderSignIn()
      await enterAs(view)
      await question()
      await view.user.click(screen.getByRole('button', { name: 'Cancelar' }))
      // the sign-out is still on its way and the form is already there, empty
      expect(screen.getByLabelText('Usuario')).toHaveValue('')
      expect(screen.getByLabelText('Contraseña')).toHaveValue('')
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      await waitFor(() => expect(release).toBeDefined())

      await enterAs(view, PASSWORD, 'beto')
      await settle()
      expect(screen.getByRole('button', { name: 'Entrando…' })).toBeDisabled()
      expect(paths()).toEqual(['/api/login', '/api/logout'])
      release()

      await view.user.click(within(await question()).getByRole('button', { name: 'No, dejarlas aparte' }))
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
      expect(activeAccount()?.id).toBe(beto.id)
      expect(await repos.routines.list()).toHaveLength(1)
      const theirs = new GymDb(dbNameFor(beto))
      expect(await theirs.routines.count()).toBe(0)
      theirs.close()
    },
  )

  test('leaving the screen with the question open cancels it', async () => {
    await guestData()
    const view = renderSignIn()
    await enterAs(view)
    await question()
    expect(await questionOpen()).toBe(true)
    view.unmount()
    await released()
    await waitFor(() => expect(paths()).toEqual(['/api/login', '/api/logout']))
  })

  test('the StrictMode double mount does not cancel a just opened question', async () => {
    await guestData()
    const view = renderSignIn({ strict: true })
    await enterAs(view)
    await question()
    await settle()
    expect(await questionOpen()).toBe(true)
    expect(paths()).toEqual(['/api/login'])
  })

  /** Takes the accounts' turn, so the response stays in progress until it is released. */
  async function holdTurn() {
    let release!: () => void
    const done = inTurn(() => new Promise<void>(resolve => { release = resolve }), () => undefined)
    await waitFor(() => expect(release).toBeDefined())
    return async () => {
      release()
      await done
    }
  }

  async function leaveWhileAnswering(beforeRelease?: () => Promise<unknown>) {
    await guestData()
    const view = renderSignIn()
    await enterAs(view)
    await question()
    const release = await holdTurn()
    await view.user.click(screen.getByRole('button', { name: 'Sí, sumarlas a mi cuenta' }))
    view.unmount()
    await beforeRelease?.()
    await release()
  }

  test('leaving while answering: if it goes well, cancels nothing', async () => {
    await leaveWhileAnswering()
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    await released()
    await settle()
    expect(activeAccount()?.id).toBe(ana.id)
    expect(paths()).toEqual(['/api/login'])
  })

  test('leaving while answering: if the question is still open, it is released', async () => {
    await leaveWhileAnswering(async () => {
      const tree = (await repos.routines.getActiveTree())!
      await repos.sessions.start(tree.routine.id, tree.days[0].id)
    })
    await waitFor(() => expect(paths()).toEqual(['/api/login', '/api/logout']))
    await released()
    expect(activeAccount()).toBeUndefined()
    expect(reload).not.toHaveBeenCalled()
  })

  test('leaving while the server replies: when the question arrives, it cancels itself', async () => {
    await guestData()
    let release!: () => void
    device.beforeServer = path => (path === '/api/login' ? new Promise<void>(resolve => { release = resolve }) : undefined)
    const view = renderSignIn()
    await enterAs(view)
    await waitFor(() => expect(release).toBeDefined())
    view.unmount()
    release()
    await waitFor(() => expect(paths()).toEqual(['/api/login', '/api/logout']))
    await released()
  })
})

describe('the copy from before adding the data', () => {
  const COPY = 'Bajar la copia de antes de sumar los datos'

  test('if one was left in the space without an account, it can be downloaded', async () => {
    await db.snapshots.put({ id: 'antes-de-la-nube', createdAt: '2026-12-20T12:00:00.000Z', json: '{"a":1}' })
    const view = renderSignIn()
    await view.user.click(await screen.findByRole('button', { name: COPY }))
    expect(vi.mocked(shareOrDownload).mock.calls[0][0].name).toBe('respaldo-antes-de-sumar-2026-12-20.json')
  })

  test('without a copy, or if it cannot be read, it does not appear and the form carries on', async () => {
    vi.spyOn(db.snapshots, 'toArray').mockRejectedValue(new Error('no se puede leer'))
    renderSignIn()
    await settle()
    expect(screen.queryByRole('button', { name: COPY })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Usuario')).toBeEnabled()
  })
})
