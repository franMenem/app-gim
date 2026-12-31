import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Home } from './Home'
import { repos, renderScreen, resetDb, seedRoutine } from '../../test/renderScreen'
import { db } from '../../data/db'
import { shareOrDownload } from '../../lib/share'
import { DOUBLE_TAP_MS } from '../../lib/touch'
import { fakeServiceWorker } from '../../test/fakeServiceWorker'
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
    const { user, currentPath } = renderHome()

    expect(await screen.findByText('Te toca')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Martes' })).toBeInTheDocument()
    expect(screen.getAllByText(/^2 ejercicios/)).toHaveLength(2) // tarjeta (con "el último fue") y fila de la lista
    expect(screen.getByText(/2 ejercicios · el último fue/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Empezar martes' }))

    await screen.findByText('Pantalla del día')
    const open = await repos.sessions.getOpen()
    expect(open?.dayId).toBe(tree.days[1].id)
    expect(currentPath()).toBe(`/dia/${tree.days[1].id}`)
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
    const monday = await finishedSession(routine, tree.days[0].id, 3)
    renderHome()
    const list = await screen.findByRole('list', { name: 'Días de la rutina' })
    const rows = within(list).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(within(rows[0]).getByText('Lun')).toBeInTheDocument()
    expect(within(rows[0]).getByText(formatShortDate(monday.finishedAt))).toBeInTheDocument()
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
    const { user, currentPath } = renderHome()
    const list = await screen.findByRole('list', { name: 'Días de la rutina' })
    await user.click(within(list).getByRole('button', { name: /Mar/ }))
    await screen.findByText('Pantalla del día')
    expect((await repos.sessions.getOpen())?.dayId).toBe(tree.days[1].id)
    expect(currentPath()).toBe(`/dia/${tree.days[1].id}`)
  })

  test('con sesión abierta muestra Seguir y no crea otra', async () => {
    const open = await repos.sessions.start(routine.id, tree.days[1].id)
    const { user, currentPath } = renderHome()

    expect(await screen.findByText('Sesión en curso')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Empezar/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Seguir martes' }))

    await screen.findByText('Pantalla del día')
    expect(currentPath()).toBe(`/dia/${tree.days[1].id}`)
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
    const { user, currentPath } = renderHome()
    expect(await screen.findByRole('heading', { name: 'Todavía no tenés una rutina' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Agregar una rutina' }))
    expect(await screen.findByText('Pantalla de agregar')).toBeInTheDocument()
    expect(currentPath()).toBe('/rutinas/agregar')
  })

  test('mientras carga no parpadea el mensaje de "sin rutina"', async () => {
    renderHome()
    expect(screen.queryByText('Todavía no tenés una rutina')).not.toBeInTheDocument()
    expect(screen.getByText('Cargando…')).toBeInTheDocument()
    await screen.findByText('Te toca')
    expect(screen.queryByText('Todavía no tenés una rutina')).not.toBeInTheDocument()
  })

  test('muestra la semana solo si la rutina usa semanas', async () => {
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
    const { user, currentPath } = renderHome()
    await user.click(await screen.findByRole('link', { name: 'Cambiar de rutina' }))
    expect(currentPath()).toBe('/rutinas')
  })
})

const wait = () => new Promise((done) => setTimeout(done, DOUBLE_TAP_MS))
const stored = async () => (await repos.routines.getTree(routine.id))!.routine
/** Activada hace `daysAgo` días: de ahí sale la semana que se propone. */
const activatedAgo = (daysAgo: number) => db.routines.update(routine.id, { activatedAt: new Date(Date.now() - daysAgo * DAY_MS).toISOString() })

describe('qué semana te toca', () => {
  const card = () => screen.findByRole('region', { name: 'Qué semana te toca' })
  const noCard = () => expect(screen.queryByRole('region', { name: 'Qué semana te toca' })).not.toBeInTheDocument()

  /** La rutina como la deja la actualización: sin semana elegida y con un entrenamiento sin semana. */
  beforeEach(async () => {
    await repos.routines.setDuration(routine.id, 6)
    await activatedAgo(15)
    const old = await finishedSession(routine, tree.days[0].id, 1)
    await db.sessions.update(old.id, { week: undefined })
    await db.routines.update(routine.id, { currentWeek: undefined }) // "Empezar" la había dejado en 1
  })

  afterEach(() => vi.restoreAllMocks())

  test('sin semana elegida y con sesiones hechas la pregunta, partiendo de la semana por fecha, arriba del día destacado', async () => {
    renderHome()
    const region = await card()
    expect(region).toHaveTextContent('¿Qué semana de la rutina te toca?')
    expect(within(region).getByRole('group', { name: 'Semana' })).toHaveTextContent('3 de 6')
    expect(region.compareDocumentPosition(screen.getByText('Te toca')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('Rutina activa · Semana 3 de 6')).toBeInTheDocument()
    // sin contestar, el día sugerido es el de siempre
    expect(screen.getByRole('button', { name: 'Empezar martes' })).toBeInTheDocument()
  })

  test('− y + no guardan nada hasta "Listo"', async () => {
    const { user } = renderHome()
    const region = await card()
    await user.click(within(region).getByRole('button', { name: 'Una semana menos' }))
    await user.click(within(region).getByRole('button', { name: 'Una semana menos' }))
    expect(within(region).getByRole('button', { name: 'Una semana menos' })).toBeDisabled()
    await user.click(within(region).getByRole('button', { name: 'Una semana más' }))
    expect(within(region).getByRole('group', { name: 'Semana' })).toHaveTextContent('2 de 6')
    expect('currentWeek' in (await stored())).toBe(false)

    await user.click(within(region).getByRole('button', { name: 'Listo' }))
    expect(await screen.findByText('Rutina activa · Semana 2 de 6')).toBeInTheDocument()
    noCard()
    expect((await stored()).currentWeek).toBe(2)
    expect('weekCutAt' in (await stored())).toBe(false)
  })

  test('tiene prioridad sobre la semana completa', async () => {
    // los dos días hechos con la semana que se propone
    await finishedSession(routine, tree.days[0].id, 1)
    await finishedSession(routine, tree.days[1].id, 1)
    renderHome()
    await card()
    expect(screen.queryByRole('region', { name: 'Semana completa' })).not.toBeInTheDocument()
  })

  test('con una sesión abierta no pregunta', async () => {
    await repos.sessions.start(routine.id, tree.days[0].id)
    renderHome()
    await screen.findByText('Sesión en curso')
    noCard()
  })

  test('con una sola semana no pregunta', async () => {
    await repos.routines.setDuration(routine.id, 1)
    renderHome()
    await screen.findByText('Rutina activa · Semana 1 de 1')
    noCard()
  })

  test('el segundo toque de un toque doble en "Listo" no empieza el día que sube a su lugar', async () => {
    renderHome()
    fireEvent.click(within(await card()).getByRole('button', { name: 'Listo' }))
    await waitFor(noCard)
    fireEvent.click(screen.getByRole('button', { name: /^Empezar/ }))
    expect(await repos.sessions.getOpen()).toBeUndefined()
  })

  test('si no se puede guardar, avisa y deja contestar de nuevo enseguida', async () => {
    vi.spyOn(repos.routines, 'setWeek').mockRejectedValueOnce(new Error('falla'))
    const { user } = renderHome()
    await user.click(within(await card()).getByRole('button', { name: 'Listo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo guardar. Probá de nuevo.')
    await user.click(within(await card()).getByRole('button', { name: 'Listo' }))
    await waitFor(noCard)
  })
})

describe('semana completa', () => {
  const card = () => screen.findByRole('region', { name: 'Semana completa' })
  const noCard = () => expect(screen.queryByRole('region', { name: 'Semana completa' })).not.toBeInTheDocument()

  /** Los dos días terminados con la semana elegida. */
  async function finishWeek(week = 1) {
    await repos.routines.setWeek(routine.id, week)
    await finishedSession(routine, tree.days[0].id, 2)
    return finishedSession(routine, tree.days[1].id, 1)
  }

  beforeEach(async () => {
    await repos.routines.setDuration(routine.id, 5)
  })

  afterEach(() => vi.restoreAllMocks())

  test('con todos los días terminados pregunta si pasa a la siguiente, arriba del día destacado', async () => {
    await finishWeek(2)
    renderHome()
    const region = await card()
    expect(region).toHaveTextContent('Completaste los 2 días de la semana 2.')
    expect(within(region).getByRole('button', { name: 'Pasar a la semana 3' })).toBeInTheDocument()
    expect(within(region).getByRole('button', { name: 'Seguir en la 2' })).toBeInTheDocument()
    expect(region.compareDocumentPosition(screen.getByText('Te toca')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('Rutina activa · Semana 2 de 5')).toBeInTheDocument()
  })

  test('con un solo día lo dice en singular', async () => {
    await db.routineItems.where('dayId').equals(tree.days[1].id).delete()
    await repos.routines.setWeek(routine.id, 1)
    await finishedSession(routine, tree.days[0].id, 1)
    renderHome()
    expect(await card()).toHaveTextContent('Completaste el día de la semana 1.')
  })

  test('si falta un día, o la rutina no usa semanas, o hay una sesión abierta, no pregunta', async () => {
    await repos.routines.setWeek(routine.id, 1)
    await finishedSession(routine, tree.days[0].id, 2)
    const first = renderHome()
    await screen.findByText('Te toca')
    noCard()
    first.unmount()

    await finishedSession(routine, tree.days[1].id, 1)
    await repos.routines.setDuration(routine.id, undefined)
    const second = renderHome()
    await screen.findByText('Te toca')
    noCard()
    second.unmount()

    await repos.routines.setDuration(routine.id, 5)
    await repos.sessions.start(routine.id, tree.days[0].id)
    renderHome()
    await screen.findByText('Sesión en curso')
    noCard()
  })

  test('"Pasar a la semana 2" solo cambia el número y la tarjeta se va', async () => {
    await finishWeek()
    const { user } = renderHome()
    await user.click(within(await card()).getByRole('button', { name: 'Pasar a la semana 2' }))
    expect(await screen.findByText('Rutina activa · Semana 2 de 5')).toBeInTheDocument()
    noCard()
    expect((await stored()).currentWeek).toBe(2)
    expect('weekCutAt' in (await stored())).toBe(false)
  })

  test('"Seguir en la 1" corta en el final de la sesión que la completó: lo de después ya cuenta', async () => {
    const last = await finishWeek()
    const after = await finishedSession(routine, tree.days[0].id, 0)
    const { user } = renderHome()
    await user.click(within(await card()).getByRole('button', { name: 'Seguir en la 1' }))
    await waitFor(noCard)
    expect(await stored()).toMatchObject({ currentWeek: 1, weekCutAt: last.finishedAt })
    // la de después quedó hecha: toca el otro día
    expect(screen.getByRole('button', { name: 'Empezar martes' })).toBeInTheDocument()
    expect(Date.parse(after.finishedAt)).toBeGreaterThan(Date.parse(last.finishedAt))
  })

  test('en la última semana ofrece volver a la 1, con el corte en ahora', async () => {
    await finishWeek(5)
    await finishedSession(routine, tree.days[0].id, 0)
    const { user } = renderHome()
    const region = await card()
    expect(region).toHaveTextContent('Completaste los 2 días de la semana 5.')
    expect(within(region).getByRole('button', { name: 'Seguir en la 5' })).toBeInTheDocument()
    const before = Date.now()
    await user.click(within(region).getByRole('button', { name: 'Volver a la semana 1' }))
    expect(await screen.findByText('Rutina activa · Semana 1 de 5')).toBeInTheDocument()
    expect((await stored()).currentWeek).toBe(1)
    expect(Date.parse((await stored()).weekCutAt!)).toBeGreaterThanOrEqual(before)
  })

  test('en una rutina de una sola semana hay un solo botón, que corta en la sesión que la completó', async () => {
    await repos.routines.setDuration(routine.id, 1)
    const last = await finishWeek()
    const { user } = renderHome()
    const region = await card()
    expect(within(region).getAllByRole('button')).toHaveLength(1)
    await user.click(within(region).getByRole('button', { name: 'Empezar otra vez' }))
    await waitFor(noCard)
    expect(await stored()).toMatchObject({ currentWeek: 1, weekCutAt: last.finishedAt })
  })

  test('un toque doble no avanza dos semanas ni empieza el día que queda debajo', async () => {
    await finishWeek()
    renderHome()
    const button = within(await card()).getByRole('button', { name: 'Pasar a la semana 2' })
    fireEvent.click(button)
    fireEvent.click(button)
    await waitFor(noCard)
    fireEvent.click(screen.getByRole('button', { name: /^Empezar/ }))
    expect((await stored()).currentWeek).toBe(2)
    expect(await repos.sessions.getOpen()).toBeUndefined()
  })

  test('el toque que contesta una tarjeta no contesta la que aparece en su lugar', async () => {
    // sin semana elegida y con la propuesta ya completa: contestar destapa la otra tarjeta
    await finishedSession(routine, tree.days[0].id, 2)
    await finishedSession(routine, tree.days[1].id, 1)
    await db.routines.update(routine.id, { currentWeek: undefined, activatedAt: new Date().toISOString() })
    renderHome()
    const question = await screen.findByRole('region', { name: 'Qué semana te toca' })
    fireEvent.click(within(question).getByRole('button', { name: 'Listo' }))
    const region = await card()
    fireEvent.click(within(region).getByRole('button', { name: 'Pasar a la semana 2' }))
    expect((await stored()).currentWeek).toBe(1)
    await wait()
    fireEvent.click(within(region).getByRole('button', { name: 'Pasar a la semana 2' }))
    await waitFor(async () => expect((await stored()).currentWeek).toBe(2))
  })

  test('si no se puede guardar, avisa y deja contestar de nuevo', async () => {
    await finishWeek()
    vi.spyOn(repos.routines, 'setWeek').mockRejectedValueOnce(new Error('falla'))
    const { user } = renderHome()
    await user.click(within(await card()).getByRole('button', { name: 'Pasar a la semana 2' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo guardar. Probá de nuevo.')
    await user.click(within(await card()).getByRole('button', { name: 'Pasar a la semana 2' }))
    await waitFor(noCard)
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
  test('Inicio no la aplica sola, aunque no haya nada en curso', async () => {
    const sw = fakeServiceWorker({ setup: (r) => void r.newVersion() })
    renderHome()
    await screen.findByText('Te toca')
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(sw.registration.waiting!.postMessage).not.toHaveBeenCalled()
    expect(sw.reload).not.toHaveBeenCalled()
    sw.stop()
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
    const { user, currentPath } = renderHome()

    expect(await screen.findByRole('heading', { name: 'Rutina nueva', level: 1 })).toBeInTheDocument()
    expect(screen.getByText('Sesión en curso')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Martes', level: 2 })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cerrar esta sesión' })).not.toBeInTheDocument()
    // los días de la rutina activa quedan bloqueados hasta terminar
    expect(within(screen.getByRole('list', { name: 'Días de la rutina' })).getByRole('button', { name: /Vie/ })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Seguir martes' }))
    expect(currentPath()).toBe(`/dia/${tree.days[1].id}`)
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

describe('anotar carrera', () => {
  test('con rutina', async () => {
    await seedRoutine()
    renderHome()
    expect(await screen.findByRole('link', { name: 'Anotar carrera' })).toHaveAttribute('href', '/correr/nueva')
  })

  test.each([
    ['con su día a la vista', false, 'Sesión en curso'],
    ['sin su día', true, 'La sesión abierta ya no tiene su día en la rutina'],
  ])('también sin rutina activa y con una sesión abierta %s', async (_case, stranded, shown) => {
    const { routine, tree } = await seedRoutine()
    await repos.sessions.start(routine.id, tree.days[0].id)
    await db.routines.toCollection().modify({ isActive: false })
    if (stranded) await db.routineDays.clear()
    renderHome()
    expect(await screen.findByText(shown)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Anotar carrera' })).toHaveAttribute('href', '/correr/nueva')
  })

  test('también sin rutina', async () => {
    await db.routines.clear()
    await db.routineDays.clear()
    await db.routineItems.clear()
    renderHome()
    expect(await screen.findByRole('link', { name: 'Anotar carrera' })).toHaveAttribute('href', '/correr/nueva')
  })
})
