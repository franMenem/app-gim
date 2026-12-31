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

/** Lo que tarda una persona en leer la hoja: antes de eso, un toque es el segundo de un toque doble. */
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

describe('editar un ejercicio', () => {
  test('muestra los datos actuales del ejercicio', async () => {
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

  test('editar series y descanso y guardar actualiza el ejercicio', async () => {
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

  test('las series no bajan de 1', async () => {
    await repos.routines.updateItem({ ...press, sets: 2 })
    const { user } = renderEditor(press.id)
    await screen.findByLabelText('Nombre')
    await user.click(screen.getByRole('button', { name: 'Una serie menos' }))
    expect(screen.getByRole('button', { name: 'Una serie menos' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(async () => expect((await stored(press.id)).sets).toBe(1))
  })

  test('nombre vacío no deja guardar y muestra "Poné un nombre"', async () => {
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

  test('repeticiones vacías no dejan guardar: el CSV las exige', async () => {
    const { user } = renderEditor(press.id)
    await user.clear(await screen.findByLabelText('Repeticiones'))
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(screen.getByText('Poné las repeticiones')).toBeInTheDocument()
    expect((await stored(press.id)).reps).toBe('8-10')
  })

  test('los campos opcionales vacíos se guardan como ausentes', async () => {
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

describe('descanso', () => {
  test('"Otro" permite escribir los segundos y volver a tocar el elegido quita el cronómetro', async () => {
    const { user } = renderEditor(press.id)
    await screen.findByLabelText('Nombre')
    expect(screen.getByText('Sin cronómetro')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Otro' }))
    await user.type(screen.getByLabelText('Descanso en segundos'), '75')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(async () => expect((await stored(press.id)).restSeconds).toBe(75))
  })

  test('un descanso que no es de los rápidos abre "Otro" con su valor', async () => {
    await repos.routines.updateItem({ ...press, restSeconds: 75 })
    renderEditor(press.id)
    expect(await screen.findByLabelText('Descanso en segundos')).toHaveValue('75')
    expect(screen.getByRole('button', { name: 'Otro' })).toHaveAttribute('aria-pressed', 'true')
  })

  test('tocar de nuevo el descanso elegido lo quita', async () => {
    const { user } = renderEditor(squat.id)
    await user.click(await screen.findByRole('button', { name: '20 s' }))
    expect(screen.getByRole('button', { name: '20 s' })).toHaveAttribute('aria-pressed', 'false')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(async () => expect((await stored(squat.id)).restSeconds).toBeUndefined())
  })

  test('segundos que no son un número entero no dejan guardar', async () => {
    const { user } = renderEditor(press.id)
    await user.click(await screen.findByRole('button', { name: 'Otro' }))
    await user.type(screen.getByLabelText('Descanso en segundos'), '1,5')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(screen.getByText('Poné los segundos como un número entero')).toBeInTheDocument()
    expect((await stored(press.id)).restSeconds).toBeUndefined()
  })

  test('en el último ejercicio del par dice que es el descanso de la vuelta', async () => {
    renderEditor(jump.id)
    expect(await screen.findByText('Es el último del par: este descanso es el de la vuelta.')).toBeInTheDocument()
  })
})

describe('alternativas', () => {
  test('agregar una alternativa con nota la guarda como { name, note } y sin nota solo con el nombre', async () => {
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

    // todavía no se guardó nada
    expect((await stored(press.id)).alternatives).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(async () =>
      expect((await stored(press.id)).alternatives).toEqual([{ name: 'Press con mancuernas', note: 'si el hombro molesta' }, { name: 'Landmine press' }]),
    )
  })

  test('quitar una alternativa la saca de la lista al guardar', async () => {
    const { user } = renderEditor(squat.id)
    await user.click(await screen.findByRole('button', { name: 'Quitar Front Squat' }))
    expect(screen.queryByText('Front Squat')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(async () => expect((await stored(squat.id)).alternatives).toEqual([{ name: 'Goblet Squat' }]))
  })

  test('el nombre de la alternativa es obligatorio y no admite "|" ni "::" porque rompen el CSV', async () => {
    const { user } = renderEditor(press.id)
    await user.click(await screen.findByRole('button', { name: 'Agregar alternativa' }))
    await user.click(screen.getByRole('button', { name: 'Agregar' }))
    expect(screen.getByText('Poné el nombre de la alternativa')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Nombre de la alternativa'), 'Press | mancuernas')
    await user.click(screen.getByRole('button', { name: 'Agregar' }))
    expect(screen.getByText('El nombre no puede llevar "|" ni "::"')).toBeInTheDocument()
    expect(screen.queryByText('Press | mancuernas')).not.toBeInTheDocument()
  })

  test('cancelar descarta lo escrito en la alternativa', async () => {
    const { user } = renderEditor(press.id)
    await user.click(await screen.findByRole('button', { name: 'Agregar alternativa' }))
    await user.type(screen.getByLabelText('Nombre de la alternativa'), 'Algo')
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByLabelText('Nombre de la alternativa')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Agregar alternativa' })).toBeInTheDocument()
  })
})

describe('superserie', () => {
  test('ofrece suelto, los grupos del día y un grupo nuevo', async () => {
    renderEditor(press.id)
    const select = await screen.findByLabelText('Superserie')
    expect(select).toHaveValue('loose')
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Suelto',
      'Grupo A: Back Squat y Box Jump',
      'Nuevo grupo',
    ])
  })

  test('al elegir un grupo de texto largo lo muestra entero abajo y guarda el mismo grupo', async () => {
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

  test('con un grupo de texto corto también va entero abajo, porque en un teléfono angosto puede no entrar', async () => {
    renderEditor(squat.id)
    const select = await screen.findByLabelText('Superserie')
    expect(select).toHaveDisplayValue('Par A (con Box Jump)')
    expect(select).toHaveAccessibleDescription('Par A (con Box Jump)')
  })

  test('suelto o grupo nuevo no llevan nada abajo', async () => {
    const { user } = renderEditor(press.id)
    const select = await screen.findByLabelText('Superserie')
    expect(select).not.toHaveAccessibleDescription()
    await user.selectOptions(select, 'new')
    expect(select).not.toHaveAccessibleDescription()
  })

  test('pasar a un grupo existente toma el grupo y su bloque y deja la fila pegada al grupo', async () => {
    const { user } = renderEditor(press.id)
    await user.selectOptions(await screen.findByLabelText('Superserie'), 'group:A')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(async () => expect((await stored(press.id)).groupKey).toBe('A'))
    expect(await stored(press.id)).toMatchObject({ block: 'Fuerza', position: 2 })
  })

  test('pasar a suelto desde el medio de un grupo no parte el grupo', async () => {
    const third = await repos.routines.addItem(tree.days[0].id, { block: 'Fuerza', name: 'Remo', sets: 3, reps: '8', groupKey: 'A', alternatives: [] }, 1)
    // orden: Back Squat (A), Remo (A), Box Jump (A), Press Militar
    const { user } = renderEditor(third.id)
    await user.selectOptions(await screen.findByLabelText('Superserie'), 'loose')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(async () => expect('groupKey' in (await stored(third.id))).toBe(false))
    const order = (await repos.routines.getTree(tree.routine.id))!.days[0].items.map((i) => `${i.name}:${i.groupKey ?? '-'}`)
    expect(order).toEqual(['Back Squat:A', 'Box Jump:A', 'Remo:-', 'Press Militar:-'])
  })

  test('un grupo nuevo usa la primera letra libre', async () => {
    const { user } = renderEditor(press.id)
    await user.selectOptions(await screen.findByLabelText('Superserie'), 'new')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(async () => expect((await stored(press.id)).groupKey).toBe('B'))
  })
})

describe('quitar el ejercicio', () => {
  test('pide confirmar dentro de la pantalla y recién entonces lo quita de la rutina', async () => {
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

  test('el botón de cerrar vuelve a la rutina sin guardar nada', async () => {
    const { user, currentPath } = renderEditor(press.id)
    await user.type(await screen.findByLabelText('Nombre'), ' con barra')
    await user.click(screen.getByRole('link', { name: 'Volver sin guardar' }))
    expect(currentPath()).toBe('/rutina')
    expect((await stored(press.id)).name).toBe('Press Militar')
  })
})

describe('sesión abierta y casos raros', () => {
  test('con una sesión abierta no se puede editar y lo dice', async () => {
    await repos.sessions.start(tree.routine.id, tree.days[0].id)
    renderEditor(press.id)
    expect(await screen.findByText('Terminá la sesión abierta para hacer esto')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver a la sesión' })).toHaveAttribute('href', `/dia/${tree.days[0].id}`)
    expect(screen.queryByLabelText('Nombre')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).not.toBeInTheDocument()
  })

  test('si se abre una sesión mientras se edita, guardar no modifica nada', async () => {
    const { user } = renderEditor(press.id)
    await user.type(await screen.findByLabelText('Nombre'), ' con barra')
    await repos.sessions.start(tree.routine.id, tree.days[0].id)
    expect(await screen.findByText('Terminá la sesión abierta para hacer esto')).toBeInTheDocument()
    expect((await stored(press.id)).name).toBe('Press Militar')
  })

  test('un ejercicio que no existe lo dice y ofrece volver a la rutina', async () => {
    renderEditor('no-existe')
    expect(await screen.findByText('No encontramos ese ejercicio')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver a la rutina' })).toHaveAttribute('href', '/rutina')
  })

  test('mientras carga no muestra el formulario ni el error', () => {
    renderEditor(press.id)
    expect(screen.getByText('Cargando…')).toBeInTheDocument()
    expect(screen.queryByText('No encontramos ese ejercicio')).not.toBeInTheDocument()
  })

  test('si el ejercicio desaparece mientras se edita (otra pestaña) lo dice', async () => {
    renderEditor(press.id)
    await screen.findByLabelText('Nombre')
    await repos.routines.removeItem(press.id)
    expect(await screen.findByText('No encontramos ese ejercicio')).toBeInTheDocument()
  })

  test('si no se puede guardar avisa y no navega', async () => {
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

describe('ejercicio nuevo', () => {
  const dayItems = async (index: number) => (await repos.routines.getTree(tree.routine.id))!.days[index].items

  function renderNew(path = `/editar/nuevo?dia=${tree.days[1].id}`) {
    return renderScreen(path, { '/editar/:itemId': <EditItem />, '/rutina': <div>Pantalla de la rutina</div> })
  }

  test('abre el formulario vacío, sin guardar nada', async () => {
    renderNew()
    expect(await screen.findByRole('heading', { name: 'Nuevo ejercicio' })).toBeInTheDocument()
    expect(screen.getByLabelText('Nombre')).toHaveValue('')
    expect(screen.getByLabelText('Repeticiones')).toHaveValue('10')
    expect(within(screen.getByRole('group', { name: 'Series' })).getByText('3')).toBeInTheDocument()
    expect(screen.getByText('Martes · Pecho')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Quitar este ejercicio de la rutina' })).not.toBeInTheDocument()
    expect((await dayItems(1)).map((i) => i.name)).toEqual(['Press Banca', 'Plancha'])
  })

  test('salir sin guardar, con la cruz, no deja rastro', async () => {
    const { user, currentPath } = renderNew()
    await user.type(await screen.findByLabelText('Nombre'), 'Remo con mancuerna')
    await user.click(screen.getByRole('link', { name: 'Volver sin guardar' }))
    await waitFor(() => expect(currentPath()).toBe('/rutina'))
    expect((await dayItems(1)).map((i) => i.name)).toEqual(['Press Banca', 'Plancha'])
    expect((await dayItems(0)).map((i) => i.name)).toEqual(['Back Squat', 'Box Jump', 'Press Militar'])
  })

  test('Guardar cambios lo agrega al final del día, en el último bloque', async () => {
    const { user, currentPath } = renderNew()
    await user.type(await screen.findByLabelText('Nombre'), '  Remo con mancuerna ')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(currentPath()).toBe('/rutina'))
    const items = await dayItems(1)
    expect(items.map((i) => i.name)).toEqual(['Press Banca', 'Plancha', 'Remo con mancuerna'])
    expect(items[2]).toMatchObject({ block: 'Pecho', sets: 3, reps: '10', position: 2, alternatives: [] })
    expect('groupKey' in items[2]).toBe(false)
  })

  test('sin nombre no se guarda y lo pide', async () => {
    const { user, currentPath } = renderNew()
    await user.click(await screen.findByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Poné un nombre')).toBeInTheDocument()
    expect(currentPath()).toBe('/editar/nuevo')
    expect(await dayItems(1)).toHaveLength(2)
  })

  test('puede entrar a un par existente: queda pegado al grupo y toma su bloque', async () => {
    const { user } = renderNew(`/editar/nuevo?dia=${tree.days[0].id}`)
    await user.type(await screen.findByLabelText('Nombre'), 'Salto lateral')
    await user.selectOptions(screen.getByLabelText('Superserie'), 'group:A')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(async () => expect(await dayItems(0)).toHaveLength(4))
    const items = await dayItems(0)
    expect(items.map((i) => i.name)).toEqual(['Back Squat', 'Box Jump', 'Salto lateral', 'Press Militar'])
    expect(items[2]).toMatchObject({ groupKey: 'A', block: 'Fuerza' })
  })

  test('un día que no existe lo dice y ofrece volver', async () => {
    renderNew('/editar/nuevo?dia=fantasma')
    expect(await screen.findByText('No encontramos ese día')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver a la rutina' })).toBeInTheDocument()
  })

  test('si no se puede guardar avisa y no agrega nada', async () => {
    vi.spyOn(repos.routines, 'addItem').mockRejectedValue(new Error('falla'))
    const { user, currentPath } = renderNew()
    await user.type(await screen.findByLabelText('Nombre'), 'Remo')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('No se pudo guardar. Probá de nuevo.')).toBeInTheDocument()
    expect(currentPath()).toBe('/editar/nuevo')
    vi.restoreAllMocks()
    expect(await dayItems(1)).toHaveLength(2)
  })

  test('desde Rutina completa: Agregar ejercicio + Guardar suma el ejercicio al día elegido, y salir no deja nada', async () => {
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

test('la carga objetivo explica que puede ser un porcentaje', async () => {
  renderEditor(press.id)
  expect(await screen.findByLabelText('Carga objetivo')).toHaveAccessibleDescription(
    'Puede ser un porcentaje de tu RM: 75%, 70/75/80% (uno por serie) o Sem 1-2: 70% · Sem 3-4: 75%. La semana se elige en Rutina.',
  )
})

describe('avisos de un porcentaje por serie', () => {
  const load = () => screen.findByLabelText('Carga objetivo')
  const MORE = 'Hay 3 porcentajes y 4 series: las que sobran usan 80%.'
  const LOW = '¿5 % de tu RM? Revisá la carga'

  test('el lugar de los avisos ya está antes de que haya alguno, para que se anuncien', async () => {
    renderEditor(squat.id)
    await load()
    const notices = document.getElementById('ed-load-warnings')
    expect(notices).toHaveAttribute('aria-live', 'polite')
    expect(notices).toBeEmptyDOMElement()
  })

  test('el de cantidades sigue a la carga y a las series', async () => {
    // Back Squat tiene 4 series
    const { user } = renderEditor(squat.id)
    await user.clear(await load())
    await user.type(await load(), '70/75/80%')
    expect(screen.getByText(MORE)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Una serie menos' }))
    expect(screen.queryByText(/porcentajes y/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Una serie menos' }))
    expect(screen.getByText('Hay 3 porcentajes y 2 series: los de más no se usan.')).toBeInTheDocument()
  })

  test('el de valor bajo aparece solo o junto al otro, y no impide guardar', async () => {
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

describe('cambiar el nombre', () => {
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

  test('pregunta, y con "Sí" cambia en todos los días y conserva el historial', async () => {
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

  test('con "No, es otro" cambia solo ese ejercicio', async () => {
    const { user, currentPath } = await typeName(squat.id, 'Hack')
    await answer(user, /No, es otro ejercicio/)
    await waitFor(() => expect(currentPath()).toBe('/rutina'))
    expect((await stored(squat.id)).name).toBe('Hack')
    expect((await stored(second.id)).name).toBe('Back Squat')
    expect(await aliasTable()).toEqual([])
  })

  test('cancelar no guarda nada y deja lo escrito', async () => {
    const { user, currentPath } = await typeName(squat.id, 'Hack')
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Nombre')).toHaveValue('Hack')
    expect(currentPath()).toBe(`/editar/${squat.id}`)
    expect((await stored(squat.id)).name).toBe('Back Squat')
  })

  test('cambiar solo mayúsculas no pregunta', async () => {
    const { currentPath } = await typeName(squat.id, 'back squat')
    await waitFor(() => expect(currentPath()).toBe('/rutina'))
    expect((await stored(squat.id)).name).toBe('back squat')
    expect((await stored(second.id)).name).toBe('Back Squat')
  })

  test.each(['Uno | Dos', 'Uno :: Dos'])('rechaza el nombre "%s"', async (name) => {
    await typeName(squat.id, name)
    expect(await screen.findByText('El nombre no puede llevar "|" ni "::"')).toBeInTheDocument()
    expect((await stored(squat.id)).name).toBe('Back Squat')
  })

  test('sin tocar el nombre conserva el que llegó con el editor abierto', async () => {
    const { user, currentPath } = renderEditor(squat.id)
    await screen.findByLabelText('Nombre')
    await repos.routines.updateItem({ ...squat, name: 'Sentadilla', alternatives: [] })
    await user.click(screen.getByRole('button', { name: 'Una serie más' }))
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(currentPath()).toBe('/rutina'))
    expect(await stored(squat.id)).toMatchObject({ name: 'Sentadilla', alternatives: [], sets: 5 })
  })

  test('volver al nombre anterior no pregunta', async () => {
    const at = '2026-10-01T10:00:00.000Z'
    await db.exerciseAliases.add({ id: 'sentadila', fromName: 'Sentadila', toName: 'Back Squat', renamedAt: at, createdAt: at, updatedAt: at })
    const { currentPath } = await typeName(squat.id, 'Sentadila')
    await waitFor(() => expect(currentPath()).toBe('/rutina'))
    expect((await stored(second.id)).name).toBe('Sentadila')
  })
})
