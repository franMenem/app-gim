import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { EditItem } from './EditItem'
import { Routine } from './Routine'
import { repos, renderScreen, resetDb, seedRoutine } from '../../test/renderScreen'
import { db } from '../../data/db'
import { DOUBLE_TAP_MS } from '../../lib/touch'
import type { RoutineItem, RoutineTree } from '../../domain/types'

let tree: RoutineTree
let squat: RoutineItem, jump: RoutineItem, press: RoutineItem

const stored = async (id: string) => (await repos.routines.getItem(id))!

function renderEditor(itemId: string) {
  return renderScreen(`/editar/${itemId}`, {
    '/editar/:itemId': <EditItem />,
    '/rutina': <div>Pantalla de la rutina</div>,
    '/dia/:dayId': <div>Pantalla del día</div>,
  })
}

/** How long a person takes to read the sheet: before that, a tap is the second one of a double tap. */
async function answer(user: ReturnType<typeof renderEditor>['user'], name: RegExp) {
  const button = within(await screen.findByRole('dialog')).getByRole('button', { name })
  vi.spyOn(Date, 'now').mockReturnValue(new Date().getTime() + DOUBLE_TAP_MS + 1)
  await user.click(button)
  vi.mocked(Date.now).mockRestore()
}

beforeEach(async () => {
  await resetDb()
  ;({ tree } = await seedRoutine())
  ;[squat, jump, press] = tree.days[0].items
})

