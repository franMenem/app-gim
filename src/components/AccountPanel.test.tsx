import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import Dexie from 'dexie'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { AccountPanel } from './AccountPanel'
import { activeAccount, dbNameFor, setActiveAccount, type Account } from '../data/accounts/device'
import { createFakeCloud, type FakeCloud, type FakeDevice } from '../data/accounts/fakeCloud'
import { inTurn, questionOpen } from '../data/accounts/turn'
import { CloudProvider } from '../data/CloudProvider'
import { db } from '../data/db'
import { markConnected } from '../data/sync/cloud'
import { sampleDraft } from '../data/testFixtures'
import { shareOrDownload } from '../lib/share'
import { installFakeLocks } from '../test/fakeLocks'
import { renderScreen, repos, resetDb } from '../test/renderScreen'

vi.mock('../lib/share', () => ({ shareOrDownload: vi.fn(async () => 'shared') }))

const PASSWORD = 'una clave larga'
const INVITE = 'Entrá con tu cuenta para guardar tu historial y verlo en todos tus dispositivos.'
const EXPIRED = 'Poné tu contraseña para seguir sincronizando.'
const RECREATED = 'Tu cuenta se creó de nuevo. ¿Sumarle lo que hay en este teléfono?'
const BACKUP_FIRST = 'Antes de salir, hacé un respaldo: si tu cuenta se creó de nuevo, lo que hay acá no se va a poder sumar después.'
const COPY = 'Bajar la copia de antes de sumar los datos'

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
})
afterEach(async () => {
  cleanup()
  await settle()
  uninstall()
  vi.restoreAllMocks()
  for (const name of await Dexie.getDatabaseNames()) if (name !== db.name) await Dexie.delete(name)
})

const settle = () => act(() => new Promise<void>(resolve => setTimeout(resolve, 30)))

/** La pantalla de la página que abrió la base de `account`. */
function renderPanel(account?: Account, { strict = false } = {}) {
  const { accounts, api } = device.page(account?.id)
  const panel = (
    <CloudProvider db={db} api={api} accounts={accounts} account={account} reload={reload}>
      <AccountPanel />
    </CloudProvider>
  )
  return renderScreen('/rutinas', { '/rutinas': strict ? <StrictMode>{panel}</StrictMode> : panel })
}

/** Ana adentro, con la cookie puesta y al día hace `minutes` minutos. */
async function signedIn({ minutes = 0, problem }: { minutes?: number; problem?: string } = {}) {
  await device.page().accounts.login('ana', PASSWORD)
  setActiveAccount(ana)
  await markConnected(db)
  await repos.meta.set('lastSyncAt', new Date(Date.now() - minutes * 60_000).toISOString())
  await repos.meta.set('syncProblem', problem)
  await db.outbox.clear()
  device.requests = []
  return ana
}

const addPending = async (count: number, blocked?: string) => {
  const now = new Date().toISOString()
  for (let i = 0; i < count; i++) {
    const id = `x${i}-${blocked ?? ''}`
    await db.outbox.put({ key: `sessions:${id}`, table: 'sessions', id, op: 'delete', updatedAt: now, queuedAt: now, token: id, ...(blocked ? { blocked } : {}) })
  }
}

/** Una rutina y `sessions` sesiones terminadas sin cuenta. */
async function guestData(sessions = 0) {
  const routine = await repos.routines.importDraft(sampleDraft(), 'Mía')
  const tree = (await repos.routines.getTree(routine.id))!
  for (let i = 0; i < sessions; i++) {
    const session = await repos.sessions.start(routine.id, tree.days[0].id)
    await repos.sessions.finish(session.id, {})
  }
}

async function openSession() {
  await guestData()
  const tree = (await repos.routines.getActiveTree())!
  await repos.sessions.start(tree.routine.id, tree.days[0].id)
}

type View = ReturnType<typeof renderPanel>

async function fillLogin({ user }: View, password = PASSWORD, username = 'ana') {
  await user.type(await screen.findByLabelText('Usuario'), username)
  await user.type(screen.getByLabelText('Contraseña'), password)
}
async function enterAs(view: View, password = PASSWORD) {
  await fillLogin(view, password)
  await view.user.click(screen.getByRole('button', { name: 'Entrar' }))
}
async function reenterWith({ user }: View, password = PASSWORD) {
  await user.type(await screen.findByLabelText('Contraseña'), password)
  await user.click(screen.getByRole('button', { name: 'Entrar' }))
}

