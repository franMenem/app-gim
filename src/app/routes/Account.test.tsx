import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import Dexie from 'dexie'
import { act, cleanup, configure, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Account } from './Account'
import { activeAccount, dbNameFor, setActiveAccount, type Account as User } from '../../data/accounts/device'
import { createFakeCloud, type FakeCloud, type FakeDevice } from '../../data/accounts/fakeCloud'
import { questionOpen } from '../../data/accounts/turn'
import { exportBackup } from '../../data/backupService'
import { CloudProvider } from '../../data/CloudProvider'
import { db } from '../../data/db'
import { ApiError } from '../../data/sync/client'
import { markConnected } from '../../data/sync/cloud'
import { syncNow } from '../../data/sync/engine'
import { createFakeServer, type FakeApi, type FakeServer } from '../../data/sync/fakeServer'
import { startScheduler } from '../../data/sync/scheduler'
import { sampleDraft } from '../../data/testFixtures'
import { formatDateTime } from '../../lib/format'
import { shareOrDownload } from '../../lib/share'
import { installFakeLocks } from '../../test/fakeLocks'
import { renderScreen, repos, resetDb, seedRoutine } from '../../test/renderScreen'

vi.mock('../../lib/share', async (original) => ({
  ...(await original<typeof import('../../lib/share')>()),
  shareOrDownload: vi.fn(),
}))
const share = vi.mocked(shareOrDownload)

// with the machine under load, the default one-second wait is not enough; the whole test has to last longer than that
configure({ asyncUtilTimeout: 5000 })
vi.setConfig({ testTimeout: 15_000 })

const PASSWORD = 'una clave larga'
const EXPIRED = 'Poné tu contraseña para seguir sincronizando.'
const RECREATED = 'Tu cuenta se creó de nuevo. ¿Sumarle lo que hay en este teléfono?'
const BACKUP_FIRST = 'Antes de salir, hacé un respaldo: si tu cuenta se creó de nuevo, lo que hay acá no se va a poder sumar después.'
const COPY = 'Bajar la copia de antes de sumar los datos'
const BLOCKED = 'Terminá o descartá el entrenamiento para salir o restaurar un respaldo.'
const NEEDS_SIGNAL = 'Para volver a usar la app vas a tener que entrar, y para eso hace falta señal.'
const SUSPENDED = 'Si tu cuenta está suspendida, no vas a poder volver a entrar.'

let cloud: FakeCloud
let device: FakeDevice
let ana: User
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
  share.mockReset()
})
afterEach(async () => {
  cleanup()
  await settle()
  uninstall()
  vi.restoreAllMocks()
  for (const name of await Dexie.getDatabaseNames()) if (name !== db.name) await Dexie.delete(name)
})

const settle = () => act(() => new Promise<void>(resolve => setTimeout(resolve, 30)))

/** The screen of the page that opened `account`'s database. */
function renderPanel(account: User, { strict = false } = {}) {
  const { accounts, api } = device.page(account.id)
  const panel = (
    <CloudProvider db={db} api={api} accounts={accounts} account={account} reload={reload}>
      <Account />
    </CloudProvider>
  )
  return renderScreen('/cuenta', { '/cuenta': strict ? <StrictMode>{panel}</StrictMode> : panel })
}

/** Ana signed in, with the cookie set and up to date as of `minutes` minutes ago. */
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

const guestData = () => repos.routines.importDraft(sampleDraft(), 'Mía')

async function openSession() {
  await guestData()
  const tree = (await repos.routines.getActiveTree())!
  await repos.sessions.start(tree.routine.id, tree.days[0].id)
}

type View = ReturnType<typeof renderPanel>

async function reenterWith({ user }: View, password = PASSWORD) {
  await user.type(await screen.findByLabelText('Contraseña'), password)
  await user.click(screen.getByRole('button', { name: 'Entrar' }))
}

const paths = () => device.requests.map(r => r.path)
const released = () => waitFor(async () => expect(await questionOpen()).toBe(false))