describe('editing an exercise', () => {
  test('shows the current data of the exercise', async () => {
    renderEditor(squat.id)
    expect(await screen.findByRole('heading', { name: 'Editar ejercicio' })).toBeInTheDocument()
    expect(screen.getByText('Lunes · Fuerza')).toBeInTheDocument()
    expect(screen.getByLabelText('Nombre')).toHaveValue('Back Squat')
    expect(within(screen.getByRole('group', { name: 'Series' })).getByText('4')).toBeInTheDocument()
    expect(screen.getByLabelText('Repeticiones')).toHaveValue('5')
    expect(screen.getByLabelText('Tempo')).toHaveValue('30X0')
    expect(screen.getByLabelText('Carga objetivo')).toHaveValue('75 kg')
    expect(screen.getByLabelText('Nota técnica')).toHaveValue('Profundidad completa')
    expect(screen.getByRole('button', { name: '20 s' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '45 s' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText('Es el primero del par: este descanso es el paso al Box Jump.')).toBeInTheDocument()
    expect(screen.getByText('Front Squat')).toBeInTheDocument()
    expect(screen.getByText('si la espalda molesta')).toBeInTheDocument()
  })

  test('editing sets and rest and saving updates the exercise', async () => {
    const { user, currentPath } = renderEditor(press.id)
    await screen.findByLabelText('Nombre')

    await user.click(screen.getByRole('button', { name: 'Una serie más' }))
    await user.click(screen.getByRole('button', { name: 'Una serie más' }))
    expect(within(screen.getByRole('group', { name: 'Series' })).getByText('5')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Una serie menos' }))
    await user.click(screen.getByRole('button', { name: '90 s' }))
    expect(screen.getByRole('button', { name: '90 s' })).toHaveAttribute('aria-pressed', 'true')
    await user.clear(screen.getByLabelText('Repeticiones'))
    await user.type(screen.getByLabelText('Repeticiones'), '6-8')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))

    await waitFor(() => expect(currentPath()).toBe('/rutina'))
    const saved = await stored(press.id)
    expect(saved).toMatchObject({ name: 'Press Militar', sets: 4, reps: '6-8', restSeconds: 90, position: press.position, dayId: press.dayId })
    expect(saved.createdAt).toBe(press.createdAt)
    expect(saved.updatedAt >= press.updatedAt).toBe(true)
  })

  test('sets do not go below 1', async () => {
    await repos.routines.updateItem({ ...press, sets: 2 })
    const { user } = renderEditor(press.id)
    await screen.findByLabelText('Nombre')
    await user.click(screen.getByRole('button', { name: 'Una serie menos' }))
    expect(screen.getByRole('button', { name: 'Una serie menos' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(async () => expect((await stored(press.id)).sets).toBe(1))
  })

  test('an empty name prevents saving and shows "Poné un nombre"', async () => {
    const { user, currentPath } = renderEditor(press.id)
    await user.clear(await screen.findByLabelText('Nombre'))
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))

    expect(screen.getByText('Poné un nombre')).toBeInTheDocument()
    expect(screen.getByLabelText('Nombre')).toHaveAttribute('aria-invalid', 'true')
    expect(currentPath()).toBe(`/editar/${press.id}`)
    expect((await stored(press.id)).name).toBe('Press Militar')

    await user.type(screen.getByLabelText('Nombre'), 'Press militar de pie')
    expect(screen.queryByText('Poné un nombre')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await answer(user, /No, es otro ejercicio/)
    await waitFor(() => expect(currentPath()).toBe('/rutina'))
    expect((await stored(press.id)).name).toBe('Press militar de pie')
  })

  test('empty reps prevent saving: the CSV requires them', async () => {
    const { user } = renderEditor(press.id)
    await user.clear(await screen.findByLabelText('Repeticiones'))
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(screen.getByText('Poné las repeticiones')).toBeInTheDocument()
    expect((await stored(press.id)).reps).toBe('8-10')
  })

  test('empty optional fields are saved as absent', async () => {
    const { user } = renderEditor(squat.id)
    await user.clear(await screen.findByLabelText('Tempo'))
    await user.clear(screen.getByLabelText('Carga objetivo'))
    await user.clear(screen.getByLabelText('Nota técnica'))
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(async () => expect((await stored(squat.id)).tempo).toBeUndefined())
    const saved = await stored(squat.id)
    expect('tempo' in saved || 'targetLoad' in saved || 'notes' in saved).toBe(false)
  })
})

describe('rest', () => {
  test('"Otro" lets you type the seconds, and tapping the chosen one again removes the timer', async () => {
    const { user } = renderEditor(press.id)
    await screen.findByLabelText('Nombre')
    expect(screen.getByText('Sin cronómetro')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Otro' }))
    await user.type(screen.getByLabelText('Descanso en segundos'), '75')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(async () => expect((await stored(press.id)).restSeconds).toBe(75))
  })

  test('a rest that is not one of the quick ones opens "Otro" with its value', async () => {
    await repos.routines.updateItem({ ...press, restSeconds: 75 })
    renderEditor(press.id)
    expect(await screen.findByLabelText('Descanso en segundos')).toHaveValue('75')
    expect(screen.getByRole('button', { name: 'Otro' })).toHaveAttribute('aria-pressed', 'true')
  })

  test('tapping the chosen rest again removes it', async () => {
    const { user } = renderEditor(squat.id)
    await user.click(await screen.findByRole('button', { name: '20 s' }))
    expect(screen.getByRole('button', { name: '20 s' })).toHaveAttribute('aria-pressed', 'false')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(async () => expect((await stored(squat.id)).restSeconds).toBeUndefined())
  })

  test('seconds that are not a whole number prevent saving', async () => {
    const { user } = renderEditor(press.id)
    await user.click(await screen.findByRole('button', { name: 'Otro' }))
    await user.type(screen.getByLabelText('Descanso en segundos'), '1,5')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(screen.getByText('Poné los segundos como un número entero')).toBeInTheDocument()
    expect((await stored(press.id)).restSeconds).toBeUndefined()
  })

  test('on the last exercise of the pair it says it is the rest of the round', async () => {
    renderEditor(jump.id)
    expect(await screen.findByText('Es el último del par: este descanso es el de la vuelta.')).toBeInTheDocument()
  })
})

describe('alternatives', () => {
  test('adding an alternative saves it as { name, note } with a note, and with only the name without one', async () => {
    const { user } = renderEditor(press.id)
    await screen.findByLabelText('Nombre')

    await user.click(screen.getByRole('button', { name: 'Agregar alternativa' }))
    await user.type(screen.getByLabelText('Nombre de la alternativa'), 'Press con mancuernas')
    await user.type(screen.getByLabelText('Nota de la alternativa (opcional)'), 'si el hombro molesta')
    await user.click(screen.getByRole('button', { name: 'Agregar' }))
    expect(screen.getByText('Press con mancuernas')).toBeInTheDocument()
    expect(screen.getByText('si el hombro molesta')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Agregar alternativa' }))
    await user.type(screen.getByLabelText('Nombre de la alternativa'), 'Landmine press')
    await user.click(screen.getByRole('button', { name: 'Agregar' }))

    // nothing was saved yet
    expect((await stored(press.id)).alternatives).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(async () =>
      expect((await stored(press.id)).alternatives).toEqual([{ name: 'Press con mancuernas', note: 'si el hombro molesta' }, { name: 'Landmine press' }]),
    )
  })

  test('removing an alternative takes it off the list on saving', async () => {
    const { user } = renderEditor(squat.id)
    await user.click(await screen.findByRole('button', { name: 'Quitar Front Squat' }))
    expect(screen.queryByText('Front Squat')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(async () => expect((await stored(squat.id)).alternatives).toEqual([{ name: 'Goblet Squat' }]))
  })

  test('the alternative name is required and allows neither "|" nor "::" because they break the CSV', async () => {
    const { user } = renderEditor(press.id)
    await user.click(await screen.findByRole('button', { name: 'Agregar alternativa' }))
    await user.click(screen.getByRole('button', { name: 'Agregar' }))
    expect(screen.getByText('Poné el nombre de la alternativa')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Nombre de la alternativa'), 'Press | mancuernas')
    await user.click(screen.getByRole('button', { name: 'Agregar' }))
    expect(screen.getByText('El nombre no puede llevar "|" ni "::"')).toBeInTheDocument()
    expect(screen.queryByText('Press | mancuernas')).not.toBeInTheDocument()
  })

  test('cancelling discards what was typed in the alternative', async () => {
    const { user } = renderEditor(press.id)
    await user.click(await screen.findByRole('button', { name: 'Agregar alternativa' }))
    await user.type(screen.getByLabelText('Nombre de la alternativa'), 'Algo')
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByLabelText('Nombre de la alternativa')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Agregar alternativa' })).toBeInTheDocument()
  })
})

describe('superset', () => {
  test("offers standalone, the day's groups and a new group", async () => {
    renderEditor(press.id)
    const select = await screen.findByLabelText('Superserie')
    expect(select).toHaveValue('loose')
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Suelto',
      'Grupo A: Back Squat y Box Jump',
      'Nuevo grupo',
    ])
  })

  test('choosing a group with a long text shows it in full below and saves the same group', async () => {
    const full = 'Superserie A (con Back Squat y Box Jump)'
    const { user } = renderEditor(press.id)
    const select = await screen.findByLabelText('Superserie')
    expect(screen.queryByText(full)).not.toBeInTheDocument()
    await user.selectOptions(select, 'group:A')
    expect(screen.getByText(full)).toBeVisible()
    expect(select).toHaveAccessibleDescription(full)
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(async () => expect((await stored(press.id)).groupKey).toBe('A'))
  })

  test('a group with a short text also goes in full below, because on a narrow phone it may not fit', async () => {
    renderEditor(squat.id)
    const select = await screen.findByLabelText('Superserie')
    expect(select).toHaveDisplayValue('Par A (con Box Jump)')
    expect(select).toHaveAccessibleDescription('Par A (con Box Jump)')
  })

  test('standalone or new group have nothing below', async () => {
    const { user } = renderEditor(press.id)
    const select = await screen.findByLabelText('Superserie')
    expect(select).not.toHaveAccessibleDescription()
    await user.selectOptions(select, 'new')
    expect(select).not.toHaveAccessibleDescription()
  })

  test('moving to an existing group takes the group and its block and leaves the row next to the group', async () => {
    const { user } = renderEditor(press.id)
    await user.selectOptions(await screen.findByLabelText('Superserie'), 'group:A')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(async () => expect((await stored(press.id)).groupKey).toBe('A'))
    expect(await stored(press.id)).toMatchObject({ block: 'Fuerza', position: 2 })
  })

  test('going standalone from the middle of a group does not split the group', async () => {
    const third = await repos.routines.addItem(tree.days[0].id, { block: 'Fuerza', name: 'Remo', sets: 3, reps: '8', groupKey: 'A', alternatives: [] }, 1)
    // order: Back Squat (A), Remo (A), Box Jump (A), Press Militar
    const { user } = renderEditor(third.id)
    await user.selectOptions(await screen.findByLabelText('Superserie'), 'loose')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(async () => expect('groupKey' in (await stored(third.id))).toBe(false))
    const order = (await repos.routines.getTree(tree.routine.id))!.days[0].items.map((i) => `${i.name}:${i.groupKey ?? '-'}`)
    expect(order).toEqual(['Back Squat:A', 'Box Jump:A', 'Remo:-', 'Press Militar:-'])
  })

  test('a new group uses the first free letter', async () => {
    const { user } = renderEditor(press.id)
    await user.selectOptions(await screen.findByLabelText('Superserie'), 'new')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(async () => expect((await stored(press.id)).groupKey).toBe('B'))
  })
})

describe('removing the exercise', () => {
  test('asks to confirm on screen and only then removes it from the routine', async () => {
    const { user, currentPath } = renderEditor(press.id)
    await user.click(await screen.findByRole('button', { name: 'Quitar este ejercicio de la rutina' }))

    expect(screen.getByText('¿Quitar "Press Militar" de la rutina?')).toBeInTheDocument()
    expect(await repos.routines.getItem(press.id)).toBeDefined()
    await user.click(screen.getByRole('button', { name: 'No, dejarlo' }))
    expect(screen.queryByText('¿Quitar "Press Militar" de la rutina?')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Quitar este ejercicio de la rutina' }))
    await user.click(screen.getByRole('button', { name: 'Sí, quitar' }))
    await waitFor(() => expect(currentPath()).toBe('/rutina'))
    expect(await repos.routines.getItem(press.id)).toBeUndefined()
    expect((await repos.routines.getTree(tree.routine.id))!.days[0].items.map((i) => i.name)).toEqual(['Back Squat', 'Box Jump'])
  })

  test('the close button goes back to the routine without saving anything', async () => {
    const { user, currentPath } = renderEditor(press.id)
    await user.type(await screen.findByLabelText('Nombre'), ' con barra')
    await user.click(screen.getByRole('link', { name: 'Volver sin guardar' }))
    expect(currentPath()).toBe('/rutina')
    expect((await stored(press.id)).name).toBe('Press Militar')
  })
})

describe('open session and edge cases', () => {
  test('with an open session it cannot be edited, and it says so', async () => {
    await repos.sessions.start(tree.routine.id, tree.days[0].id)
    renderEditor(press.id)
    expect(await screen.findByText('Terminá la sesión abierta para hacer esto')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver a la sesión' })).toHaveAttribute('href', `/dia/${tree.days[0].id}`)
    expect(screen.queryByLabelText('Nombre')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).not.toBeInTheDocument()
  })

  test('if a session is opened while editing, saving modifies nothing', async () => {
    const { user } = renderEditor(press.id)
    await user.type(await screen.findByLabelText('Nombre'), ' con barra')
    await repos.sessions.start(tree.routine.id, tree.days[0].id)
    expect(await screen.findByText('Terminá la sesión abierta para hacer esto')).toBeInTheDocument()
    expect((await stored(press.id)).name).toBe('Press Militar')
  })

  test('an exercise that does not exist says so and offers to go back to the routine', async () => {
    renderEditor('no-existe')
    expect(await screen.findByText('No encontramos ese ejercicio')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver a la rutina' })).toHaveAttribute('href', '/rutina')
  })

  test('while loading it shows neither the form nor the error', () => {
    renderEditor(press.id)
    expect(screen.getByText('Cargando…')).toBeInTheDocument()
    expect(screen.queryByText('No encontramos ese ejercicio')).not.toBeInTheDocument()
  })

  test('if the exercise disappears while being edited (another tab) it says so', async () => {
    renderEditor(press.id)
    await screen.findByLabelText('Nombre')
    await repos.routines.removeItem(press.id)
    expect(await screen.findByText('No encontramos ese ejercicio')).toBeInTheDocument()
  })

  test('if it cannot be saved it warns and does not navigate', async () => {
    const failing = vi.spyOn(repos.routines, 'updateItem').mockRejectedValueOnce(new Error('disco lleno'))
    const { user, currentPath } = renderEditor(press.id)
    await screen.findByLabelText('Nombre')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo guardar. Probá de nuevo.')
    expect(currentPath()).toBe(`/editar/${press.id}`)
    failing.mockRestore()
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(currentPath()).toBe('/rutina'))
  })
})

describe('new exercise', () => {
  const dayItems = async (index: number) => (await repos.routines.getTree(tree.routine.id))!.days[index].items

  function renderNew(path = `/editar/nuevo?dia=${tree.days[1].id}`) {
    return renderScreen(path, { '/editar/:itemId': <EditItem />, '/rutina': <div>Pantalla de la rutina</div> })
  }

  test('opens the empty form, without saving anything', async () => {
    renderNew()
    expect(await screen.findByRole('heading', { name: 'Nuevo ejercicio' })).toBeInTheDocument()
    expect(screen.getByLabelText('Nombre')).toHaveValue('')
    expect(screen.getByLabelText('Repeticiones')).toHaveValue('10')
    expect(within(screen.getByRole('group', { name: 'Series' })).getByText('3')).toBeInTheDocument()
    expect(screen.getByText('Martes · Pecho')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Quitar este ejercicio de la rutina' })).not.toBeInTheDocument()
    expect((await dayItems(1)).map((i) => i.name)).toEqual(['Press Banca', 'Plancha'])
  })

  test('leaving without saving, with the close button, leaves no trace', async () => {
    const { user, currentPath } = renderNew()
    await user.type(await screen.findByLabelText('Nombre'), 'Remo con mancuerna')
    await user.click(screen.getByRole('link', { name: 'Volver sin guardar' }))
    await waitFor(() => expect(currentPath()).toBe('/rutina'))
    expect((await dayItems(1)).map((i) => i.name)).toEqual(['Press Banca', 'Plancha'])
    expect((await dayItems(0)).map((i) => i.name)).toEqual(['Back Squat', 'Box Jump', 'Press Militar'])
  })

  test('"Guardar cambios" adds it at the end of the day, in the last block', async () => {
    const { user, currentPath } = renderNew()
    await user.type(await screen.findByLabelText('Nombre'), '  Remo con mancuerna ')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(currentPath()).toBe('/rutina'))
    const items = await dayItems(1)
    expect(items.map((i) => i.name)).toEqual(['Press Banca', 'Plancha', 'Remo con mancuerna'])
    expect(items[2]).toMatchObject({ block: 'Pecho', sets: 3, reps: '10', position: 2, alternatives: [] })
    expect('groupKey' in items[2]).toBe(false)
  })

  test('without a name it is not saved and it asks for one', async () => {
    const { user, currentPath } = renderNew()
    await user.click(await screen.findByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Poné un nombre')).toBeInTheDocument()
    expect(currentPath()).toBe('/editar/nuevo')
    expect(await dayItems(1)).toHaveLength(2)
  })

  test('can join an existing pair: it sits next to the group and takes its block', async () => {
    const { user } = renderNew(`/editar/nuevo?dia=${tree.days[0].id}`)
    await user.type(await screen.findByLabelText('Nombre'), 'Salto lateral')
    await user.selectOptions(screen.getByLabelText('Superserie'), 'group:A')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(async () => expect(await dayItems(0)).toHaveLength(4))
    const items = await dayItems(0)
    expect(items.map((i) => i.name)).toEqual(['Back Squat', 'Box Jump', 'Salto lateral', 'Press Militar'])
    expect(items[2]).toMatchObject({ groupKey: 'A', block: 'Fuerza' })
  })

  test('a day that does not exist says so and offers to go back', async () => {
    renderNew('/editar/nuevo?dia=fantasma')
    expect(await screen.findByText('No encontramos ese día')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver a la rutina' })).toBeInTheDocument()
  })

  test('if it cannot be saved it warns and adds nothing', async () => {
    vi.spyOn(repos.routines, 'addItem').mockRejectedValue(new Error('falla'))
    const { user, currentPath } = renderNew()
    await user.type(await screen.findByLabelText('Nombre'), 'Remo')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('No se pudo guardar. Probá de nuevo.')).toBeInTheDocument()
    expect(currentPath()).toBe('/editar/nuevo')
    vi.restoreAllMocks()
    expect(await dayItems(1)).toHaveLength(2)
  })

  test('from the full routine: "Agregar ejercicio" + "Guardar" adds the exercise to the chosen day, and leaving adds nothing', async () => {
    const { user, currentPath } = renderScreen('/rutina', { '/rutina': <Routine />, '/editar/:itemId': <EditItem /> })
    await user.click(await screen.findByRole('button', { name: 'Editar' }))
    await user.click(within(screen.getByRole('region', { name: 'Martes' })).getByRole('button', { name: 'Agregar ejercicio' }))
    await user.click(await screen.findByRole('link', { name: 'Volver sin guardar' }))
    await waitFor(() => expect(currentPath()).toBe('/rutina'))
    expect(await dayItems(1)).toHaveLength(2)

    await user.click(await screen.findByRole('button', { name: 'Editar' }))
    await user.click(within(screen.getByRole('region', { name: 'Martes' })).getByRole('button', { name: 'Agregar ejercicio' }))
    await user.type(await screen.findByLabelText('Nombre'), 'Fondos')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(currentPath()).toBe('/rutina'))
    expect((await dayItems(1)).map((i) => i.name)).toEqual(['Press Banca', 'Plancha', 'Fondos'])
    expect(await dayItems(0)).toHaveLength(3)
  })
})

test('the target load explains that it can be a percentage', async () => {
  renderEditor(press.id)
  expect(await screen.findByLabelText('Carga objetivo')).toHaveAccessibleDescription(
    'Puede ser un porcentaje de tu RM: 75%, 70/75/80% (uno por serie) o Sem 1-2: 70% · Sem 3-4: 75%. La semana se elige en Rutina.',
  )
})

describe('warnings for a percentage per set', () => {
  const load = () => screen.findByLabelText('Carga objetivo')
  const MORE = 'Hay 3 porcentajes y 4 series: las que sobran usan 80%.'
  const LOW = '¿5 % de tu RM? Revisá la carga'

  test('the warnings area is already there before there is any, so they get announced', async () => {
    renderEditor(squat.id)
    await load()
    const notices = document.getElementById('ed-load-warnings')
    expect(notices).toHaveAttribute('aria-live', 'polite')
    expect(notices).toBeEmptyDOMElement()
  })

  test('the count warning follows the load and the sets', async () => {
    // Back Squat has 4 sets
    const { user } = renderEditor(squat.id)
    await user.clear(await load())
    await user.type(await load(), '70/75/80%')
    expect(screen.getByText(MORE)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Una serie menos' }))
    expect(screen.queryByText(/porcentajes y/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Una serie menos' }))
    expect(screen.getByText('Hay 3 porcentajes y 2 series: los de más no se usan.')).toBeInTheDocument()
  })

  test('the low value warning appears alone or with the other one, and does not prevent saving', async () => {
    const { user, currentPath } = renderEditor(squat.id)
    await user.clear(await load())
    await user.type(await load(), '5/75/80%')
    expect(screen.getByText(MORE)).toBeInTheDocument()
    expect(screen.getByText(LOW)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Una serie menos' }))
    expect(screen.queryByText(MORE)).not.toBeInTheDocument()
    expect(screen.getByText(LOW)).toBeInTheDocument()
    expect(await load()).toHaveAccessibleDescription(new RegExp('La semana se elige en Rutina\\..*Revisá la carga'))
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(currentPath()).toBe('/rutina'))
    expect((await stored(squat.id)).targetLoad).toBe('5/75/80%')
  })
})

describe('changing the name', () => {
  let second: RoutineItem

  beforeEach(async () => {
    second = await repos.routines.addItem(tree.days[1].id, { block: 'Pierna', name: 'Back Squat', sets: 3, reps: '5', alternatives: [] }, 0)
  })
  afterEach(() => vi.useRealTimers())

  async function typeName(itemId: string, name: string) {
    const screenOf = renderEditor(itemId)
    const field = await screen.findByLabelText('Nombre')
    await screenOf.user.clear(field)
    await screenOf.user.type(field, name)
    await screenOf.user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    return screenOf
  }

  const aliasTable = async () => (await repos.aliases.list()).map((a) => `${a.id}>${a.toName}`)

  test('asks, and with "Sí" changes it on every day and keeps the history', async () => {
    const { user, currentPath } = await typeName(squat.id, 'Sentadilla trasera')
    expect(await screen.findByRole('dialog', { name: 'Cambiaste el nombre' })).toBeInTheDocument()
    expect(screen.getByText('Se cambia en 2 lugares: Lunes y Martes.')).toBeInTheDocument()
    expect((await stored(squat.id)).name).toBe('Back Squat')
    await answer(user, /Sí, solo cambia el nombre/)
    await waitFor(() => expect(currentPath()).toBe('/rutina'))
    expect((await stored(squat.id)).name).toBe('Sentadilla trasera')
    expect((await stored(second.id)).name).toBe('Sentadilla trasera')
    expect(await aliasTable()).toEqual(['back squat>Sentadilla trasera'])
  })

  test('with "No, es otro" only that exercise changes', async () => {
    const { user, currentPath } = await typeName(squat.id, 'Hack')
    await answer(user, /No, es otro ejercicio/)
    await waitFor(() => expect(currentPath()).toBe('/rutina'))
    expect((await stored(squat.id)).name).toBe('Hack')
    expect((await stored(second.id)).name).toBe('Back Squat')
    expect(await aliasTable()).toEqual([])
  })

  test('cancelling saves nothing and keeps what was typed', async () => {
    const { user, currentPath } = await typeName(squat.id, 'Hack')
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Nombre')).toHaveValue('Hack')
    expect(currentPath()).toBe(`/editar/${squat.id}`)
    expect((await stored(squat.id)).name).toBe('Back Squat')
  })

  test('changing only the capitalisation does not ask', async () => {
    const { currentPath } = await typeName(squat.id, 'back squat')
    await waitFor(() => expect(currentPath()).toBe('/rutina'))
    expect((await stored(squat.id)).name).toBe('back squat')
    expect((await stored(second.id)).name).toBe('Back Squat')
  })

  test.each(['Uno | Dos', 'Uno :: Dos'])('rejects the name "%s"', async (name) => {
    await typeName(squat.id, name)
    expect(await screen.findByText('El nombre no puede llevar "|" ni "::"')).toBeInTheDocument()
    expect((await stored(squat.id)).name).toBe('Back Squat')
  })

  test('without touching the name it keeps the one that arrived with the editor open', async () => {
    const { user, currentPath } = renderEditor(squat.id)
    await screen.findByLabelText('Nombre')
    await repos.routines.updateItem({ ...squat, name: 'Sentadilla', alternatives: [] })
    await user.click(screen.getByRole('button', { name: 'Una serie más' }))
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(currentPath()).toBe('/rutina'))
    expect(await stored(squat.id)).toMatchObject({ name: 'Sentadilla', alternatives: [], sets: 5 })
  })

  test('going back to the previous name does not ask', async () => {
    const at = '2026-10-01T10:00:00.000Z'
    await db.exerciseAliases.add({ id: 'sentadila', fromName: 'Sentadila', toName: 'Back Squat', renamedAt: at, createdAt: at, updatedAt: at })
    const { currentPath } = await typeName(squat.id, 'Sentadila')
    await waitFor(() => expect(currentPath()).toBe('/rutina'))
    expect((await stored(second.id)).name).toBe('Sentadila')
  })
})
