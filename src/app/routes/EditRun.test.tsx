import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { EditRun } from './EditRun'
import { db } from '../../data/db'
import { applyRemote } from '../../data/sync/apply'
import { renderScreen, repos, resetDb } from '../../test/renderScreen'
import { localDay } from '../../domain/reminders'
import { swap } from '../../domain/overrides'
import { formatShortDate, parseDay } from '../../lib/format'
import type { RoutineDraft, RoutineTree, Session } from '../../domain/types'

/* Made-up data. */
const item = (name: string, sets = 3, reps = '400 m', block = 'Principal') => ({ block, name, sets, reps, alternatives: [] })
const draft = (items = [item('Movilidad', 2, '10', 'Entrada en calor'), item('Ronda lunar', 8), item('Remo')]): RoutineDraft =>
  ({ days: [{ name: 'Lunes', items }] })

const routes = { '/': <div>Inicio</div>, '/correr': <div>Pantalla Carrera</div>, '/correr/nueva': <EditRun />, '/correr/:id': <EditRun /> }
const render = (path = '/correr/nueva') => renderScreen(path, routes)

const today = () => localDay(new Date())
const save = () => screen.getByRole('button', { name: 'Guardar' })
const field = (label: string) => screen.getByLabelText(label)
const button = (name: string) => screen.getByRole('button', { name })
const ready = () => screen.findByRole('button', { name: 'Guardar' })
const alerted = async (text: string) => expect(await screen.findByRole('alert')).toHaveTextContent(text)
const stored = () => repos.runs.list()
const select = () => screen.getByLabelText('¿Qué ejercicio era?') as HTMLSelectElement

let tree: RoutineTree
let session: Session

async function startDay(items?: Parameters<typeof draft>[0]) {
  const routine = await repos.routines.importDraft(draft(items), 'R')
  tree = (await repos.routines.getTree(routine.id))!
  session = await repos.sessions.start(routine.id, tree.days[0].id)
}

const past = (fields: object = {}) =>
  repos.runs.save({ day: '2026-12-22', name: 'Ronda lunar', intervals: Array.from({ length: 6 }, () => ({ distanceMeters: 400, durationSeconds: 105 })), restSeconds: 90, ...fields })

beforeEach(resetDb)
afterEach(() => vi.restoreAllMocks())