const paths = () => device.requests.map(r => r.path)
const released = () => waitFor(async () => expect(await questionOpen()).toBe(false))

describe('sin cuenta', () => {
  test('sin cuenta: usuario, contraseña, Entrar y ¿La olvidaste?', async () => {
    const view = renderPanel()
    expect(await screen.findByRole('heading', { name: 'Cuenta' })).toBeInTheDocument()
    expect(screen.getByText(INVITE)).toBeInTheDocument()
    const username = screen.getByLabelText('Usuario')
    expect(username).toHaveAttribute('name', 'username')
    expect(username).toHaveAttribute('autocomplete', 'username')
    expect(username).toHaveAttribute('autocapitalize', 'none')
    const password = screen.getByLabelText('Contraseña')
    expect(password).toHaveAttribute('type', 'password')
    expect(password).toHaveAttribute('name', 'password')
    expect(password).toHaveAttribute('autocomplete', 'current-password')
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Salir' })).not.toBeInTheDocument()
    expect(screen.queryByText('Pedile un link a quien te invitó.')).not.toBeInTheDocument()
    await view.user.click(screen.getByRole('button', { name: '¿La olvidaste?' }))
    expect(screen.getByRole('status')).toHaveTextContent('Pedile un link a quien te invitó.')
  })

  test('entrar sin datos previos: pide la recarga y el formulario queda quieto', async () => {
    const view = renderPanel()
    await enterAs(view)
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    await settle()
    expect(activeAccount()?.id).toBe(ana.id)
    expect(screen.getByLabelText('Usuario')).toBeDisabled()
    expect(screen.getByLabelText('Contraseña')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Entrando…' })).toBeDisabled()
  })

  test('la contraseña se borra del formulario al entrar o si falla', async () => {
    const view = renderPanel()
    await enterAs(view, 'otra clave mal')
    expect(await screen.findByRole('alert')).toHaveTextContent('Usuario o contraseña incorrectos.')
    expect(screen.getByLabelText('Contraseña')).toHaveValue('')
    expect(screen.getByLabelText('Usuario')).toHaveValue('ana')
    await view.user.type(screen.getByLabelText('Contraseña'), PASSWORD)
    await view.user.click(screen.getByRole('button', { name: 'Entrar' }))
    await waitFor(() => expect(reload).toHaveBeenCalled())
    expect(screen.getByLabelText('Contraseña')).toHaveValue('')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('sin señal lo dice', async () => {
    device.online = false
    await enterAs(renderPanel())
    expect(await screen.findByRole('alert')).toHaveTextContent('Sin conexión. Entrá cuando tengas señal.')
  })

  test('dos toques seguidos en Entrar hacen un solo pedido', async () => {
    const view = renderPanel()
    await fillLogin(view)
    const form = screen.getByRole('button', { name: 'Entrar' }).closest('form')!
    act(() => {
      fireEvent.submit(form)
      fireEvent.submit(form)
    })
    await waitFor(() => expect(reload).toHaveBeenCalled())
    await settle()
    expect(paths()).toEqual(['/api/login'])
  })

  test('con sesión abierta no deja entrar ni salir y dice por qué', async () => {
    await openSession()
    const view = renderPanel()
    expect(await screen.findByText('Terminá o descartá el entrenamiento antes de entrar.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver a la sesión' })).toBeInTheDocument()
    await fillLogin(view)
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Entrar' })).toHaveAccessibleDescription(/antes de entrar/)
    view.unmount()

    await signedIn()
    renderPanel(ana)
    expect(await screen.findByText('Terminá o descartá el entrenamiento antes de salir.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Salir' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Salir' })).toHaveAccessibleDescription(/antes de salir/)
  })
})

describe('la pregunta', () => {
  const question = () => screen.findByRole('group', { name: /¿Son tuyas\?/ })

  test('la pregunta muestra las cantidades y no tiene opción elegida', async () => {
    await guestData(2)
    await enterAs(renderPanel())
    const group = await question()
    expect(within(group).getByText('En este teléfono hay 1 rutina y 2 sesiones sin cuenta.')).toBeInTheDocument()
    expect(group).toHaveFocus()
    const yes = within(group).getByRole('button', { name: 'Sí, sumarlas a mi cuenta' })
    const no = within(group).getByRole('button', { name: 'No, dejarlas aparte' })
    expect(yes.className).toBe(no.className)
    expect(screen.queryByLabelText('Contraseña')).not.toBeInTheDocument()
  })

  test.each([
    [{ routines: 1, sessions: 0 }, 'En este teléfono hay 1 rutina sin cuenta.'],
    [{ routines: 0, sessions: 1 }, 'En este teléfono hay 1 sesión sin cuenta.'],
    [{ routines: 0, sessions: 0 }, 'En este teléfono hay 2 series sin cuenta.'],
  ])('omite lo que está en cero (%o)', async (has, text) => {
    const now = new Date().toISOString()
    const stamps = { createdAt: now, updatedAt: now }
    if (has.routines) await db.routines.add({ ...stamps, id: 'r', name: 'R', formatVersion: 1, isActive: true })
    if (has.sessions) await db.sessions.add({ ...stamps, id: 's', routineId: 'r', dayId: 'd', startedAt: now, finishedAt: now, overrides: { swaps: {}, joins: [] } })
    if (!has.routines && !has.sessions) {
      const log = { ...stamps, sessionId: 's', itemId: 'i', exerciseName: 'Remo', exerciseKey: 'remo', setNumber: 1, doneAt: now }
      await db.setLogs.bulkAdd([{ ...log, id: 'l1' }, { ...log, id: 'l2', setNumber: 2 }])
    }
    await enterAs(renderPanel())
    expect(await screen.findByText(text)).toBeInTheDocument()
  })

  test.each(['Sí, sumarlas a mi cuenta', 'No, dejarlas aparte'])('contestar "%s" entra y deja la pregunta quieta hasta la recarga', async name => {
    await guestData()
    const view = renderPanel()
    await enterAs(view)
    await view.user.click(await screen.findByRole('button', { name }))
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    await settle()
    expect(screen.getByRole('button', { name })).toBeDisabled()
    expect(await repos.routines.list()).toHaveLength(name.startsWith('Sí') ? 0 : 1)
  })

  test('con la pregunta abierta, lo que falla con `asking` deja la pregunta y se puede volver a contestar', async () => {
    await guestData()
    const view = renderPanel()
    await enterAs(view)
    await question()
    const tree = (await repos.routines.getActiveTree())!
    const session = await repos.sessions.start(tree.routine.id, tree.days[0].id)
    await view.user.click(screen.getByRole('button', { name: 'Sí, sumarlas a mi cuenta' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Terminá o descartá el entrenamiento antes de entrar.')
    expect(await questionOpen()).toBe(true)
    await repos.sessions.finish(session.id, {})
    await view.user.click(screen.getByRole('button', { name: 'Sí, sumarlas a mi cuenta' }))
    await waitFor(() => expect(reload).toHaveBeenCalled())
  })

  test('si falla sin `asking`, vuelve al formulario con el error', async () => {
    await guestData()
    const view = renderPanel()
    await enterAs(view)
    await question()
    setActiveAccount(ana) // otra pestaña entró mientras tanto
    await view.user.click(screen.getByRole('button', { name: 'Sí, sumarlas a mi cuenta' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('La cuenta cambió en otra pestaña. Recargá la app.')
    expect(screen.getByLabelText('Contraseña')).toHaveValue('')
    expect(screen.queryByRole('button', { name: 'Sí, sumarlas a mi cuenta' })).not.toBeInTheDocument()
    await released()
  })

  test('irse de la pantalla con la pregunta abierta la cancela', async () => {
    await guestData()
    const view = renderPanel()
    await enterAs(view)
    await question()
    expect(await questionOpen()).toBe(true)
    view.unmount()
    await released()
    await waitFor(() => expect(paths()).toEqual(['/api/login', '/api/logout']))
  })

  test('el doble montaje de StrictMode no cancela una pregunta recién abierta', async () => {
    await guestData()
    const view = renderPanel(undefined, { strict: true })
    await enterAs(view)
    await question()
    await settle()
    expect(await questionOpen()).toBe(true)
    expect(paths()).toEqual(['/api/login'])
  })

  /** Toma el turno de las cuentas, así la respuesta queda en curso hasta soltarlo. */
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
    const view = renderPanel()
    await enterAs(view)
    await question()
    const release = await holdTurn()
    await view.user.click(screen.getByRole('button', { name: 'Sí, sumarlas a mi cuenta' }))
    view.unmount()
    await beforeRelease?.()
    await release()
  }

  test('irse mientras se contesta: si sale bien, no cancela nada', async () => {
    await leaveWhileAnswering()
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    await released()
    await settle()
    expect(activeAccount()?.id).toBe(ana.id)
    expect(paths()).toEqual(['/api/login'])
  })

  test('irse mientras se contesta: si la pregunta sigue abierta, se suelta', async () => {
    await leaveWhileAnswering(async () => {
      const tree = (await repos.routines.getActiveTree())!
      await repos.sessions.start(tree.routine.id, tree.days[0].id)
    })
    await waitFor(() => expect(paths()).toEqual(['/api/login', '/api/logout']))
    await released()
    expect(activeAccount()).toBeUndefined()
    expect(reload).not.toHaveBeenCalled()
  })

  test('irse mientras el servidor contesta: cuando llega la pregunta, se cancela sola', async () => {
    await guestData()
    let release!: () => void
    device.beforeServer = path => (path === '/api/login' ? new Promise<void>(resolve => { release = resolve }) : undefined)
    const view = renderPanel()
    await enterAs(view)
    await waitFor(() => expect(release).toBeDefined())
    view.unmount()
    release()
    await waitFor(() => expect(paths()).toEqual(['/api/login', '/api/logout']))
    await released()
  })
})

describe('adentro', () => {
  test('adentro: usuario, estado de sincronización, Sincronizar ahora, Cambiar contraseña y Salir', async () => {
    await signedIn({ minutes: 5 })
    const { user } = renderPanel(ana)
    expect(await screen.findByText('Guardado')).toBeInTheDocument()
    expect(screen.getByText('ana')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cambiar contraseña' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Salir' })).toBeEnabled()
    expect(screen.queryByLabelText('Contraseña')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Sincronizar ahora' }))
    await waitFor(() => expect(paths()).toEqual(['/api/sync']))
    expect(await screen.findByText('Guardado')).toBeInTheDocument()
  })

  test.each([
    ['offline', 'Sin conexión. Se sube solo cuando vuelva.'],
    ['server_error', 'El servidor no respondió. Se reintenta solo.'],
    ['update_required', 'Hay una versión nueva de la app. Cerrala y volvé a abrirla para sincronizar.'],
  ])('el problema %s muestra su texto', async (problem, text) => {
    await signedIn({ problem })
    renderPanel(ana)
    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(screen.queryByText('Guardado')).not.toBeInTheDocument()
  })

  test('con pendientes y con cambios que no se pudieron subir', async () => {
    await signedIn()
    await addPending(1)
    await addPending(2, 'campo inválido')
    renderPanel(ana)
    expect(await screen.findByText('1 cambio sin subir')).toBeInTheDocument()
    expect(screen.queryByText('Guardado')).not.toBeInTheDocument()
    expect(screen.getByText('2 cambios no se pudieron subir. Hacé un respaldo y avisá.')).toBeInTheDocument()
  })

  test('"Sincronizar ahora" vuelve a intentar lo que no se había podido subir', async () => {
    await signedIn()
    await addPending(1, 'campo inválido')
    const { user } = renderPanel(ana)
    await user.click(await screen.findByRole('button', { name: 'Sincronizar ahora' }))
    await waitFor(async () => expect(await db.outbox.count()).toBe(0))
  })

  test('mientras sincroniza lo dice y no deja pedir otra', async () => {
    await signedIn()
    let release!: () => void
    device.beforeServer = () => new Promise<void>(resolve => { release = resolve })
    const { user } = renderPanel(ana)
    await user.click(await screen.findByRole('button', { name: 'Sincronizar ahora' }))
    expect(await screen.findByRole('button', { name: 'Sincronizando…' })).toBeDisabled()
    await waitFor(() => expect(release).toBeDefined())
    release()
    expect(await screen.findByRole('button', { name: 'Sincronizar ahora' })).toBeEnabled()
  })

  test('salir con 3 cambios sin subir avisa "3 cambios sin subir" antes de confirmar', async () => {
    await signedIn()
    await addPending(2)
    await addPending(1, 'campo inválido')
    const { user } = renderPanel(ana)
    await screen.findByText('2 cambios sin subir')
    await user.click(screen.getByRole('button', { name: 'Salir' }))
    const group = screen.getByRole('group', { name: /3 cambios sin subir/ })
    expect(group).toHaveFocus()
    expect(screen.queryByText(BACKUP_FIRST)).not.toBeInTheDocument()
    await user.click(within(group).getByRole('button', { name: 'Cancelar' }))
    expect(activeAccount()?.id).toBe(ana.id)

    await user.click(screen.getByRole('button', { name: 'Salir' }))
    await user.click(screen.getByRole('button', { name: 'Sí, salir' }))
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    await settle()
    expect(activeAccount()).toBeUndefined()
    expect(screen.getByRole('button', { name: 'Saliendo…' })).toBeDisabled()
    expect(screen.queryByLabelText('Usuario')).not.toBeInTheDocument()
  })

  test('cambiar contraseña pide la actual y la nueva, y muestra el texto del servidor si no sirve', async () => {
    await signedIn()
    const { user } = renderPanel(ana)
    await user.click(await screen.findByRole('button', { name: 'Cambiar contraseña' }))
    const current = screen.getByLabelText('Contraseña actual')
    const next = screen.getByLabelText('Contraseña nueva')
    expect(current).toHaveAttribute('autocomplete', 'current-password')
    expect(current).toHaveFocus()
    expect(current).toHaveAttribute('name', 'password')
    expect(next).toHaveAttribute('name', 'new-password')
    expect(next).toHaveAttribute('autocomplete', 'new-password')
    await user.type(current, PASSWORD)
    await user.type(next, 'corta')
    await user.click(screen.getByRole('button', { name: 'Guardar contraseña' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('La contraseña tiene que tener 10 caracteres o más.')
    expect(current).toHaveValue('')
    expect(next).toHaveValue('')

    await user.type(current, PASSWORD)
    await user.type(next, 'otra clave bien larga')
    await user.click(screen.getByRole('button', { name: 'Guardar contraseña' }))
    expect(await screen.findByText('Listo: cambiaste la contraseña.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Contraseña nueva')).not.toBeInTheDocument()
    expect(cloud.account(ana.id).password).toBe('otra clave bien larga')
  })

  test('"Sincronizar ahora" limpia el error que había quedado', async () => {
    await signedIn()
    const { user } = renderPanel(ana)
    await user.click(await screen.findByRole('button', { name: 'Cambiar contraseña' }))
    await user.type(screen.getByLabelText('Contraseña actual'), PASSWORD)
    await user.type(screen.getByLabelText('Contraseña nueva'), 'corta')
    await user.click(screen.getByRole('button', { name: 'Guardar contraseña' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Sincronizar ahora' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await waitFor(() => expect(paths()).toEqual(['/api/password', '/api/sync']))
    await settle()
  })

  test('cancelar el cambio de contraseña no pide nada', async () => {
    await signedIn()
    const { user } = renderPanel(ana)
    await user.click(await screen.findByRole('button', { name: 'Cambiar contraseña' }))
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByLabelText('Contraseña nueva')).not.toBeInTheDocument()
    expect(paths()).toEqual([])
  })
})

describe('acceso vencido', () => {
  test('acceso vencido: usuario fijo; se puede salir', async () => {
    await signedIn({ problem: 'no_access' })
    await addPending(1)
    const { user } = renderPanel(ana)
    expect(await screen.findByText(EXPIRED)).toBeInTheDocument()
    const username = screen.getByLabelText('Usuario')
    expect(username).toHaveValue('ana')
    expect(username).toHaveAttribute('readonly')
    expect(screen.getByLabelText('Contraseña')).toHaveAttribute('autocomplete', 'current-password')
    expect(screen.queryByRole('button', { name: 'Sincronizar ahora' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cambiar contraseña' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Salir' }))
    const group = screen.getByRole('group', { name: /1 cambio sin subir/ })
    expect(within(group).getByText(BACKUP_FIRST)).toBeInTheDocument()
    await user.click(within(group).getByRole('button', { name: 'Sí, salir' }))
    await waitFor(() => expect(reload).toHaveBeenCalled())
    expect(activeAccount()).toBeUndefined()
  })

  test('volver a poner la contraseña, también con sesión abierta: el estado se actualiza solo', async () => {
    await openSession()
    await signedIn({ problem: 'no_access' })
    const view = renderPanel(ana)
    await screen.findByText('Terminá o descartá el entrenamiento antes de salir.')
    await reenterWith(view)
    expect(await screen.findByRole('button', { name: 'Sincronizar ahora' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Contraseña')).not.toBeInTheDocument()
    expect(reload).not.toHaveBeenCalled()
  })

  test('una cuenta suspendida muestra lo que dice el servidor y borra la contraseña', async () => {
    await signedIn({ problem: 'no_access' })
    cloud.account(ana.id).disabled = true
    await reenterWith(renderPanel(ana))
    expect(await screen.findByRole('alert')).toHaveTextContent('Esta cuenta está suspendida. Hablá con quien te invitó.')
    expect(screen.getByLabelText('Contraseña')).toHaveValue('')
  })

  test('cuenta recreada: pregunta y respeta el no', async () => {
    await signedIn({ problem: 'no_access' })
    await guestData()
    cloud.recreate(ana.id)
    const view = renderPanel(ana)
    await reenterWith(view)
    const group = await screen.findByRole('group', { name: RECREATED })
    expect(group).toHaveFocus()
    await view.user.click(within(group).getByRole('button', { name: 'No' }))
    expect(await screen.findByLabelText('Contraseña')).toHaveValue('')
    expect(screen.getByText(EXPIRED)).toBeInTheDocument()
    expect(activeAccount()?.id).toBe(ana.id)
    expect(await repos.routines.list()).toHaveLength(1)
    expect(reload).not.toHaveBeenCalled()
    expect(paths()).toEqual(['/api/login', '/api/logout'])
    await released()
  })

  test('cuenta recreada: con "Sí" entra a la nueva', async () => {
    await signedIn({ problem: 'no_access' })
    await guestData()
    const next = cloud.recreate(ana.id)
    const view = renderPanel(ana)
    await reenterWith(view)
    await view.user.click(await screen.findByRole('button', { name: 'Sí' }))
    await waitFor(() => expect(reload).toHaveBeenCalled())
    expect(activeAccount()?.id).toBe(next.id)
    expect(dbNameFor(activeAccount())).toContain(next.id)
  })

  test('la pregunta de cuenta recreada sigue en pantalla aunque cambie el estado de sincronización', async () => {
    await signedIn({ problem: 'no_access' })
    cloud.recreate(ana.id)
    await reenterWith(renderPanel(ana))
    await screen.findByRole('group', { name: RECREATED })
    await act(() => repos.meta.set('syncProblem', 'offline'))
    await settle()
    await act(() => repos.meta.set('syncProblem', undefined))
    await settle()
    expect(screen.getByRole('group', { name: RECREATED })).toBeInTheDocument()
    expect(await questionOpen()).toBe(true)
  })
})

test('ofrece "Bajar la copia de antes de sumar los datos" cuando hay una', async () => {
  const { user } = renderPanel()
  await screen.findByLabelText('Usuario')
  expect(screen.queryByRole('button', { name: COPY })).not.toBeInTheDocument()
  // la pantalla se entera sola de la escritura: va en `act` para que se redibuje adentro
  await act(async () => {
    await db.snapshots.bulkPut([
      { id: 'traspaso:2026-12-27T10:00:00.000Z', createdAt: '2026-12-27T10:00:00.000Z', json: '{"a":2}' },
      { id: 'antes-de-la-nube', createdAt: '2026-12-20T12:00:00.000Z', json: '{"a":1}' },
    ])
    await new Promise<void>(resolve => setTimeout(resolve, 30))
  })
  await user.click(await screen.findByRole('button', { name: COPY }))
  await waitFor(() => expect(shareOrDownload).toHaveBeenCalled())
  const file = vi.mocked(shareOrDownload).mock.calls[0][0]
  expect(file.name).toBe('respaldo-antes-de-sumar-2026-12-27.json')
  expect(await file.text()).toBe('{"a":2}')
})
