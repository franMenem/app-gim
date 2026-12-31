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

/** Leaves a session finished `daysAgo` days ago (the clock is frozen only while seeding). */
async function finishedSession(routine: Routine, dayId: string, daysAgo: number) {
  // it ends exactly `daysAgo` days ago: if added afterwards, between 23:00 and 24:00 it would fall on the next day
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

describe('open session without its day', () => {
  async function openSessionWithDeletedDay() {
    const session = await repos.sessions.start(routine.id, tree.days[0].id)
    await db.routineItems.where('dayId').equals(tree.days[0].id).delete()
    await db.routineDays.delete(tree.days[0].id)
    return session
  }

  test('warns that the session no longer has its day and offers to close it, without offering "Seguir"', async () => {
    await openSessionWithDeletedDay()
    renderHome()
    expect(await screen.findByText('La sesión abierta ya no tiene su día en la rutina')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cerrar esta sesión' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Seguir/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Seguir/ })).not.toBeInTheDocument()
  })

  test('"Cerrar esta sesión" finishes it without pain or note and Home goes back to normal', async () => {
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

  test('if it cannot be closed, it warns', async () => {
    await openSessionWithDeletedDay()
    vi.spyOn(repos.sessions, 'finish').mockRejectedValue(new Error('failure'))
    const { user } = renderHome()
    await user.click(await screen.findByRole('button', { name: 'Cerrar esta sesión' }))
    expect(await screen.findByText('No se pudo cerrar la sesión. Probá de nuevo.')).toBeInTheDocument()
    vi.restoreAllMocks()
  })
})

describe('Home', () => {
  test('suggests the day after the last finished one, and "Empezar" opens the session of that day', async () => {
    await finishedSession(routine, tree.days[0].id, 2)
    const { user, currentPath } = renderHome()

    expect(await screen.findByText('Te toca')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Martes' })).toBeInTheDocument()
    expect(screen.getAllByText(/^2 ejercicios/)).toHaveLength(2) // card (with "el último fue") and list row
    expect(screen.getByText(/2 ejercicios · el último fue/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Empezar martes' }))

    await screen.findByText('Pantalla del día')
    const open = await repos.sessions.getOpen()
    expect(open?.dayId).toBe(tree.days[1].id)
    expect(currentPath()).toBe(`/dia/${tree.days[1].id}`)
  })

  test('without sessions it suggests the first day and does not show "el último fue"', async () => {
    renderHome()
    expect(await screen.findByRole('button', { name: 'Empezar lunes' })).toBeInTheDocument()
    expect(screen.getAllByText('3 ejercicios')).toHaveLength(2) // card and list row
    expect(screen.queryByText(/el último fue/)).not.toBeInTheDocument()
  })

  test('says when the last workout was: yesterday, the weekday or the date', async () => {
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

  test('the day list shows the date of the last time, "Sugerido" and "Sin hacer"', async () => {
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

  test('a day never done that is not the suggested one says "Sin hacer"', async () => {
    renderHome()
    const list = await screen.findByRole('list', { name: 'Días de la rutina' })
    const rows = within(list).getAllByRole('listitem')
    expect(within(rows[0]).getByText('Sugerido')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Sin hacer')).toBeInTheDocument()
  })

  test('choosing another day from the list opens the session of that day', async () => {
    const { user, currentPath } = renderHome()
    const list = await screen.findByRole('list', { name: 'Días de la rutina' })
    await user.click(within(list).getByRole('button', { name: /Mar/ }))
    await screen.findByText('Pantalla del día')
    expect((await repos.sessions.getOpen())?.dayId).toBe(tree.days[1].id)
    expect(currentPath()).toBe(`/dia/${tree.days[1].id}`)
  })

  test('with an open session it shows "Seguir" and does not create another', async () => {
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

  test('with an open session the other days in the list do not open another session', async () => {
    await repos.sessions.start(routine.id, tree.days[1].id)
    renderHome()
    const list = await screen.findByRole('list', { name: 'Días de la rutina' })
    expect(within(list).getByRole('button', { name: /Lun/ })).toBeDisabled()
    expect(within(list).getByRole('button', { name: /Mar/ })).toBeEnabled()
    expect(screen.getByText('Terminá la sesión en curso para elegir otro día.')).toBeInTheDocument()
  })

  test('without an active routine it invites you to add one', async () => {
    await resetDb()
    const { user, currentPath } = renderHome()
    expect(await screen.findByRole('heading', { name: 'Todavía no tenés una rutina' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Agregar una rutina' }))
    expect(await screen.findByText('Pantalla de agregar')).toBeInTheDocument()
    expect(currentPath()).toBe('/rutinas/agregar')
  })

  test('while loading, the "no routine" message does not flash', async () => {
    renderHome()
    expect(screen.queryByText('Todavía no tenés una rutina')).not.toBeInTheDocument()
    expect(screen.getByText('Cargando…')).toBeInTheDocument()
    await screen.findByText('Te toca')
    expect(screen.queryByText('Todavía no tenés una rutina')).not.toBeInTheDocument()
  })

  test('shows the week only if the routine uses weeks', async () => {
    const first = renderHome()
    expect(await screen.findByText('Rutina activa')).toBeInTheDocument()
    expect(screen.queryByText(/Semana/)).not.toBeInTheDocument()
    first.unmount()

    await repos.routines.setDuration(routine.id, 6)
    renderHome()
    expect(await screen.findByText('Rutina activa · Semana 1 de 6')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Rutina 5 días' })).toBeInTheDocument()
  })

  test('the header button leads to "Mis rutinas"', async () => {
    const { user, currentPath } = renderHome()
    await user.click(await screen.findByRole('link', { name: 'Cambiar de rutina' }))
    expect(currentPath()).toBe('/rutinas')
  })
})

const wait = () => new Promise((done) => setTimeout(done, DOUBLE_TAP_MS))
const stored = async () => (await repos.routines.getTree(routine.id))!.routine
/** Activated `daysAgo` days ago: the proposed week comes from there. */
const activatedAgo = (daysAgo: number) => db.routines.update(routine.id, { activatedAt: new Date(Date.now() - daysAgo * DAY_MS).toISOString() })

describe('which week you are on', () => {
  const card = () => screen.findByRole('region', { name: 'Qué semana te toca' })
  const noCard = () => expect(screen.queryByRole('region', { name: 'Qué semana te toca' })).not.toBeInTheDocument()

  /** The routine as the update leaves it: with no week chosen and with a workout without a week. */
  beforeEach(async () => {
    await repos.routines.setDuration(routine.id, 6)
    await activatedAgo(15)
    const old = await finishedSession(routine, tree.days[0].id, 1)
    await db.sessions.update(old.id, { week: undefined })
    await db.routines.update(routine.id, { currentWeek: undefined }) // "Empezar" had left it at 1
  })

  afterEach(() => vi.restoreAllMocks())

  test('without a chosen week and with sessions done it asks, starting from the week by date, above the featured day', async () => {
    renderHome()
    const region = await card()
    expect(region).toHaveTextContent('¿Qué semana de la rutina te toca?')
    expect(within(region).getByRole('group', { name: 'Semana' })).toHaveTextContent('3 de 6')
    expect(region.compareDocumentPosition(screen.getByText('Te toca')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('Rutina activa · Semana 3 de 6')).toBeInTheDocument()
    // without answering, the suggested day is the usual one
    expect(screen.getByRole('button', { name: 'Empezar martes' })).toBeInTheDocument()
  })

  test('− and + save nothing until "Listo"', async () => {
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

  test('takes priority over the completed week', async () => {
    // both days done with the proposed week
    await finishedSession(routine, tree.days[0].id, 1)
    await finishedSession(routine, tree.days[1].id, 1)
    renderHome()
    await card()
    expect(screen.queryByRole('region', { name: 'Semana completa' })).not.toBeInTheDocument()
  })

  test('with an open session it does not ask', async () => {
    await repos.sessions.start(routine.id, tree.days[0].id)
    renderHome()
    await screen.findByText('Sesión en curso')
    noCard()
  })

  test('with a single week it does not ask', async () => {
    await repos.routines.setDuration(routine.id, 1)
    renderHome()
    await screen.findByText('Rutina activa · Semana 1 de 1')
    noCard()
  })

  test('the second tap of a double tap on "Listo" does not start the day that moves up into its place', async () => {
    renderHome()
    fireEvent.click(within(await card()).getByRole('button', { name: 'Listo' }))
    await waitFor(noCard)
    fireEvent.click(screen.getByRole('button', { name: /^Empezar/ }))
    expect(await repos.sessions.getOpen()).toBeUndefined()
  })

  test('if it cannot be saved, it warns and lets you answer again right away', async () => {
    vi.spyOn(repos.routines, 'setWeek').mockRejectedValueOnce(new Error('failure'))
    const { user } = renderHome()
    await user.click(within(await card()).getByRole('button', { name: 'Listo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo guardar. Probá de nuevo.')
    await user.click(within(await card()).getByRole('button', { name: 'Listo' }))
    await waitFor(noCard)
  })
})

describe('completed week', () => {
  const card = () => screen.findByRole('region', { name: 'Semana completa' })
  const noCard = () => expect(screen.queryByRole('region', { name: 'Semana completa' })).not.toBeInTheDocument()

  /** Both days finished with the chosen week. */
  async function finishWeek(week = 1) {
    await repos.routines.setWeek(routine.id, week)
    await finishedSession(routine, tree.days[0].id, 2)
    return finishedSession(routine, tree.days[1].id, 1)
  }

  beforeEach(async () => {
    await repos.routines.setDuration(routine.id, 5)
  })

  afterEach(() => vi.restoreAllMocks())

  test('with all days finished it asks whether to move to the next one, above the featured day', async () => {
    await finishWeek(2)
    renderHome()
    const region = await card()
    expect(region).toHaveTextContent('Completaste los 2 días de la semana 2.')
    expect(within(region).getByRole('button', { name: 'Pasar a la semana 3' })).toBeInTheDocument()
    expect(within(region).getByRole('button', { name: 'Seguir en la 2' })).toBeInTheDocument()
    expect(region.compareDocumentPosition(screen.getByText('Te toca')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('Rutina activa · Semana 2 de 5')).toBeInTheDocument()
  })

  test('with a single day it says it in the singular', async () => {
    await db.routineItems.where('dayId').equals(tree.days[1].id).delete()
    await repos.routines.setWeek(routine.id, 1)
    await finishedSession(routine, tree.days[0].id, 1)
    renderHome()
    expect(await card()).toHaveTextContent('Completaste el día de la semana 1.')
  })

  test('if a day is missing, or the routine does not use weeks, or there is an open session, it does not ask', async () => {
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

  test('"Pasar a la semana 2" only changes the number and the card goes away', async () => {
    await finishWeek()
    const { user } = renderHome()
    await user.click(within(await card()).getByRole('button', { name: 'Pasar a la semana 2' }))
    expect(await screen.findByText('Rutina activa · Semana 2 de 5')).toBeInTheDocument()
    noCard()
    expect((await stored()).currentWeek).toBe(2)
    expect('weekCutAt' in (await stored())).toBe(false)
  })

  test('"Seguir en la 1" cuts at the end of the session that completed it: what came after it counts', async () => {
    const last = await finishWeek()
    const after = await finishedSession(routine, tree.days[0].id, 0)
    const { user } = renderHome()
    await user.click(within(await card()).getByRole('button', { name: 'Seguir en la 1' }))
    await waitFor(noCard)
    expect(await stored()).toMatchObject({ currentWeek: 1, weekCutAt: last.finishedAt })
    // the later one counts as done: the other day is next
    expect(screen.getByRole('button', { name: 'Empezar martes' })).toBeInTheDocument()
    expect(Date.parse(after.finishedAt)).toBeGreaterThan(Date.parse(last.finishedAt))
  })

  test('on the last week it offers to go back to 1, with the cut at now', async () => {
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

  test('in a single-week routine there is only one button, which cuts at the session that completed it', async () => {
    await repos.routines.setDuration(routine.id, 1)
    const last = await finishWeek()
    const { user } = renderHome()
    const region = await card()
    expect(within(region).getAllByRole('button')).toHaveLength(1)
    await user.click(within(region).getByRole('button', { name: 'Empezar otra vez' }))
    await waitFor(noCard)
    expect(await stored()).toMatchObject({ currentWeek: 1, weekCutAt: last.finishedAt })
  })

  test('a double tap does not advance two weeks or start the day left underneath', async () => {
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

  test('the tap that answers one card does not answer the one that appears in its place', async () => {
    // with no week chosen and the proposal already complete: answering uncovers the other card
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

  test('if it cannot be saved, it warns and lets you answer again', async () => {
    await finishWeek()
    vi.spyOn(repos.routines, 'setWeek').mockRejectedValueOnce(new Error('failure'))
    const { user } = renderHome()
    await user.click(within(await card()).getByRole('button', { name: 'Pasar a la semana 2' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo guardar. Probá de nuevo.')
    await user.click(within(await card()).getByRole('button', { name: 'Pasar a la semana 2' }))
    await waitFor(noCard)
  })
})

describe('install notice', () => {
  afterEach(() => { Reflect.deleteProperty(navigator, 'standalone'); localStorage.clear() })

  test('in Safari on an iPhone without the app installed it shows on Home, with or without a routine', async () => {
    Object.assign(navigator, { standalone: false })
    const first = renderHome()
    expect(await screen.findByText(INSTALL_TEXT)).toBeInTheDocument()
    first.unmount()

    await resetDb()
    renderHome()
    expect(await screen.findByText(/Todavía no tenés una rutina/)).toBeInTheDocument()
    expect(screen.getByText(INSTALL_TEXT)).toBeInTheDocument()
  })

  test('in the installed app or off iPhone it does not show', async () => {
    renderHome()
    await screen.findByText('Te toca')
    expect(screen.queryByText(INSTALL_TEXT)).not.toBeInTheDocument()
  })
})

describe('backup reminder', () => {
  test('with new sessions and a 9-day-old backup it warns, and "Hacer respaldo" resolves it', async () => {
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

  test('the notice shares the backup within the tap, without waiting for anything', async () => {
    await finishedSession(routine, tree.days[0].id, 1)
    share.mockResolvedValue('cancelled')
    renderHome()
    fireEvent.click(await screen.findByRole('button', { name: 'Hacer respaldo' }))
    expect(share).toHaveBeenCalledTimes(1)
  })

  test('if the backup could only be downloaded, the notice is replaced by what to do with the file', async () => {
    await finishedSession(routine, tree.days[0].id, 1)
    share.mockResolvedValue('downloaded')
    const { user } = renderHome()
    await user.click(await screen.findByRole('button', { name: 'Hacer respaldo' }))
    expect(await screen.findByText('Se descargó el respaldo. Guardalo en un lugar seguro.')).toBeInTheDocument()
    expect(screen.queryByText('Todavía no hiciste ningún respaldo')).not.toBeInTheDocument()
  })

  test('if there was never a backup and there are sessions, it says so', async () => {
    await finishedSession(routine, tree.days[0].id, 1)
    renderHome()
    expect(await screen.findByText('Todavía no hiciste ningún respaldo')).toBeInTheDocument()
  })

  test('if the backup is cancelled the notice stays', async () => {
    await finishedSession(routine, tree.days[0].id, 1)
    share.mockResolvedValue('cancelled')
    const { user } = renderHome()
    await user.click(await screen.findByRole('button', { name: 'Hacer respaldo' }))
    await waitFor(() => expect(share).toHaveBeenCalled())
    expect(screen.getByText('Todavía no hiciste ningún respaldo')).toBeInTheDocument()
  })

  test('does not warn if the backup is recent or if there have been no sessions yet', async () => {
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

describe('new app version', () => {
  test('Home does not apply it on its own, even with nothing in progress', async () => {
    const sw = fakeServiceWorker({ setup: (r) => void r.newVersion() })
    renderHome()
    await screen.findByText('Te toca')
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(sw.registration.waiting!.postMessage).not.toHaveBeenCalled()
    expect(sw.reload).not.toHaveBeenCalled()
    sw.stop()
  })
})

describe('open session of a routine that is not the active one', () => {
  async function openSessionThenActivateOther() {
    const session = await repos.sessions.start(routine.id, tree.days[1].id)
    const other = await repos.routines.importDraft(
      { days: [{ name: 'Viernes', items: [{ block: 'B', name: 'Remo', sets: 3, reps: '10', alternatives: [] }] }] },
      'Rutina nueva',
    )
    return { session, other }
  }

  test('Home offers "Seguir <día>" with the day name of the session, even if its routine is not the active one', async () => {
    await openSessionThenActivateOther()
    const { user, currentPath } = renderHome()

    expect(await screen.findByRole('heading', { name: 'Rutina nueva', level: 1 })).toBeInTheDocument()
    expect(screen.getByText('Sesión en curso')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Martes', level: 2 })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cerrar esta sesión' })).not.toBeInTheDocument()
    // the days of the active routine are locked until finishing
    expect(within(screen.getByRole('list', { name: 'Días de la rutina' })).getByRole('button', { name: /Vie/ })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Seguir martes' }))
    expect(currentPath()).toBe(`/dia/${tree.days[1].id}`)
  })

  test('without any active routine it also offers to continue', async () => {
    await repos.sessions.start(routine.id, tree.days[0].id)
    await db.routines.update(routine.id, { isActive: false })
    renderHome()
    expect(await screen.findByRole('button', { name: 'Seguir lunes' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cerrar esta sesión' })).not.toBeInTheDocument()
  })

  test('if the routine of the session no longer exists, Home offers "Cerrar esta sesión"', async () => {
    await openSessionThenActivateOther()
    await repos.routines.remove(routine.id)
    renderHome()
    expect(await screen.findByRole('button', { name: 'Cerrar esta sesión' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Seguir/ })).not.toBeInTheDocument()
  })

  test('while the routine of the session loads it does not offer to close it', async () => {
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

describe('cloud', () => {
  const queue = (hoursAgo: number) => {
    const at = new Date(Date.now() - hoursAgo * 60 * 60 * 1000).toISOString()
    return db.outbox.toCollection().modify({ queuedAt: at })
  }
  const connect = () => repos.meta.set('cloudConnectedAt', new Date().toISOString())
  const warning = 'Hay cambios sin subir hace más de un día.'

  test('Home warns only if connected and there are changes queued more than a day ago, going by queuedAt', async () => {
    await connect()
    await queue(25) // `updatedAt` is just now: what counts is `queuedAt`
    renderHome()
    expect(await screen.findByText(warning)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver Cuenta' })).toHaveAttribute('href', '/cuenta')
  })

  test('without connecting it does not warn, however old the changes are', async () => {
    await queue(48)
    renderHome()
    await screen.findByText('Te toca')
    expect(screen.queryByText(warning)).not.toBeInTheDocument()
  })

  test('with changes less than a day old it does not warn', async () => {
    await connect()
    await queue(23)
    renderHome()
    await screen.findByText('Te toca')
    expect(screen.queryByText(warning)).not.toBeInTheDocument()
  })

  test('connected and synced in the last 7 days, the weekly backup is not requested; otherwise it is', async () => {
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

describe('logging a run', () => {
  test('with a routine', async () => {
    await seedRoutine()
    renderHome()
    expect(await screen.findByRole('link', { name: 'Anotar carrera' })).toHaveAttribute('href', '/correr/nueva')
  })

  test.each([
    ['with its day in view', false, 'Sesión en curso'],
    ['without its day', true, 'La sesión abierta ya no tiene su día en la rutina'],
  ])('also without an active routine and with an open session %s', async (_case, stranded, shown) => {
    const { routine, tree } = await seedRoutine()
    await repos.sessions.start(routine.id, tree.days[0].id)
    await db.routines.toCollection().modify({ isActive: false })
    if (stranded) await db.routineDays.clear()
    renderHome()
    expect(await screen.findByText(shown)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Anotar carrera' })).toHaveAttribute('href', '/correr/nueva')
  })

  test('also without a routine', async () => {
    await db.routines.clear()
    await db.routineDays.clear()
    await db.routineItems.clear()
    renderHome()
    expect(await screen.findByRole('link', { name: 'Anotar carrera' })).toHaveAttribute('href', '/correr/nueva')
  })
})