/** Chooses a file only once the screen has finished loading (until then the actions are locked). */
async function choose(user: ReturnType<typeof userEvent.setup>, label: string, file: File) {
  const input = await screen.findByLabelText(label)
  await waitFor(() => expect(input).toBeEnabled())
  await user.upload(input, file)
}

/** The row is disabled until the backup file is built. */
async function backupButton() {
  const button = await screen.findByRole('button', { name: 'Hacer respaldo' })
  await waitFor(() => expect(button).toBeEnabled())
  return button
}

const VALID_CSV = [
  'dia,titulo_dia,aviso_dia,bloque,ejercicio,series,reps,tempo,carga,descanso_seg,grupo,notas,alternativas',
  'Lunes,Gym A,,Fuerza,Back Squat,4,5,,,120,,,',
  'Lunes,,,Accesorios,Press Militar,3,8-10,,,,,,Press con mancuernas :: si el hombro molesta',
  'Martes,,,Pecho,Press Banca,4,6,,,120,,,',
].join('\r\n')

const csvFile = (text: string, name = 'rutina-noviembre.csv') => new File([text], name, { type: 'text/csv' })
const jsonFile = (text: string, name = 'respaldo.json') => new File([text], name, { type: 'application/json' })

describe('la pantalla', () => {
  test('vuelve a Mis rutinas y muestra la inicial y el usuario', async () => {
    await signedIn()
    renderPanel(ana)
    expect(screen.getByRole('heading', { level: 1, name: 'Cuenta' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver a Mis rutinas' })).toHaveAttribute('href', '/rutinas')
    expect(screen.getByText('A')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByText('ana')).toBeInTheDocument()
  })

  test('"Cambiar contraseña" se despliega debajo de su fila y se cierra al tocarla de nuevo', async () => {
    await signedIn()
    const { user } = renderPanel(ana)
    const row = await screen.findByRole('button', { name: 'Cambiar contraseña' })
    expect(row).toHaveAttribute('aria-expanded', 'false')
    await user.click(row)
    expect(row).toHaveAttribute('aria-expanded', 'true')
    expect(within(row.closest('li')!).getByLabelText('Contraseña nueva')).toBeInTheDocument()
    await user.click(row)
    expect(screen.queryByLabelText('Contraseña nueva')).not.toBeInTheDocument()
  })

  test('el doble montaje de StrictMode no cancela la pregunta de cuenta recreada', async () => {
    await signedIn({ problem: 'no_access' })
    cloud.recreate(ana.id)
    await reenterWith(renderPanel(ana, { strict: true }))
    await screen.findByRole('group', { name: RECREATED })
    await settle()
    expect(await questionOpen()).toBe(true)
  })

  test('con un entrenamiento abierto hay un solo aviso, que describe a Salir y a Restaurar', async () => {
    await openSession()
    await signedIn()
    renderPanel(ana)
    expect(await screen.findByText(BLOCKED)).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Volver a la sesión' })).toHaveLength(1)
    expect(screen.queryByText('Terminá la sesión abierta para hacer esto')).not.toBeInTheDocument()
    for (const name of ['Salir', 'Restaurar respaldo']) {
      expect(screen.getByRole('button', { name })).toBeDisabled()
      expect(screen.getByRole('button', { name })).toHaveAccessibleDescription(/para salir o restaurar/)
    }
    expect(screen.getByLabelText('Archivo de respaldo')).toBeDisabled()
    await backupButton()
  })

  test('salir avisa que para volver hace falta señal', async () => {
    await signedIn()
    const { user } = renderPanel(ana)
    await user.click(await screen.findByRole('button', { name: 'Salir' }))
    const group = screen.getByRole('group', { name: /quedan guardados en este teléfono/ })
    expect(within(group).getByText(NEEDS_SIGNAL)).toBeInTheDocument()
    expect(within(group).queryByText(SUSPENDED)).not.toBeInTheDocument()
  })

  test('con el acceso vencido avisa además que una cuenta suspendida no vuelve a entrar', async () => {
    await signedIn({ problem: 'no_access' })
    const { user } = renderPanel(ana)
    await screen.findByText(EXPIRED)
    await user.click(screen.getByRole('button', { name: 'Salir' }))
    expect(screen.getByText(NEEDS_SIGNAL)).toBeInTheDocument()
    expect(screen.getByText(SUSPENDED)).toBeInTheDocument()
  })

  test('con el acceso vencido el respaldo sigue a la vista', async () => {
    await signedIn({ problem: 'no_access' })
    renderPanel(ana)
    await screen.findByText(EXPIRED)
    await backupButton()
    expect(screen.getByRole('button', { name: 'Restaurar respaldo' })).toBeEnabled()
  })

  test('la pregunta de cuenta recreada va sin Cancelar y reemplaza las opciones y Salir', async () => {
    await signedIn({ problem: 'no_access' })
    cloud.recreate(ana.id)
    await reenterWith(renderPanel(ana))
    const group = await screen.findByRole('group', { name: RECREATED })
    expect(within(group).queryByRole('button', { name: 'Cancelar' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Salir' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Contraseña')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Hacer respaldo' })).toBeInTheDocument()
  })

  test('irse de la pantalla con la pregunta de cuenta recreada la cancela', async () => {
    await signedIn({ problem: 'no_access' })
    cloud.recreate(ana.id)
    const view = renderPanel(ana)
    await reenterWith(view)
    await screen.findByRole('group', { name: RECREATED })
    view.unmount()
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
    ['update_required', 'Hay una versión nueva de la app y hace falta para sincronizar. Tocá Actualizar en Hoy o en Mis rutinas. Si no aparece, cerrá la app y volvé a abrirla.'],
  ])('el problema %s muestra su texto', async (problem, text) => {
    await signedIn({ problem })
    renderPanel(ana)
    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(screen.queryByText('Guardado')).not.toBeInTheDocument()
  })

  test('abajo de todo dice qué versión tiene el teléfono', async () => {
    await signedIn()
    renderPanel(ana)
    const line = await screen.findByText(`Versión del ${formatDateTime(__APP_VERSION__)}`)
    expect(line.closest('main')!.lastElementChild).toBe(line)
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
    await screen.findByText(BLOCKED)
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
  share.mockResolvedValue('shared')
  await signedIn()
  const { user } = renderPanel(ana)
  await screen.findByRole('button', { name: 'Salir' })
  expect(screen.queryByRole('button', { name: COPY })).not.toBeInTheDocument()
  // the screen notices the write by itself: it goes in `act` so that it re-renders inside it
  await act(async () => {
    await db.snapshots.bulkPut([
      { id: 'traspaso:2026-12-27T10:00:00.000Z', createdAt: '2026-12-27T10:00:00.000Z', json: '{"a":2}' },
      { id: 'antes-de-la-nube', createdAt: '2026-12-20T12:00:00.000Z', json: '{"a":1}' },
    ])
    await new Promise<void>(resolve => setTimeout(resolve, 30))
  })
  await user.click(await screen.findByRole('button', { name: COPY }))
  await waitFor(() => expect(share).toHaveBeenCalled())
  const file = share.mock.calls[0][0]
  expect(file.name).toBe('respaldo-antes-de-sumar-2026-12-27.json')
  expect(await file.text()).toBe('{"a":2}')
})

describe('respaldo', () => {
  beforeEach(async () => { await signedIn() })

  test('restaurar un archivo que no es respaldo muestra el mensaje y no cambia la lista de rutinas', async () => {
    await seedRoutine()
    renderPanel(ana)
    const user = userEvent.setup({ applyAccept: false })

    await choose(user, 'Archivo de respaldo', csvFile(VALID_CSV))

    expect(await screen.findByText('Este archivo no es un respaldo de la app.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reemplazar todos mis datos' })).not.toBeInTheDocument()
    expect((await repos.routines.list()).map(r => r.name)).toEqual(['Rutina 5 días'])
  })

  test('un respaldo de una versión más nueva se rechaza con su mensaje y no toca los datos', async () => {
    await seedRoutine()
    const { user } = renderPanel(ana)
    await choose(user, 'Archivo de respaldo', jsonFile(JSON.stringify({ app: 'app-gimnasio', version: 2 })))
    expect(await screen.findByText('Este respaldo es de una versión más nueva de la app. Actualizala e intentá de nuevo.')).toBeInTheDocument()
    expect(await repos.routines.list()).toHaveLength(1)
  })

  test('un respaldo válido muestra los conteos y reemplaza todo recién al confirmar', async () => {
    const { routine, tree } = await seedRoutine()
    const s = await repos.sessions.start(routine.id, tree.days[0].id)
    await repos.sessions.logSet({ sessionId: s.id, itemId: tree.days[0].items[0].id, exerciseName: 'Back Squat', setNumber: 1, weightKg: 75, reps: 5, doneAt: new Date().toISOString() })
    await repos.sessions.finish(s.id, {})
    const backupText = JSON.stringify(await exportBackup())

    await db.setLogs.clear()
    await db.sessions.clear()
    await repos.routines.importDraft(sampleDraft(), 'Otra rutina')

    const { user } = renderPanel(ana)
    await choose(user, 'Archivo de respaldo', jsonFile(backupText))

    expect(await screen.findByText('El respaldo tiene 1 rutina, 1 sesión y 1 serie.')).toBeInTheDocument()
    expect(await screen.findByText('Hoy tenés en el teléfono 2 rutinas, 0 sesiones y 0 series.')).toBeInTheDocument()
    expect(await repos.routines.list()).toHaveLength(2)

    const replace = screen.getByRole('button', { name: 'Reemplazar todos mis datos' })
    await waitFor(() => expect(replace).toBeEnabled())
    await user.click(replace)

    expect(await screen.findByText('Listo: se restauraron tus datos.')).toBeInTheDocument()
    const routines = await repos.routines.list()
    expect(routines.map((r) => r.name)).toEqual(['Rutina 5 días'])
    expect(await repos.sessions.listFinished()).toHaveLength(1)
    expect(await screen.findByText('Último: hoy')).toBeInTheDocument()
  })

  test('cuenta los RM que trae el respaldo', async () => {
    await repos.maxes.add({ exerciseName: 'Back Squat', weightKg: 61, source: 'manual' })
    const backupText = JSON.stringify(await exportBackup())
    const { user } = renderPanel(ana)
    await choose(user, 'Archivo de respaldo', jsonFile(backupText))
    expect(await screen.findByText('El respaldo tiene 0 rutinas, 0 sesiones, 0 series y 1 RM.')).toBeInTheDocument()
  })

  test('un respaldo de antes de los RM avisa que los de este dispositivo se conservan', async () => {
    await repos.maxes.add({ exerciseName: 'Back Squat', weightKg: 61, source: 'manual' })
    const { exerciseMaxes: _, ...old } = await exportBackup()
    const { user } = renderPanel(ana)
    await choose(user, 'Archivo de respaldo', jsonFile(JSON.stringify(old)))
    expect(await screen.findByText('El respaldo tiene 0 rutinas, 0 sesiones y 0 series.')).toBeInTheDocument()
    expect(await screen.findByText('Este respaldo no trae RM: los de este dispositivo se conservan.')).toBeInTheDocument()
  })

  test('si el respaldo trae avisos, dice que también se reemplazan', async () => {
    await repos.reminders.create({ name: 'Creatina', timeOfDay: '09:00', days: [1] })
    const backup = await exportBackup()
    const { user } = renderPanel(ana)
    await choose(user, 'Archivo de respaldo', jsonFile(JSON.stringify(backup)))
    expect(await screen.findByText(
      'Al restaurarlo se reemplazan los datos, también los avisos y lo tomado, en todos tus dispositivos. No se mezclan.',
    )).toBeInTheDocument()
  })

  test('un respaldo anterior a los avisos no los nombra: no los toca', async () => {
    const { reminders: _, reminderLogs: __, ...old } = await exportBackup()
    const { user } = renderPanel(ana)
    await choose(user, 'Archivo de respaldo', jsonFile(JSON.stringify(old)))
    expect(await screen.findByText('Al restaurarlo se reemplazan los datos en todos tus dispositivos. No se mezclan.')).toBeInTheDocument()
  })

  test('cancelar la restauración no cambia nada', async () => {
    await seedRoutine()
    const backupText = JSON.stringify(await exportBackup())
    await repos.routines.importDraft(sampleDraft(), 'Otra')
    const { user } = renderPanel(ana)
    await choose(user, 'Archivo de respaldo', jsonFile(backupText))
    await user.click(await screen.findByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('button', { name: 'Reemplazar todos mis datos' })).not.toBeInTheDocument()
    expect(await repos.routines.list()).toHaveLength(2)
  })

  test('Hacer respaldo comparte el JSON del día y recién ahí anota el último respaldo', async () => {
    await seedRoutine()
    share.mockResolvedValueOnce('cancelled').mockResolvedValueOnce('shared')
    const { user } = renderPanel(ana)
    expect(await screen.findByText('Nunca hiciste uno')).toBeInTheDocument()

    await user.click(await backupButton())
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1))
    expect(screen.getByText('Nunca hiciste uno')).toBeInTheDocument()
    expect(await repos.meta.get('lastBackupAt')).toBeUndefined()

    await user.click(await backupButton())
    expect(await screen.findByText('Último: hoy')).toBeInTheDocument()
    const file = share.mock.calls[1][0]
    expect(file.name).toMatch(/^respaldo-gimnasio-\d{4}-\d{2}-\d{2}\.json$/)
    const saved = JSON.parse(await file.text())
    expect(saved.app).toBe('app-gimnasio')
    expect(saved.routines).toHaveLength(1)
    expect(await repos.meta.get('lastBackupAt')).toBeDefined()
  })

  test('mientras se arma el archivo la fila dice "Preparando…" y está deshabilitada', async () => {
    await seedRoutine()
    renderPanel(ana)
    const button = screen.getByRole('button', { name: 'Hacer respaldo' })
    expect(button).toBeDisabled()
    expect(button).toHaveAccessibleDescription('Preparando…')
    await waitFor(() => expect(button).toBeEnabled())
  })

  test('el respaldo se comparte dentro del toque: share se llama sin esperar nada', async () => {
    await seedRoutine()
    share.mockResolvedValue('shared')
    renderPanel(ana)
    const button = await backupButton()
    fireEvent.click(button)
    expect(share).toHaveBeenCalledTimes(1) // immediate, in the same turn as the tap
    await screen.findByText('Último: hoy')
  })

  test('el archivo preparado se actualiza cuando cambian los datos', async () => {
    await seedRoutine()
    share.mockResolvedValue('cancelled')
    renderPanel(ana)
    await backupButton()
    await repos.routines.importDraft(sampleDraft(), 'Rutina agregada después')
    await waitFor(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Hacer respaldo' }))
      await waitFor(() => expect(share).toHaveBeenCalled())
      const saved = JSON.parse(await share.mock.calls[share.mock.calls.length - 1][0].text())
      expect(saved.routines).toHaveLength(2)
    })
  })

  test('si el respaldo solo se pudo descargar, lo dice y igual anota el respaldo', async () => {
    await seedRoutine()
    share.mockResolvedValue('downloaded')
    const { user } = renderPanel(ana)
    await user.click(await backupButton())
    expect(await screen.findByText('Se descargó el respaldo. Guardalo en un lugar seguro.')).toBeInTheDocument()
    expect(await repos.meta.get('lastBackupAt')).toBeDefined()
  })

  test('si el último respaldo fue hace días lo dice', async () => {
    await repos.meta.set('lastBackupAt', new Date(Date.now() - 9 * 24 * 3600 * 1000).toISOString())
    renderPanel(ana)
    expect(await screen.findByText('Último: hace 9 días')).toBeInTheDocument()
  })
})

describe('restaurar con una cuenta', () => {
  let server: FakeServer
  let api: FakeApi

  beforeEach(async () => {
    server = createFakeServer()
    api = server.api()
    await seedRoutine()
    await repos.meta.set('cloudConnectedAt', new Date().toISOString())
  })

  /** Chooses a backup (that of the example routine, renamed) and returns the button that applies it. */
  async function chooseBackup() {
    const backup = await exportBackup()
    backup.routines = backup.routines.map(r => ({ ...r, name: 'Del respaldo' }))
    const { user } = renderScreen('/cuenta', { '/cuenta': <CloudProvider api={api} account={{ id: 'a1', username: 'ana', isOwner: false }}><Account /></CloudProvider> })
    await choose(user, 'Archivo de respaldo', jsonFile(JSON.stringify(backup)))
    const button = await screen.findByRole('button', { name: 'Reemplazar todos mis datos' })
    // it is disabled until what is on the phone has been counted, and a tap before that does nothing
    await waitFor(() => expect(button).toBeEnabled())
    return { user, button }
  }
  const names = async () => (await repos.routines.list()).map(r => r.name)

  test('restaurar con cuenta sincroniza antes y después, y avisa que cambia todos tus dispositivos', async () => {
    const { user, button } = await chooseBackup()
    // the current backup carries the reminders, even if empty: restoring it replaces them just the same
    expect(screen.getByText('Al restaurarlo se reemplazan los datos, también los avisos y lo tomado, en todos tus dispositivos. No se mezclan.')).toBeInTheDocument()
    await user.click(button)
    expect(await screen.findByText('Listo: se restauraron tus datos.')).toBeInTheDocument()
    await waitFor(() => expect(server.live('routines')).toMatchObject([{ name: 'Del respaldo' }]))
    expect(api.requests.length).toBeGreaterThanOrEqual(2)
    expect(api.requests[0].changes.some(c => c.op === 'put' && (c.row as { name?: string }).name === 'Del respaldo')).toBe(false)
  })

  test.each([
    ['offline', 'Para restaurar con tu cuenta hace falta señal'],
    ['no_access', 'Poné tu contraseña para seguir sincronizando.'],
    ['update_required', 'Hay una versión nueva de la app y hace falta para sincronizar. Tocá Actualizar en Hoy o en Mis rutinas. Si no aparece, cerrá la app y volvé a abrirla.'],
    ['server_error', 'El servidor no respondió. No se cambió nada. Probá de nuevo.'],
  ] as const)('restaurar con cuenta se bloquea si sincronizar da %s, con el texto de ese estado', async (kind, text) => {
    api.sync = async () => { throw new ApiError(kind) }
    const { user, button } = await chooseBackup()
    await user.click(button)
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
    expect(await names()).toEqual(['Rutina 5 días'])
  })

  test('si esa sincronización trae una sesión abierta, la restauración se cancela con el aviso de siempre y no borra nada', async () => {
    api.beforeServer = async () => {
      api.beforeServer = undefined
      const tree = (await repos.routines.getActiveTree())!
      await repos.sessions.start(tree.routine.id, tree.days[0].id) // as if it came down from another device
    }
    const { user, button } = await chooseBackup()
    await user.click(button)
    expect(await screen.findByRole('alert')).toHaveTextContent('Terminá la sesión abierta para hacer esto')
    expect(await names()).toEqual(['Rutina 5 días'])
    expect(await db.sessions.count()).toBe(1)
  })

  test('un fallo de sincronización no interrumpe el registro de una serie', async () => {
    api.sync = async () => { throw new ApiError('server_error') }
    const tree = (await repos.routines.getActiveTree())!
    const session = await repos.sessions.start(tree.routine.id, tree.days[0].id)
    const item = tree.days[0].items[0]
    const stop = startScheduler(() => syncNow(db, api), db)
    try {
      await repos.sessions.logSet({ sessionId: session.id, itemId: item.id, exerciseName: item.name, setNumber: 1, reps: 5, doneAt: new Date().toISOString() })
      await waitFor(async () => expect(await repos.meta.get('syncProblem')).toBe('server_error'))
      await repos.sessions.logSet({ sessionId: session.id, itemId: item.id, exerciseName: item.name, setNumber: 2, reps: 5, doneAt: new Date().toISOString() })
      expect(await db.setLogs.count()).toBe(2)
      expect(await db.outbox.get(`setLogs:${session.id}:${item.id}:2`)).toBeDefined()
    } finally {
      stop()
    }
  })
})
