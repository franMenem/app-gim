import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Home } from './Home'
import { repos, renderScreen, resetDb, seedRoutine } from '../../test/renderScreen'
import { db } from '../../data/db'
import { shareOrDownload } from '../../lib/share'
import { PENDING_UPDATE_KEY, setUpdateApplier } from '../../lib/pwa'
import { formatShortDate, formatWeekday } from '../../lib/format'
import type { Routine, RoutineTree } from '../../domain/types'

vi.mock('../../lib/share', () => ({ shareOrDownload: vi.fn() }))
const share = vi.mocked(shareOrDownload)

const DAY_MS = 24 * 60 * 60 * 1000
const INSTALL_TEXT = 'Instalá la app: Compartir → Agregar a inicio. La primera vez te va a pedir que entres de nuevo; tu historial aparece solo.'

function renderHome() {
  return renderScreen('/', { '/': <Home />, '/dia/:dayId': <div>Pantalla del día</div>, '/rutinas': <div>Pantalla de rutinas</div>, '/rutinas/agregar': <div>Pantalla de agregar</div> })
}

/** Deja una sesión terminada hace `daysAgo` días (el reloj solo se congela mientras se siembra). */
async function finishedSession(routine: Routine, dayId: string, daysAgo: number) {
  // termina hace `daysAgo` días justos: si se sumara después, entre las 23 y las 24 caería en el día siguiente
  const finishedAt = Date.now() - daysAgo * DAY_MS
  const at = finishedAt - 60 * 60 * 1000
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(at)
  try {
    const session = await repos.sessions.start(routine.id, dayId)
    vi.setSystemTime(finishedAt)
    await repos.sessions.logSet({ sessionId: session.id, exerciseName: 'Back Squat', setNumber: 1, reps: 5, doneAt: new Date(finishedAt).toISOString() })
    await repos.sessions.finish(session.id, {})
    return { ...session, finishedAt: new Date(finishedAt).toISOString() }
  } finally {
    vi.useRealTimers()
  }
}

let routine: Routine
let tree: RoutineTree

beforeEach(async () => {
  await resetDb()
  share.mockReset()
  ;({ routine, tree } = await seedRoutine())
})

