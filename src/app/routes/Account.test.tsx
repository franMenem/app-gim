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

describe('the screen', () => {
  test('goes back to "Mis rutinas" and shows the initial and the username', async () => {
    await signedIn()
    renderPanel(ana)
    expect(screen.getByRole('heading', { level: 1, name: 'Cuenta' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver a Mis rutinas' })).toHaveAttribute('href', '/rutinas')
    expect(screen.getByText('A')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByText('ana')).toBeInTheDocument()
  })

  test('"Cambiar contraseña" expands under its row and closes on tapping it again', async () => {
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

  test('the double mount of StrictMode does not cancel the re-created account question', async () => {
    await signedIn({ problem: 'no_access' })
    cloud.recreate(ana.id)
    await reenterWith(renderPanel(ana, { strict: true }))
    await screen.findByRole('group', { name: RECREATED })
    await settle()
    expect(await questionOpen()).toBe(true)
  })

  test('with a workout open there is a single notice, which describes "Salir" and "Restaurar"', async () => {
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

  test('signing out warns that coming back needs a connection', async () => {
    await signedIn()
    const { user } = renderPanel(ana)
    await user.click(await screen.findByRole('button', { name: 'Salir' }))
    const group = screen.getByRole('group', { name: /quedan guardados en este teléfono/ })
    expect(within(group).getByText(NEEDS_SIGNAL)).toBeInTheDocument()
    expect(within(group).queryByText(SUSPENDED)).not.toBeInTheDocument()
  })

  test('with access expired it also warns that a suspended account cannot sign back in', async () => {
    await signedIn({ problem: 'no_access' })
    const { user } = renderPanel(ana)
    await screen.findByText(EXPIRED)
    await user.click(screen.getByRole('button', { name: 'Salir' }))
    expect(screen.getByText(NEEDS_SIGNAL)).toBeInTheDocument()
    expect(screen.getByText(SUSPENDED)).toBeInTheDocument()
  })

  test('with access expired the backup is still in view', async () => {
    await signedIn({ problem: 'no_access' })
    renderPanel(ana)
    await screen.findByText(EXPIRED)
    await backupButton()
    expect(screen.getByRole('button', { name: 'Restaurar respaldo' })).toBeEnabled()
  })

  test('the re-created account question has no "Cancelar" and replaces the options and "Salir"', async () => {
    await signedIn({ problem: 'no_access' })
    cloud.recreate(ana.id)
    await reenterWith(renderPanel(ana))
    const group = await screen.findByRole('group', { name: RECREATED })
    expect(within(group).queryByRole('button', { name: 'Cancelar' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Salir' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Contraseña')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Hacer respaldo' })).toBeInTheDocument()
  })

  test('leaving the screen with the re-created account question cancels it', async () => {
    await signedIn({ problem: 'no_access' })
    cloud.recreate(ana.id)
    const view = renderPanel(ana)
    await reenterWith(view)
    await screen.findByRole('group', { name: RECREATED })
    view.unmount()
    await released()
  })
})

describe('signed in', () => {
  test('signed in: username, sync status, "Sincronizar ahora", "Cambiar contraseña" and "Salir"', async () => {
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
  ])('the %s problem shows its text', async (problem, text) => {
    await signedIn({ problem })
    renderPanel(ana)
    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(screen.queryByText('Guardado')).not.toBeInTheDocument()
  })

  test('at the very bottom it says which version the phone has', async () => {
    await signedIn()
    renderPanel(ana)
    const line = await screen.findByText(`Versión del ${formatDateTime(__APP_VERSION__)}`)
    expect(line.closest('main')!.lastElementChild).toBe(line)
  })

  test('with pending changes and with changes that could not be uploaded', async () => {
    await signedIn()
    await addPending(1)
    await addPending(2, 'campo inválido')
    renderPanel(ana)
    expect(await screen.findByText('1 cambio sin subir')).toBeInTheDocument()
    expect(screen.queryByText('Guardado')).not.toBeInTheDocument()
    expect(screen.getByText('2 cambios no se pudieron subir. Hacé un respaldo y avisá.')).toBeInTheDocument()
  })

  test('"Sincronizar ahora" retries what could not be uploaded', async () => {
    await signedIn()
    await addPending(1, 'campo inválido')
    const { user } = renderPanel(ana)
    await user.click(await screen.findByRole('button', { name: 'Sincronizar ahora' }))
    await waitFor(async () => expect(await db.outbox.count()).toBe(0))
  })

  test('while syncing it says so and does not allow asking for another', async () => {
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

  test('signing out with 3 changes not uploaded warns "3 cambios sin subir" before confirming', async () => {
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

  test("changing the password asks for the current and the new one, and shows the server's text if it is not valid", async () => {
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

  test('"Sincronizar ahora" clears the error that was left', async () => {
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

  test('cancelling the password change requests nothing', async () => {
    await signedIn()
    const { user } = renderPanel(ana)
    await user.click(await screen.findByRole('button', { name: 'Cambiar contraseña' }))
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByLabelText('Contraseña nueva')).not.toBeInTheDocument()
    expect(paths()).toEqual([])
  })
})

describe('expired access', () => {
  test('expired access: fixed username; you can sign out', async () => {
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

  test('entering the password again, also with an open session: the status updates by itself', async () => {
    await openSession()
    await signedIn({ problem: 'no_access' })
    const view = renderPanel(ana)
    await screen.findByText(BLOCKED)
    await reenterWith(view)
    expect(await screen.findByRole('button', { name: 'Sincronizar ahora' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Contraseña')).not.toBeInTheDocument()
    expect(reload).not.toHaveBeenCalled()
  })

  test('a suspended account shows what the server says and clears the password', async () => {
    await signedIn({ problem: 'no_access' })
    cloud.account(ana.id).disabled = true
    await reenterWith(renderPanel(ana))
    expect(await screen.findByRole('alert')).toHaveTextContent('Esta cuenta está suspendida. Hablá con quien te invitó.')
    expect(screen.getByLabelText('Contraseña')).toHaveValue('')
  })

  test('re-created account: it asks and respects the no', async () => {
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

  test('re-created account: with "Sí" it signs into the new one', async () => {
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

  test('the re-created account question stays on screen even if the sync status changes', async () => {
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

test('offers "Bajar la copia de antes de sumar los datos" when there is one', async () => {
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

describe('backup', () => {
  beforeEach(async () => { await signedIn() })

  test('restoring a file that is not a backup shows the message and does not change the routine list', async () => {
    await seedRoutine()
    renderPanel(ana)
    const user = userEvent.setup({ applyAccept: false })

    await choose(user, 'Archivo de respaldo', csvFile(VALID_CSV))

    expect(await screen.findByText('Este archivo no es un respaldo de la app.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reemplazar todos mis datos' })).not.toBeInTheDocument()
    expect((await repos.routines.list()).map(r => r.name)).toEqual(['Rutina 5 días'])
  })

  test('a backup from a newer version is rejected with its message and does not touch the data', async () => {
    await seedRoutine()
    const { user } = renderPanel(ana)
    await choose(user, 'Archivo de respaldo', jsonFile(JSON.stringify({ app: 'app-gimnasio', version: 2 })))
    expect(await screen.findByText('Este respaldo es de una versión más nueva de la app. Actualizala e intentá de nuevo.')).toBeInTheDocument()
    expect(await repos.routines.list()).toHaveLength(1)
  })

  test('a valid backup shows the counts and replaces everything only on confirming', async () => {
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

  test('counts the 1RMs the backup brings', async () => {
    await repos.maxes.add({ exerciseName: 'Back Squat', weightKg: 61, source: 'manual' })
    const backupText = JSON.stringify(await exportBackup())
    const { user } = renderPanel(ana)
    await choose(user, 'Archivo de respaldo', jsonFile(backupText))
    expect(await screen.findByText('El respaldo tiene 0 rutinas, 0 sesiones, 0 series y 1 RM.')).toBeInTheDocument()
  })

  test('a backup from before 1RMs warns that the ones on this device are kept', async () => {
    await repos.maxes.add({ exerciseName: 'Back Squat', weightKg: 61, source: 'manual' })
    const { exerciseMaxes: _, ...old } = await exportBackup()
    const { user } = renderPanel(ana)
    await choose(user, 'Archivo de respaldo', jsonFile(JSON.stringify(old)))
    expect(await screen.findByText('El respaldo tiene 0 rutinas, 0 sesiones y 0 series.')).toBeInTheDocument()
    expect(await screen.findByText('Este respaldo no trae RM: los de este dispositivo se conservan.')).toBeInTheDocument()
  })

  test('if the backup brings reminders, it says they are replaced too', async () => {
    await repos.reminders.create({ name: 'Creatina', timeOfDay: '09:00', days: [1] })
    const backup = await exportBackup()
    const { user } = renderPanel(ana)
    await choose(user, 'Archivo de respaldo', jsonFile(JSON.stringify(backup)))
    expect(await screen.findByText(
      'Al restaurarlo se reemplazan los datos, también los avisos y lo tomado, en todos tus dispositivos. No se mezclan.',
    )).toBeInTheDocument()
  })

  test('a backup older than reminders does not mention them: it does not touch them', async () => {
    const { reminders: _, reminderLogs: __, ...old } = await exportBackup()
    const { user } = renderPanel(ana)
    await choose(user, 'Archivo de respaldo', jsonFile(JSON.stringify(old)))
    expect(await screen.findByText('Al restaurarlo se reemplazan los datos en todos tus dispositivos. No se mezclan.')).toBeInTheDocument()
  })

  test('cancelling the restore changes nothing', async () => {
    await seedRoutine()
    const backupText = JSON.stringify(await exportBackup())
    await repos.routines.importDraft(sampleDraft(), 'Otra')
    const { user } = renderPanel(ana)
    await choose(user, 'Archivo de respaldo', jsonFile(backupText))
    await user.click(await screen.findByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('button', { name: 'Reemplazar todos mis datos' })).not.toBeInTheDocument()
    expect(await repos.routines.list()).toHaveLength(2)
  })

  test('"Hacer respaldo" shares the day\'s JSON and only then records the last backup', async () => {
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

  test('while the file is being built the row says "Preparando…" and is disabled', async () => {
    await seedRoutine()
    renderPanel(ana)
    const button = screen.getByRole('button', { name: 'Hacer respaldo' })
    expect(button).toBeDisabled()
    expect(button).toHaveAccessibleDescription('Preparando…')
    await waitFor(() => expect(button).toBeEnabled())
  })

  test('the backup is shared within the tap: share is called without waiting for anything', async () => {
    await seedRoutine()
    share.mockResolvedValue('shared')
    renderPanel(ana)
    const button = await backupButton()
    fireEvent.click(button)
    expect(share).toHaveBeenCalledTimes(1) // immediate, in the same turn as the tap
    await screen.findByText('Último: hoy')
  })

  test('the prepared file is updated when the data changes', async () => {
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

  test('if the backup could only be downloaded, it says so and still records the backup', async () => {
    await seedRoutine()
    share.mockResolvedValue('downloaded')
    const { user } = renderPanel(ana)
    await user.click(await backupButton())
    expect(await screen.findByText('Se descargó el respaldo. Guardalo en un lugar seguro.')).toBeInTheDocument()
    expect(await repos.meta.get('lastBackupAt')).toBeDefined()
  })

  test('if the last backup was days ago it says so', async () => {
    await repos.meta.set('lastBackupAt', new Date(Date.now() - 9 * 24 * 3600 * 1000).toISOString())
    renderPanel(ana)
    expect(await screen.findByText('Último: hace 9 días')).toBeInTheDocument()
  })
})

describe('restoring with an account', () => {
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

  test('restoring with an account syncs before and after, and warns that it changes all your devices', async () => {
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
  ] as const)('restoring with an account is blocked if syncing gives %s, with the text for that status', async (kind, text) => {
    api.sync = async () => { throw new ApiError(kind) }
    const { user, button } = await chooseBackup()
    await user.click(button)
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
    expect(await names()).toEqual(['Rutina 5 días'])
  })

  test('if that sync brings an open session, the restore is cancelled with the usual notice and deletes nothing', async () => {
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

  test('a sync failure does not interrupt logging a set', async () => {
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