describe('from Today', () => {
  test("asks for a name and today's date, shows the pace, saves and goes back", async () => {
    const { user, currentPath } = render()
    await ready()
    expect(screen.getByRole('heading', { name: 'Anotar carrera' })).toBeInTheDocument()
    expect(screen.queryByLabelText('¿Qué ejercicio era?')).not.toBeInTheDocument()
    expect(field('Fecha')).toHaveValue(today())
    await user.type(field('Nombre'), ' Rodaje ')
    await user.type(field('Distancia (km)'), '5')
    await user.type(field('Minutos'), '31')
    await user.type(field('Segundos'), '20')
    expect(screen.getByText('Ritmo: 6:16 /km')).toBeInTheDocument()
    await user.type(field('Nota (opcional)'), 'suave')
    await user.click(save())
    await waitFor(() => expect(currentPath()).toBe('/'))
    const [run] = await stored()
    expect(run).toEqual({
      id: run.id, createdAt: run.createdAt, updatedAt: run.updatedAt, day: today(), name: 'Rodaje', distanceMeters: 5000, durationSeconds: 1880, notes: 'suave',
    })
  })

  test('a double tap on "Guardar" logs only one', async () => {
    const { currentPath } = render()
    await ready()
    fireEvent.change(field('Nombre'), { target: { value: 'Rodaje' } })
    fireEvent.change(field('Distancia (km)'), { target: { value: '5' } })
    fireEvent.click(save())
    fireEvent.click(save())
    await waitFor(() => expect(currentPath()).toBe('/'))
    expect(await stored()).toHaveLength(1)
  })

  test('each error text, and it saves nothing', async () => {
    const { user } = render()
    await ready()
    await user.click(save())
    await alerted('Poné un nombre.')
    await user.type(field('Nombre'), 'Rodaje')
    fireEvent.change(field('Fecha'), { target: { value: '' } })
    await user.click(save())
    await alerted('Poné una fecha.')
    fireEvent.change(field('Fecha'), { target: { value: '2999-01-01' } })
    await user.click(save())
    await alerted('La fecha no puede ser futura.')
    fireEvent.change(field('Fecha'), { target: { value: today() } })
    await user.click(save())
    await alerted('Poné la distancia o el tiempo.')
    await user.type(field('Distancia (km)'), '0')
    await user.click(save())
    await alerted('La distancia y el tiempo tienen que ser mayores que 0.')
    await user.clear(field('Distancia (km)'))
    await user.type(field('Distancia (km)'), 'x')
    await user.click(save())
    await alerted('Escribí la distancia con números, por ejemplo 5,2.')
    await user.clear(field('Distancia (km)'))
    await user.type(field('Segundos'), '75')
    await user.click(save())
    await alerted('Los segundos van de 0 a 59.')

    await user.click(button('Pasadas'))
    await user.clear(field('Segundos'))
    await user.type(field('Cada una (m)'), '1.000')
    await user.click(save())
    await alerted('Escribí los metros sin puntos ni comas, por ejemplo 400.')
    await user.clear(field('Cada una (m)'))
    await user.type(field('Cada una (m)'), '400')
    await user.type(field('Pausa (seg)'), '1,5')
    await user.click(save())
    await alerted('La pausa va en segundos enteros.')
    expect(await stored()).toEqual([])
  })

  test('commas and colons in the time are not stripped: they give an error', async () => {
    const { user } = render()
    await ready()
    await user.type(field('Nombre'), 'Rodaje')
    await user.type(field('Minutos'), '31,5')
    expect(field('Minutos')).toHaveValue('31,5')
    await user.click(save())
    await alerted('Escribí los minutos y los segundos con números enteros, por ejemplo 1 y 45.')
    await user.clear(field('Minutos'))
    await user.type(field('Segundos'), '1:45')
    expect(field('Segundos')).toHaveValue('1:45')
    await user.click(save())
    await alerted('Escribí los minutos y los segundos con números enteros, por ejemplo 1 y 45.')
    expect(await stored()).toEqual([])
  })

  test('the shortcuts go from the most recently used name to the least recently used', async () => {
    await past({ name: 'Ronda lunar', day: '2026-12-01' })
    await past({ name: 'Cuestas', day: '2026-12-10' })
    await past({ name: 'Rodaje', day: '2026-12-05' })
    await past({ name: 'Ronda lunar', day: '2026-12-20' })
    render()
    await ready()
    const chips = screen.getAllByRole('button', { name: /^(Ronda lunar|Cuestas|Rodaje)$/ })
    expect(chips.map((c) => c.textContent)).toEqual(['Ronda lunar', 'Cuestas', 'Rodaje'])
  })

  test('if saving fails it says so and it can be retried', async () => {
    const real = repos.runs.save
    const spy = vi.spyOn(repos.runs, 'save').mockRejectedValueOnce(new Error('sin lugar'))
    const { user, currentPath } = render()
    await ready()
    await user.type(field('Nombre'), 'Rodaje')
    await user.type(field('Distancia (km)'), '5')
    await user.click(save())
    await alerted('No se pudo guardar la carrera. Probá de nuevo.')
    spy.mockImplementation(real)
    await user.click(save())
    await waitFor(() => expect(currentPath()).toBe('/'))
  })

  test('used names are shortcuts and bring the type, the count and the rest, with "La vez pasada"', async () => {
    await past()
    const { user } = render()
    await ready()
    await user.click(button('Ronda lunar'))
    expect(field('Nombre')).toHaveValue('Ronda lunar')
    expect(button('Pasadas')).toHaveAttribute('aria-pressed', 'true')
    expect(within(screen.getByRole('group', { name: 'Cuántas' })).getByText('6')).toBeInTheDocument()
    expect(field('Pausa (seg)')).toHaveValue('90')
    expect(field('Cada una (m)')).toHaveValue('')
    expect(screen.getByText(`La vez pasada (${formatShortDate(parseDay('2026-12-22'))}): 6 × 400 m · 10:30 · 4:23 /km`)).toBeInTheDocument()
  })

  test('the prefill applies on leaving the name and does not overwrite what was touched', async () => {
    await past()
    const { user } = render()
    await ready()
    await user.type(field('Nombre'), 'ronda lunar')
    await user.tab()
    expect(field('Pausa (seg)')).toHaveValue('90')
    await user.clear(field('Nombre'))
    await user.type(field('Nombre'), 'Otra')
    await user.tab()
    expect(button('Seguida')).toHaveAttribute('aria-pressed', 'true')
    await user.type(field('Distancia (km)'), '2')
    await user.clear(field('Nombre'))
    await user.type(field('Nombre'), 'Ronda lunar')
    await user.tab()
    expect(button('Seguida')).toHaveAttribute('aria-pressed', 'true')
    expect(field('Distancia (km)')).toHaveValue('2')
  })

  test('the limit of 100 intervals', async () => {
    await past({ intervals: Array.from({ length: 100 }, () => ({ distanceMeters: 100 })) })
    const { user } = render()
    await ready()
    await user.click(button('Ronda lunar'))
    expect(button('Una pasada más')).toBeDisabled()
    await user.click(button('Cambiar una por una'))
    expect(button('+ Agregar pasada')).toBeDisabled()
    await user.click(button('Quitar pasada 100'))
    expect(button('+ Agregar pasada')).toBeEnabled()
  })

  test('one by one copies what was typed above, hides the summary and the list rules', async () => {
    const { user, currentPath } = render()
    await ready()
    await user.type(field('Nombre'), 'Series')
    await user.click(button('Pasadas'))
    expect(button('Una pasada menos')).toBeDisabled()
    for (let i = 0; i < 2; i++) await user.click(button('Una pasada más'))
    await user.type(field('Cada una (m)'), '400')
    await user.type(field('Minutos'), '1')
    await user.type(field('Segundos'), '45')
    await user.type(field('Pausa (seg)'), '90')
    expect(screen.getByText('Total: 1,2 km en 5:15 · 4:23 /km (sin pausas)')).toBeInTheDocument()
    await user.click(button('Cambiar una por una'))
    expect(screen.queryByRole('group', { name: 'Cuántas' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Cada una (m)')).not.toBeInTheDocument()
    expect(field('Pausa (seg)')).toHaveValue('90')
    const second = within(screen.getByRole('group', { name: 'Pasada 2' }))
    expect(second.getByLabelText('Metros')).toHaveValue('400')
    await user.clear(second.getByLabelText('Segundos'))
    await user.type(second.getByLabelText('Segundos'), '43')
    await user.click(button('Quitar pasada 3'))
    await user.click(button('+ Agregar pasada'))
    const added = within(screen.getByRole('group', { name: 'Pasada 3' }))
    await user.type(added.getByLabelText('Metros'), '200')
    await user.click(save())
    await waitFor(() => expect(currentPath()).toBe('/'))
    expect((await stored())[0]).toMatchObject({
      intervals: [{ distanceMeters: 400, durationSeconds: 105 }, { distanceMeters: 400, durationSeconds: 103 }, { distanceMeters: 200 }], restSeconds: 90,
    })
  })

  test('?de=dia without a session behaves like from Today', async () => {
    render('/correr/nueva?de=dia')
    await ready()
    expect(screen.queryByLabelText('¿Qué ejercicio era?')).not.toBeInTheDocument()
    expect(field('Fecha')).toHaveValue(today())
  })
})

describe('from a day', () => {
  const path = '/correr/nueva?de=dia'

  test('no date; preselects the only one with runs, says how many sets it marks, saves today and ticks them', async () => {
    await startDay()
    await past()
    const { user, currentPath } = render(path)
    await ready()
    expect(screen.queryByLabelText('Fecha')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Nombre')).not.toBeInTheDocument()
    expect(select().selectedOptions[0]).toHaveTextContent('Ronda lunar')
    expect([...select().options].map((o) => o.textContent)).toEqual(['Elegí uno', 'Movilidad', 'Ronda lunar', 'Remo', 'Ninguno'])
    expect(screen.getByText('Se van a marcar 8 series')).toBeInTheDocument()
    expect(field('Pausa (seg)')).toHaveValue('90')
    await user.type(field('Cada una (m)'), '400')
    await user.click(save())
    await waitFor(() => expect(currentPath()).toBe('/'))
    expect((await stored())[0]).toMatchObject({ day: today(), name: 'Ronda lunar' })
    expect(await db.setLogs.count()).toBe(8)
  })

  test('without a candidate you have to choose; one set, all done and "Ninguno"', async () => {
    await startDay([item('Vuelta larga', 1, '20 min'), item('Remo', 2)])
    await repos.sessions.logSet({ sessionId: session.id, itemId: tree.days[0].items[1].id, exerciseName: 'Remo', setNumber: 1, reps: 5, doneAt: new Date().toISOString() })
    await repos.sessions.logSet({ sessionId: session.id, itemId: tree.days[0].items[1].id, exerciseName: 'Remo', setNumber: 2, reps: 5, doneAt: new Date().toISOString() })
    const { user, currentPath } = render(path)
    await ready()
    await user.click(save())
    await alerted('Elegí el ejercicio.')
    await user.selectOptions(select(), 'Vuelta larga')
    expect(screen.getByText('Se va a marcar 1 serie')).toBeInTheDocument()
    await user.selectOptions(select(), 'Remo')
    expect(screen.getByText('Ya están todas hechas')).toBeInTheDocument()
    await user.selectOptions(select(), 'Ninguno')
    expect(screen.queryByText(/marcar|hechas/)).not.toBeInTheDocument()
    await user.click(save())
    await alerted('Poné un nombre.')
    await user.type(field('Nombre'), 'Rodaje')
    await user.type(field('Distancia (km)'), '3')
    await user.click(save())
    await waitFor(() => expect(currentPath()).toBe('/'))
    expect((await stored())[0]).toMatchObject({ name: 'Rodaje', distanceMeters: 3000 })
    expect(await db.setLogs.count()).toBe(2)
  })

  test('two options with the same name are told apart by the block', async () => {
    await startDay([item('Ronda lunar', 1, '10 min', 'Entrada en calor'), item('Ronda lunar', 3)])
    await past()
    render(path)
    await ready()
    expect([...select().options].map((o) => o.textContent))
      .toEqual(['Elegí uno', 'Ronda lunar (Entrada en calor)', 'Ronda lunar (Principal)', 'Ninguno'])
    expect(select().value).toBe('')
  })

  test('a long name is shortened in the selector, shown in full below and saved in full', async () => {
    const name = 'Ronda lunar con cambios de ritmo en la pista del barrio norte'
    await startDay([item(name, 8), item('Remo')])
    const { user, currentPath } = render(path)
    await ready()
    await user.selectOptions(select(), 'Ronda lunar con…el barrio norte')
    expect(screen.getByText(name)).toBeInTheDocument()
    await user.type(field('Distancia (km)'), '2')
    await user.click(save())
    await waitFor(() => expect(currentPath()).toBe('/'))
    expect((await stored())[0]).toMatchObject({ name })
  })

  test('if the session disappears what was typed is not lost and it is saved under the effective name, without ticking', async () => {
    await startDay()
    await repos.sessions.setOverrides(session.id, swap({ swaps: {}, joins: [] }, tree.days[0].items[1].id, 'Cuesta'))
    const { user, currentPath } = render(path)
    await ready()
    await user.selectOptions(select(), 'Cuesta')
    await user.type(field('Distancia (km)'), '2')
    await act(() => repos.sessions.discard(session.id))
    await waitFor(() => expect(screen.queryByText(/Se van a marcar/)).not.toBeInTheDocument())
    expect(field('Distancia (km)')).toHaveValue('2')
    await user.click(save())
    await waitFor(() => expect(currentPath()).toBe('/'))
    expect((await stored())[0]).toMatchObject({ name: 'Cuesta', distanceMeters: 2000 })
    expect(await db.setLogs.count()).toBe(0)
  })

  test('if the chosen one is deleted from the routine, it stays on "Ninguno" with the "Nombre" field and what was typed', async () => {
    await startDay()
    const { user, currentPath } = render(path)
    await ready()
    await user.selectOptions(select(), 'Remo')
    await user.type(field('Distancia (km)'), '2')
    await user.type(field('Nota (opcional)'), 'suave')
    await act(() => repos.routines.removeItem(tree.days[0].items[2].id))
    await waitFor(() => expect(select().selectedOptions[0]).toHaveTextContent('Ninguno'))
    expect(field('Nombre')).toHaveValue('')
    expect(field('Distancia (km)')).toHaveValue('2')
    expect(field('Nota (opcional)')).toHaveValue('suave')
    await user.type(field('Nombre'), 'Rodaje')
    await user.click(save())
    await waitFor(() => expect(currentPath()).toBe('/'))
    expect((await stored())[0]).toMatchObject({ name: 'Rodaje', distanceMeters: 2000, notes: 'suave' })
  })

  test('with the name changed it preselects, prefills and shows last time', async () => {
    await startDay()
    await past({ name: 'Ronda vieja' })
    const at = '2026-12-23T00:00:00.000Z'
    await db.exerciseAliases.put({ id: 'ronda vieja', fromName: 'Ronda vieja', toName: 'Ronda lunar', renamedAt: at, createdAt: at, updatedAt: at })
    render(path)
    await ready()
    expect(select().selectedOptions[0]).toHaveTextContent('Ronda lunar')
    expect(field('Pausa (seg)')).toHaveValue('90')
    expect(screen.getByText(/La vez pasada/)).toBeInTheDocument()
  })
})

describe('editing', () => {
  test('opens with what was saved, complete, without prefill or "La vez pasada", and saves the change', async () => {
    await past({ day: '2026-12-25' })
    const run = await repos.runs.save({ day: '2026-12-20', name: 'Ronda lunar', distanceMeters: 5250, durationSeconds: 1880 })
    const { user, currentPath } = render(`/correr/${run.id}`)
    await ready()
    expect(screen.getByRole('heading', { name: 'Editar carrera' })).toBeInTheDocument()
    expect(field('Fecha')).toHaveValue('2026-12-20')
    expect(field('Distancia (km)')).toHaveValue('5,25')
    expect(field('Minutos')).toHaveValue('31')
    expect(field('Segundos')).toHaveValue('20')
    expect(screen.queryByText(/La vez pasada/)).not.toBeInTheDocument()
    await user.clear(field('Nombre'))
    await user.type(field('Nombre'), 'Ronda lunar')
    await user.tab()
    expect(button('Seguida')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.change(field('Fecha'), { target: { value: '2999-01-01' } })
    await user.click(save())
    await alerted('La fecha no puede ser futura.')
    fireEvent.change(field('Fecha'), { target: { value: '2026-12-21' } })
    await user.click(save())
    await waitFor(() => expect(currentPath()).toBe('/'))
    expect(await repos.runs.get(run.id)).toMatchObject({ day: '2026-12-21', distanceMeters: 5250 })
  })

  test('equal intervals open in the summary; different ones, in the list', async () => {
    const same = await past()
    const view = render(`/correr/${same.id}`)
    await ready()
    expect(field('Cada una (m)')).toHaveValue('400')
    expect(field('Segundos')).toHaveValue('45')
    view.unmount()
    const different = await past({ intervals: [{ distanceMeters: 400 }, { durationSeconds: 60 }] })
    render(`/correr/${different.id}`)
    await ready()
    expect(screen.getByRole('group', { name: 'Pasada 2' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Cada una (m)')).not.toBeInTheDocument()
  })

  test('one with an empty interval list opens and can be fixed', async () => {
    const run = await past({ intervals: [] })
    const { user, currentPath } = render(`/correr/${run.id}`)
    await ready()
    await user.type(field('Distancia (km)'), '3')
    await user.click(save())
    await waitFor(() => expect(currentPath()).toBe('/'))
    const saved = (await repos.runs.get(run.id))!
    expect(saved.distanceMeters).toBe(3000)
    expect(saved).not.toHaveProperty('intervals')
  })

  test('the changed name is shown as the current one and, if untouched, the saved one is kept', async () => {
    const run = await past({ name: 'Ronda vieja' })
    const at = '2026-12-23T00:00:00.000Z'
    await db.exerciseAliases.put({ id: 'ronda vieja', fromName: 'Ronda vieja', toName: 'Ronda lunar', renamedAt: at, createdAt: at, updatedAt: at })
    const { user, currentPath } = render(`/correr/${run.id}`)
    await ready()
    expect(field('Nombre')).toHaveValue('Ronda lunar')
    await user.click(save())
    await waitFor(() => expect(currentPath()).toBe('/'))
    expect((await repos.runs.get(run.id))!.name).toBe('Ronda vieja')
  })

  test('deleting asks to confirm', async () => {
    const run = await past()
    const { user, currentPath } = render(`/correr/${run.id}`)
    await ready()
    await user.click(button('Borrar'))
    const dialog = within(screen.getByRole('dialog', { name: 'Borrar carrera' }))
    expect(dialog.getByText('¿Borrar esta carrera? Las series tildadas quedan como están.')).toBeInTheDocument()
    await user.click(dialog.getByRole('button', { name: 'Cancelar' }))
    expect(await stored()).toHaveLength(1)
    await user.click(button('Borrar'))
    await user.click(button('Sí, borrar'))
    await waitFor(() => expect(currentPath()).toBe('/'))
    expect(await stored()).toEqual([])
  })

  test('deleted by sync while being edited: goes back to Run and does not revive it', async () => {
    const run = await past()
    const { user, currentPath } = render(`/correr/${run.id}`)
    await ready()
    await act(() => applyRemote(db, [{ table: 'runs', op: 'delete', id: run.id, updatedAt: '2999-01-01T00:00:00.000Z' }], 1))
    expect(field('Nombre')).toHaveValue('Ronda lunar')
    await user.click(save())
    await waitFor(() => expect(currentPath()).toBe('/correr'))
    expect(await db.runs.count()).toBe(0)
  })

  test('one that does not exist goes to Run', async () => {
    const { currentPath } = render('/correr/no-existe')
    await waitFor(() => expect(currentPath()).toBe('/correr'))
  })
})