describe('sesión abierta sin su día', () => {
  async function openSessionWithDeletedDay() {
    const session = await repos.sessions.start(routine.id, tree.days[0].id)
    await db.routineItems.where('dayId').equals(tree.days[0].id).delete()
    await db.routineDays.delete(tree.days[0].id)
    return session
  }

  test('avisa que la sesión ya no tiene su día y ofrece cerrarla, sin ofrecer Seguir', async () => {
    await openSessionWithDeletedDay()
    renderHome()
    expect(await screen.findByText('La sesión abierta ya no tiene su día en la rutina')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cerrar esta sesión' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Seguir/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Seguir/ })).not.toBeInTheDocument()
  })

  test('Cerrar esta sesión la termina sin dolor ni nota y Inicio vuelve a la normalidad', async () => {
    const session = await openSessionWithDeletedDay()
    const { user } = renderHome()
    await user.click(await screen.findByRole('button', { name: 'Cerrar esta sesión' }))
    await screen.findByRole('button', { name: /^Empezar/ })
    expect(screen.queryByText('La sesión abierta ya no tiene su día en la rutina')).not.toBeInTheDocument()
    expect(await repos.sessions.getOpen()).toBeUndefined()
    const closed = await db.sessions.get(session.id)
    expect(closed?.finishedAt).toBeDefined()
    expect(closed && 'heelPain' in closed).toBe(false)
    expect(closed && 'notes' in closed).toBe(false)
  })

  test('si no se puede cerrar, lo avisa', async () => {
    await openSessionWithDeletedDay()
    vi.spyOn(repos.sessions, 'finish').mockRejectedValue(new Error('falla'))
    const { user } = renderHome()
    await user.click(await screen.findByRole('button', { name: 'Cerrar esta sesión' }))
    expect(await screen.findByText('No se pudo cerrar la sesión. Probá de nuevo.')).toBeInTheDocument()
    vi.restoreAllMocks()
  })
})

describe('Inicio', () => {
  test('sugiere el día siguiente al último terminado y Empezar abre la sesión de ese día', async () => {
    await finishedSession(routine, tree.days[0].id, 2)
    const { user, ubicacion } = renderHome()

    expect(await screen.findByText('Te toca')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Martes' })).toBeInTheDocument()
    expect(screen.getAllByText(/^2 ejercicios/)).toHaveLength(2) // tarjeta (con "el último fue") y fila de la lista
    expect(screen.getByText(/2 ejercicios · el último fue/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Empezar martes' }))

    await screen.findByText('Pantalla del día')
    const open = await repos.sessions.getOpen()
    expect(open?.dayId).toBe(tree.days[1].id)
    expect(ubicacion()).toBe(`/dia/${tree.days[1].id}`)
  })

  test('sin sesiones sugiere el primer día y no muestra "el último fue"', async () => {
    renderHome()
    expect(await screen.findByRole('button', { name: 'Empezar lunes' })).toBeInTheDocument()
    expect(screen.getAllByText('3 ejercicios')).toHaveLength(2) // tarjeta y fila de la lista
    expect(screen.queryByText(/el último fue/)).not.toBeInTheDocument()
  })

  test('dice cuándo fue el último entrenamiento: ayer, el día de la semana o la fecha', async () => {
    const s = await finishedSession(routine, tree.days[0].id, 1)
    const view = renderHome()
    expect(await screen.findByText(/el último fue ayer/)).toBeInTheDocument()
    view.unmount()

    await db.sessions.update(s.id, { finishedAt: new Date(Date.now() - 4 * DAY_MS).toISOString() })
    const second = renderHome()
    const weekday = formatWeekday(new Date(Date.now() - 4 * DAY_MS))
    expect(await screen.findByText(new RegExp(`el último fue el ${weekday}`))).toBeInTheDocument()
    second.unmount()

    const long = new Date(Date.now() - 10 * DAY_MS)
    await db.sessions.update(s.id, { finishedAt: long.toISOString() })
    renderHome()
    expect(await screen.findByText(new RegExp(`el último fue el ${formatShortDate(long)}`))).toBeInTheDocument()
  })

  test('la lista de días muestra la fecha de la última vez, "Sugerido" y "Sin hacer"', async () => {
    const lunes = await finishedSession(routine, tree.days[0].id, 3)
    renderHome()
    const list = await screen.findByRole('list', { name: 'Días de la rutina' })
    const rows = within(list).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(within(rows[0]).getByText('Lun')).toBeInTheDocument()
    expect(within(rows[0]).getByText(formatShortDate(lunes.finishedAt))).toBeInTheDocument()
    expect(within(rows[1]).getByText('Mar')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Sugerido')).toBeInTheDocument()
  })

  test('un día que nunca se hizo y no es el sugerido dice "Sin hacer"', async () => {
    renderHome()
    const list = await screen.findByRole('list', { name: 'Días de la rutina' })
    const rows = within(list).getAllByRole('listitem')
    expect(within(rows[0]).getByText('Sugerido')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Sin hacer')).toBeInTheDocument()
  })

  test('elegir otro día de la lista abre la sesión de ese día', async () => {
    const { user, ubicacion } = renderHome()
    const list = await screen.findByRole('list', { name: 'Días de la rutina' })
    await user.click(within(list).getByRole('button', { name: /Mar/ }))
    await screen.findByText('Pantalla del día')
    expect((await repos.sessions.getOpen())?.dayId).toBe(tree.days[1].id)
    expect(ubicacion()).toBe(`/dia/${tree.days[1].id}`)
  })

  test('con sesión abierta muestra Seguir y no crea otra', async () => {
    const open = await repos.sessions.start(routine.id, tree.days[1].id)
    const { user, ubicacion } = renderHome()

    expect(await screen.findByText('Sesión en curso')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Empezar/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Seguir martes' }))

    await screen.findByText('Pantalla del día')
    expect(ubicacion()).toBe(`/dia/${tree.days[1].id}`)
    expect(await db.sessions.count()).toBe(1)
    expect((await repos.sessions.getOpen())?.id).toBe(open.id)
  })

  test('con sesión abierta los otros días de la lista no abren otra sesión', async () => {
    await repos.sessions.start(routine.id, tree.days[1].id)
    renderHome()
    const list = await screen.findByRole('list', { name: 'Días de la rutina' })
    expect(within(list).getByRole('button', { name: /Lun/ })).toBeDisabled()
    expect(within(list).getByRole('button', { name: /Mar/ })).toBeEnabled()
    expect(screen.getByText('Terminá la sesión en curso para elegir otro día.')).toBeInTheDocument()
  })

  test('sin rutina activa invita a agregar una', async () => {
    await resetDb()
    const { user, ubicacion } = renderHome()
    expect(await screen.findByRole('heading', { name: 'Todavía no tenés una rutina' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Agregar una rutina' }))
    expect(await screen.findByText('Pantalla de agregar')).toBeInTheDocument()
    expect(ubicacion()).toBe('/rutinas/agregar')
  })

  test('mientras carga no parpadea el mensaje de "sin rutina"', async () => {
    renderHome()
    expect(screen.queryByText('Todavía no tenés una rutina')).not.toBeInTheDocument()
    expect(screen.getByText('Cargando…')).toBeInTheDocument()
    await screen.findByText('Te toca')
    expect(screen.queryByText('Todavía no tenés una rutina')).not.toBeInTheDocument()
  })

  test('muestra la semana del plan solo si la rutina tiene duración', async () => {
    const first = renderHome()
    expect(await screen.findByText('Rutina activa')).toBeInTheDocument()
    expect(screen.queryByText(/Semana/)).not.toBeInTheDocument()
    first.unmount()

    await repos.routines.setDuration(routine.id, 6)
    renderHome()
    expect(await screen.findByText('Rutina activa · Semana 1 de 6')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Rutina 5 días' })).toBeInTheDocument()
  })

  test('el botón de la cabecera lleva a Mis rutinas', async () => {
    const { user, ubicacion } = renderHome()
    await user.click(await screen.findByRole('link', { name: 'Cambiar de rutina' }))
    expect(ubicacion()).toBe('/rutinas')
  })
})

describe('aviso de instalación', () => {
  afterEach(() => { Reflect.deleteProperty(navigator, 'standalone'); localStorage.clear() })

  test('en Safari de iPhone sin instalar aparece en Inicio, con o sin rutina', async () => {
    Object.assign(navigator, { standalone: false })
    const first = renderHome()
    expect(await screen.findByText(INSTALL_TEXT)).toBeInTheDocument()
    first.unmount()

    await resetDb()
    renderHome()
    expect(await screen.findByText(/Todavía no tenés una rutina/)).toBeInTheDocument()
    expect(screen.getByText(INSTALL_TEXT)).toBeInTheDocument()
  })

  test('en la app instalada o fuera de iPhone no aparece', async () => {
    renderHome()
    await screen.findByText('Te toca')
    expect(screen.queryByText(INSTALL_TEXT)).not.toBeInTheDocument()
  })
})

describe('recordatorio de respaldo', () => {
  test('con sesiones nuevas y un respaldo de hace 9 días avisa y Hacer respaldo lo resuelve', async () => {
    await finishedSession(routine, tree.days[0].id, 1)
    await repos.meta.set('lastBackupAt', new Date(Date.now() - 9 * DAY_MS).toISOString())
    share.mockResolvedValue('shared')
    const { user } = renderHome()

    expect(await screen.findByText('Hace 9 días que no hacés un respaldo')).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Hacer respaldo' }))

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.queryByText(/que no hacés un respaldo/)).not.toBeInTheDocument())
    expect(await repos.meta.get('lastBackupAt')).toBeDefined()
  })

  test('el aviso comparte el respaldo dentro del toque, sin esperar nada', async () => {
    await finishedSession(routine, tree.days[0].id, 1)
    share.mockResolvedValue('cancelled')
    renderHome()
    fireEvent.click(await screen.findByRole('button', { name: 'Hacer respaldo' }))
    expect(share).toHaveBeenCalledTimes(1)
  })

  test('si el respaldo solo se pudo descargar, el aviso se reemplaza por qué hacer con el archivo', async () => {
    await finishedSession(routine, tree.days[0].id, 1)
    share.mockResolvedValue('downloaded')
    const { user } = renderHome()
    await user.click(await screen.findByRole('button', { name: 'Hacer respaldo' }))
    expect(await screen.findByText('Se descargó el respaldo. Guardalo en un lugar seguro.')).toBeInTheDocument()
    expect(screen.queryByText('Todavía no hiciste ningún respaldo')).not.toBeInTheDocument()
  })

  test('si nunca hubo respaldo y ya hay sesiones lo dice', async () => {
    await finishedSession(routine, tree.days[0].id, 1)
    renderHome()
    expect(await screen.findByText('Todavía no hiciste ningún respaldo')).toBeInTheDocument()
  })

  test('si el respaldo se cancela el aviso sigue', async () => {
    await finishedSession(routine, tree.days[0].id, 1)
    share.mockResolvedValue('cancelled')
    const { user } = renderHome()
    await user.click(await screen.findByRole('button', { name: 'Hacer respaldo' }))
    await waitFor(() => expect(share).toHaveBeenCalled())
    expect(screen.getByText('Todavía no hiciste ningún respaldo')).toBeInTheDocument()
  })

  test('no avisa si el respaldo es reciente ni si todavía no hubo sesiones', async () => {
    const first = renderHome()
    await screen.findByText('Te toca')
    expect(screen.queryByRole('button', { name: 'Hacer respaldo' })).not.toBeInTheDocument()
    first.unmount()

    await finishedSession(routine, tree.days[0].id, 1)
    await repos.meta.set('lastBackupAt', new Date(Date.now() - 2 * DAY_MS).toISOString())
    renderHome()
    await screen.findByText('Te toca')
    expect(screen.queryByRole('button', { name: 'Hacer respaldo' })).not.toBeInTheDocument()
  })
})

describe('versión nueva de la app', () => {
  const apply = vi.fn()
  beforeEach(() => {
    apply.mockReset().mockResolvedValue(undefined)
    setUpdateApplier(apply)
  })
  afterEach(() => setUpdateApplier(undefined))

  test('al abrir Inicio sin sesión abierta aplica la versión pendiente y borra la marca', async () => {
    await repos.meta.set(PENDING_UPDATE_KEY, '1')
    renderHome()
    await waitFor(() => expect(apply).toHaveBeenCalledWith(true))
    expect(apply).toHaveBeenCalledTimes(1)
    expect(await repos.meta.get(PENDING_UPDATE_KEY)).toBeUndefined()
  })

  test('con una sesión abierta no la aplica y la marca queda para la próxima vez', async () => {
    await repos.sessions.start(routine.id, tree.days[0].id)
    await repos.meta.set(PENDING_UPDATE_KEY, '1')
    renderHome()
    await screen.findByText('Sesión en curso')
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(apply).not.toHaveBeenCalled()
    expect(await repos.meta.get(PENDING_UPDATE_KEY)).toBe('1')
  })

  test('sin versión pendiente no recarga nada', async () => {
    renderHome()
    await screen.findByText('Te toca')
    expect(apply).not.toHaveBeenCalled()
  })
})

describe('sesión en curso de una rutina que no es la activa', () => {
  async function openSessionThenActivateOther() {
    const session = await repos.sessions.start(routine.id, tree.days[1].id)
    const other = await repos.routines.importDraft(
      { days: [{ name: 'Viernes', items: [{ block: 'B', name: 'Remo', sets: 3, reps: '10', alternatives: [] }] }] },
      'Rutina nueva',
    )
    return { session, other }
  }

  test('Inicio ofrece "Seguir <día>" con el nombre del día de la sesión, aunque su rutina no sea la activa', async () => {
    await openSessionThenActivateOther()
    const { user, ubicacion } = renderHome()

    expect(await screen.findByRole('heading', { name: 'Rutina nueva', level: 1 })).toBeInTheDocument()
    expect(screen.getByText('Sesión en curso')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Martes', level: 2 })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cerrar esta sesión' })).not.toBeInTheDocument()
    // los días de la rutina activa quedan bloqueados hasta terminar
    expect(within(screen.getByRole('list', { name: 'Días de la rutina' })).getByRole('button', { name: /Vie/ })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Seguir martes' }))
    expect(ubicacion()).toBe(`/dia/${tree.days[1].id}`)
  })

  test('sin ninguna rutina activa también ofrece seguir', async () => {
    await repos.sessions.start(routine.id, tree.days[0].id)
    await db.routines.update(routine.id, { isActive: false })
    renderHome()
    expect(await screen.findByRole('button', { name: 'Seguir lunes' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cerrar esta sesión' })).not.toBeInTheDocument()
  })

  test('si la rutina de la sesión ya no existe, Inicio ofrece "Cerrar esta sesión"', async () => {
    await openSessionThenActivateOther()
    await repos.routines.remove(routine.id)
    renderHome()
    expect(await screen.findByRole('button', { name: 'Cerrar esta sesión' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Seguir/ })).not.toBeInTheDocument()
  })

  test('mientras carga la rutina de la sesión no ofrece cerrarla', async () => {
    await openSessionThenActivateOther()
    const getTree = repos.routines.getTree
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const spy = vi.spyOn(repos.routines, 'getTree').mockImplementation(async (id) => { await gate; return getTree(id) })
    try {
      renderHome()
      await new Promise((r) => setTimeout(r, 100))
      expect(screen.queryByRole('button', { name: 'Cerrar esta sesión' })).not.toBeInTheDocument()
      release()
      expect(await screen.findByRole('button', { name: 'Seguir martes' })).toBeInTheDocument()
    } finally {
      spy.mockRestore()
    }
  })
})

describe('nube', () => {
  const queue = (hoursAgo: number) => {
    const at = new Date(Date.now() - hoursAgo * 60 * 60 * 1000).toISOString()
    return db.outbox.toCollection().modify({ queuedAt: at })
  }
  const connect = () => repos.meta.set('cloudConnectedAt', new Date().toISOString())
  const warning = 'Hay cambios sin subir hace más de un día.'

  test('Inicio avisa solo si está conectado y hay cambios anotados hace más de un día, según queuedAt', async () => {
    await connect()
    await queue(25) // updatedAt es de recién: lo que cuenta es queuedAt
    renderHome()
    expect(await screen.findByText(warning)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver Cuenta' })).toHaveAttribute('href', '/cuenta')
  })

  test('sin conectar no avisa, por viejos que sean los cambios', async () => {
    await queue(48)
    renderHome()
    await screen.findByText('Te toca')
    expect(screen.queryByText(warning)).not.toBeInTheDocument()
  })

  test('con cambios de hace menos de un día no avisa', async () => {
    await connect()
    await queue(23)
    renderHome()
    await screen.findByText('Te toca')
    expect(screen.queryByText(warning)).not.toBeInTheDocument()
  })

  test('conectado y sincronizado en los últimos 7 días, no se pide el respaldo semanal; si no, sí', async () => {
    await finishedSession(routine, tree.days[0].id, 1)
    await connect()
    await repos.meta.set('lastSyncAt', new Date(Date.now() - 6 * DAY_MS).toISOString())
    const first = renderHome()
    await screen.findByText('Te toca')
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(screen.queryByText('Todavía no hiciste ningún respaldo')).not.toBeInTheDocument()

    await repos.meta.set('lastSyncAt', new Date(Date.now() - 8 * DAY_MS).toISOString())
    expect(await screen.findByText('Todavía no hiciste ningún respaldo')).toBeInTheDocument()
    first.unmount()

    await repos.meta.set('lastSyncAt', new Date().toISOString())
    await repos.meta.set('cloudConnectedAt', undefined)
    renderHome()
    expect(await screen.findByText('Todavía no hiciste ningún respaldo')).toBeInTheDocument()
  })
})
