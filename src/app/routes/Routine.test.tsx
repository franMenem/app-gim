import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Routine } from './Routine'
import { repos, renderScreen, resetDb, seedRoutine } from '../../test/renderScreen'
import { db } from '../../data/db'
import { DOUBLE_TAP_MS } from '../../lib/touch'
import type { RoutineTree } from '../../domain/types'

let tree: RoutineTree
const scrolled: string[] = []

function renderRoutine() {
  return renderScreen('/rutina', {
    '/rutina': <Routine />,
    '/rutinas': <div>Pantalla de rutinas</div>,
    '/editar/:itemId': <div>Pantalla del editor</div>,
  })
}

beforeEach(async () => {
  await resetDb()
  ;({ tree } = await seedRoutine())
  scrolled.length = 0
  // jsdom does not scroll: we record which element was asked to
  Element.prototype.scrollIntoView = vi.fn(function (this: Element) { scrolled.push(this.id) })
})

afterEach(() => {
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
})

describe('full routine', () => {
  test('lists all days with their exercises, and the quick access leads to each day', async () => {
    const { user } = renderRoutine()
    expect(await screen.findByRole('heading', { name: 'Rutina completa' })).toBeInTheDocument()
    expect(screen.getByText('2 días · 5 ejercicios')).toBeInTheDocument()

    const monday = screen.getByRole('region', { name: 'Lunes · Gym A' })
    expect(within(monday).getByRole('heading', { name: 'Fuerza' })).toBeInTheDocument()
    expect(within(monday).getByRole('heading', { name: 'Accesorios' })).toBeInTheDocument()
    expect(within(monday).getByText('Back Squat')).toBeInTheDocument()
    expect(within(monday).getByText('4 × 5')).toBeInTheDocument()
    expect(within(monday).getByText('75 kg')).toBeInTheDocument() // the target load
    expect(within(monday).getByText('3 × 8-10')).toBeInTheDocument()
    const tuesday = screen.getByRole('region', { name: 'Martes' })
    expect(within(tuesday).getByText('Press Banca')).toBeInTheDocument()
    expect(within(tuesday).getByText('3 × 30 seg')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'MAR' }))
    expect(scrolled).toEqual([`day-${tree.days[1].id}`])
    await user.click(screen.getByRole('button', { name: 'LUN' }))
    expect(scrolled).toEqual([`day-${tree.days[1].id}`, `day-${tree.days[0].id}`])
    expect(screen.getByRole('button', { name: 'LUN' })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('button', { name: 'MAR' })).not.toHaveAttribute('aria-current')
  })

  test('the second exercise of each pair shows indented as a transfer', async () => {
    renderRoutine()
    const monday = await screen.findByRole('region', { name: 'Lunes · Gym A' })
    const first = within(monday).getByText('Back Squat').closest('li')!
    const second = within(monday).getByText('Box Jump').closest('li')!
    const loose = within(monday).getByText('Press Militar').closest('li')!

    expect(within(first).getByText('A1')).toBeInTheDocument()
    expect(within(second).getByText('A2')).toBeInTheDocument()
    expect(second).toHaveAttribute('data-transfer', 'true')
    expect(second).toHaveClass('pl-4', 'text-powersoft')
    expect(within(second).getByText('4 × 3')).toHaveClass('text-power')
    expect(first).not.toHaveAttribute('data-transfer')
    expect(loose).not.toHaveAttribute('data-transfer')
    expect(loose).not.toHaveClass('pl-4')
  })

  test('without an active routine it shows the same message as Home', async () => {
    await resetDb()
    renderRoutine()
    expect(await screen.findByRole('heading', { name: 'Todavía no tenés una rutina' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Agregar una rutina' })).toHaveAttribute('href', '/rutinas/agregar')
  })

  test('while loading it shows neither the routine nor the empty message', () => {
    renderRoutine()
    expect(screen.getByText('Cargando…')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Todavía no tenés una rutina' })).not.toBeInTheDocument()
  })
})

const orderOf = async (dayIndex: number) => (await repos.routines.getTree(tree.routine.id))!.days[dayIndex].items.map((i) => i.name)

describe('edit mode', () => {
  test('"Editar" adds move up, move down and edit to each row, and "Agregar ejercicio" to each day; "Listo" goes back to reading', async () => {
    const { user } = renderRoutine()
    const monday = await screen.findByRole('region', { name: 'Lunes · Gym A' })
    expect(within(monday).queryByRole('button', { name: 'Subir Box Jump' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Agregar ejercicio' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Editar' }))
    expect(within(monday).getByRole('button', { name: 'Subir Box Jump' })).toBeInTheDocument()
    expect(within(monday).getByRole('button', { name: 'Bajar Back Squat' })).toBeInTheDocument()
    expect(within(monday).getByRole('link', { name: 'Editar Box Jump' })).toHaveAttribute('href', `/editar/${tree.days[0].items[1].id}`)
    expect(screen.getAllByRole('button', { name: 'Agregar ejercicio' })).toHaveLength(2)

    await user.click(screen.getByRole('button', { name: 'Listo' }))
    expect(within(monday).queryByRole('button', { name: 'Subir Box Jump' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Editar' })).toBeInTheDocument()
  })

  test('moving up and down reorders within the day', async () => {
    const { user } = renderRoutine()
    await user.click(await screen.findByRole('button', { name: 'Editar' }))
    const monday = screen.getByRole('region', { name: 'Lunes · Gym A' })

    await user.click(within(monday).getByRole('button', { name: 'Subir Box Jump' }))
    await waitFor(async () => expect(await orderOf(0)).toEqual(['Box Jump', 'Back Squat', 'Press Militar']))
    await waitFor(() => expect(within(monday).getAllByRole('listitem')[0].textContent).toContain('Box Jump'))

    await user.click(within(monday).getByRole('button', { name: 'Bajar Box Jump' }))
    await waitFor(async () => expect(await orderOf(0)).toEqual(['Back Squat', 'Box Jump', 'Press Militar']))
    expect(await orderOf(1)).toEqual(['Press Banca', 'Plancha']) // the other day does not change
  })

  test('at the edge of a block, moving up or down is disabled', async () => {
    const { user } = renderRoutine()
    await user.click(await screen.findByRole('button', { name: 'Editar' }))
    const monday = screen.getByRole('region', { name: 'Lunes · Gym A' })
    expect(within(monday).getByRole('button', { name: 'Subir Back Squat' })).toBeDisabled()
    expect(within(monday).getByRole('button', { name: 'Bajar Box Jump' })).toBeDisabled() // the next one is from another block
    expect(within(monday).getByRole('button', { name: 'Subir Press Militar' })).toBeDisabled()
    expect(within(monday).getByRole('button', { name: 'Bajar Press Militar' })).toBeDisabled()
  })

  test('a standalone exercise moving down next to a pair jumps over the whole pair', async () => {
    const [monday] = tree.days
    const loose = await repos.routines.addItem(monday.id, { block: 'Fuerza', name: 'Remo', sets: 3, reps: '8', alternatives: [] }, 0)
    const { user } = renderRoutine()
    await user.click(await screen.findByRole('button', { name: 'Editar' }))
    await user.click(within(screen.getByRole('region', { name: 'Lunes · Gym A' })).getByRole('button', { name: 'Bajar Remo' }))
    await waitFor(async () => expect(await orderOf(0)).toEqual(['Back Squat', 'Box Jump', 'Remo', 'Press Militar']))
    expect((await repos.routines.getItem(loose.id))?.groupKey).toBeUndefined()
  })

  test('"Agregar ejercicio" opens the editor in new mode for the day and saves nothing yet', async () => {
    const { user, currentPath } = renderRoutine()
    await user.click(await screen.findByRole('button', { name: 'Editar' }))
    await user.click(within(screen.getByRole('region', { name: 'Martes' })).getByRole('button', { name: 'Agregar ejercicio' }))

    await waitFor(() => expect(currentPath()).toBe('/editar/nuevo'))
    const items = (await repos.routines.getTree(tree.routine.id))!.days.map((d) => d.items.map((i) => i.name))
    expect(items).toEqual([['Back Squat', 'Box Jump', 'Press Militar'], ['Press Banca', 'Plancha']])
  })

  test('with an open session you cannot enter edit mode, and it says so', async () => {
    await repos.sessions.start(tree.routine.id, tree.days[0].id)
    const { user } = renderRoutine()
    expect(await screen.findByText('Terminá la sesión abierta para hacer esto')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver a la sesión' })).toHaveAttribute('href', `/dia/${tree.days[0].id}`)

    const edit = screen.getByRole('button', { name: 'Editar' })
    expect(edit).toBeDisabled()
    await user.click(edit)
    expect(screen.queryByRole('button', { name: 'Subir Box Jump' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Agregar ejercicio' })).not.toBeInTheDocument()
  })

  test('if a session is opened with edit mode on, the controls disappear', async () => {
    const { user } = renderRoutine()
    await user.click(await screen.findByRole('button', { name: 'Editar' }))
    expect(screen.getByRole('button', { name: 'Subir Box Jump' })).toBeInTheDocument()

    await repos.sessions.start(tree.routine.id, tree.days[0].id)
    expect(await screen.findByText('Terminá la sesión abierta para hacer esto')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Subir Box Jump' })).not.toBeInTheDocument()
  })
})

describe('load as a percentage', () => {
  const setLoad = async (targetLoad: string) => {
    await repos.routines.updateItem({ ...tree.days[0].items[0], targetLoad })
  }
  const squatRow = async () => within((await screen.findByText('Back Squat')).closest('li')!)
  const addMax = () => repos.maxes.add({ exerciseName: 'Back Squat', weightKg: 61, source: 'manual' })

  test('fixed with 1RM: "Con tu RM"', async () => {
    await setLoad('75%')
    await addMax()
    renderRoutine()
    const row = await squatRow()
    expect(row.getByText('75%')).toBeInTheDocument()
    expect(await row.findByText('Con tu RM: 45 kg')).toBeInTheDocument()
  })

  test('by weeks with 1RM: "Esta semana"', async () => {
    await repos.routines.setDuration(tree.routine.id, 6)
    await setLoad('Sem 1-2: 70-75% · Sem 3-4: 80%')
    await addMax()
    renderRoutine()
    expect(await (await squatRow()).findByText('Esta semana: 42,5 a 45 kg')).toBeInTheDocument()
  })

  test('a percentage per set shows the kilos of each one', async () => {
    await setLoad('70/75/80%')
    await addMax()
    renderRoutine()
    expect(await (await squatRow()).findByText('Con tu RM: 42,5 · 45 · 50 kg')).toBeInTheDocument()
  })

  test('without a 1RM it says where to enter it, and what is not a percentage stays as it is', async () => {
    await setLoad('75%')
    renderRoutine()
    expect(await (await squatRow()).findByText('Falta tu RM: cargalo en Progreso')).toBeInTheDocument()
    expect(screen.queryAllByText(/Falta tu RM|Con tu RM|Esta semana/)).toHaveLength(1)
  })
})

describe('week', () => {
  const START = '2026-10-01T10:00:00.000Z'
  const stored = async () => (await repos.routines.getTree(tree.routine.id))!.routine
  const control = async () => within(await screen.findByRole('group', { name: 'Semana' }))
  const less = async () => (await control()).getByRole('button', { name: 'Una semana menos' })
  const more = async () => (await control()).getByRole('button', { name: 'Una semana más' })
  const shows = async (text: string) => {
    const group = await screen.findByRole('group', { name: 'Semana' })
    await waitFor(() => expect(group).toHaveTextContent(text))
  }

  beforeEach(async () => {
    await repos.routines.setDuration(tree.routine.id, 5)
    await db.routines.update(tree.routine.id, { activatedAt: START })
  })

  /** A finished workout, with one set. */
  async function train(dayId: string) {
    const session = await repos.sessions.start(tree.routine.id, dayId)
    await repos.sessions.logSet({ sessionId: session.id, exerciseName: 'Back Squat', setNumber: 1, reps: 5, doneAt: new Date().toISOString() })
    await repos.sessions.finish(session.id, {})
  }

  test('without duration or loads by week there is no control', async () => {
    await repos.routines.setDuration(tree.routine.id, undefined)
    renderRoutine()
    await screen.findByText('2 días · 5 ejercicios')
    expect(screen.queryByRole('group', { name: 'Semana' })).not.toBeInTheDocument()
  })

  test('shows the week "of N", outside the subtitle, and does not let you go outside 1 to N', async () => {
    const { user } = renderRoutine()
    await shows('1 de 5')
    expect(screen.getByText('2 días · 5 ejercicios')).toBeInTheDocument()
    expect((await control()).getByText('1')).toHaveAttribute('aria-live', 'polite')
    expect(await less()).toBeDisabled()
    for (let week = 2; week <= 5; week++) {
      await user.click(await more())
      await shows(`${week} de 5`)
    }
    expect(await more()).toBeDisabled()
    expect(await less()).toBeEnabled()
  })

  test('two taps in a row add two', async () => {
    renderRoutine()
    const button = await more()
    fireEvent.click(button)
    fireEvent.click(button)
    await shows('3 de 5')
    expect((await stored()).currentWeek).toBe(3)
  })

  test('+ saves only the week and the kilos change, without entering edit mode', async () => {
    await repos.routines.updateItem({ ...tree.days[0].items[0], targetLoad: 'Sem 1: 50% · Sem 2: 80%' })
    await repos.maxes.add({ exerciseName: 'Back Squat', weightKg: 100, source: 'manual' })
    const { user } = renderRoutine()
    expect(await screen.findByText('Esta semana: 50 kg')).toBeInTheDocument()
    await user.click(await more())
    expect(await screen.findByText('Esta semana: 80 kg')).toBeInTheDocument()
    expect((await stored()).currentWeek).toBe(2)
    expect('weekCutAt' in (await stored())).toBe(false)
  })

  test('without a chosen week, shows the suggested one and + answers it starting from there', async () => {
    await db.routines.update(tree.routine.id, { activatedAt: new Date(Date.now() - 15 * 24 * 60 * 60 * 1000).toISOString() })
    await train(tree.days[0].id)
    await db.routines.update(tree.routine.id, { currentWeek: undefined })
    const { user } = renderRoutine()
    await shows('3 de 5')
    await user.click(await more())
    await shows('4 de 5')
    expect((await stored()).currentWeek).toBe(4)
  })

  const back = () => screen.queryByRole('button', { name: 'Volver a la semana 1' })
  const confirmation = () => screen.queryByRole('group', { name: 'Los días hechos dejan de contar.' })
  const wait = () => new Promise((done) => setTimeout(done, DOUBLE_TAP_MS))

  test('"Volver a la semana 1" appears only on the last one, asks to confirm and sets 1 and the cut', async () => {
    await repos.routines.setWeek(tree.routine.id, 4)
    const { user } = renderRoutine()
    await shows('4 de 5')
    expect(back()).not.toBeInTheDocument()
    await user.click(await more())
    await shows('5 de 5')

    await user.click(back()!)
    await user.click(within(confirmation()!).getByRole('button', { name: 'Cancelar' }))
    expect(confirmation()).not.toBeInTheDocument()
    expect((await stored()).currentWeek).toBe(5)

    await user.click(back()!)
    await wait()
    const before = Date.now()
    await user.click(within(confirmation()!).getByRole('button', { name: 'Sí, volver a la 1' }))
    await shows('1 de 5')
    expect(confirmation()).not.toBeInTheDocument()
    expect(back()).not.toBeInTheDocument()
    expect(Date.parse((await stored()).weekCutAt!)).toBeGreaterThanOrEqual(before)
  })

  test('the second tap of a double tap does not confirm', async () => {
    await repos.routines.setWeek(tree.routine.id, 5)
    renderRoutine()
    await shows('5 de 5')
    fireEvent.click(back()!)
    fireEvent.click(within(confirmation()!).getByRole('button', { name: 'Sí, volver a la 1' }))
    expect(confirmation()).toBeInTheDocument()
    expect((await stored()).currentWeek).toBe(5)
  })

  test('if you go down from the last one, the confirmation goes away and does not come back on its own', async () => {
    await repos.routines.setWeek(tree.routine.id, 5)
    const { user } = renderRoutine()
    await shows('5 de 5')
    await user.click(back()!)
    await user.click(await less())
    await shows('4 de 5')
    expect(confirmation()).not.toBeInTheDocument()
    await user.click(await more())
    await shows('5 de 5')
    expect(confirmation()).not.toBeInTheDocument()
  })

  test('with a single week it does not offer to go back', async () => {
    await repos.routines.setDuration(tree.routine.id, 1)
    renderRoutine()
    await shows('1 de 1')
    expect(back()).not.toBeInTheDocument()
  })

  test('it can be changed with an open session too', async () => {
    await repos.sessions.start(tree.routine.id, tree.days[0].id)
    const { user } = renderRoutine()
    await user.click(await more())
    await shows('2 de 5')
  })

  test('if it cannot be saved, it warns', async () => {
    vi.spyOn(repos.routines, 'setWeek').mockRejectedValueOnce(new Error('failure'))
    const { user } = renderRoutine()
    await user.click(await more())
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo guardar el cambio. Probá de nuevo.')
  })
})
