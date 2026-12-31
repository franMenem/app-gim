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

/* Datos inventados. */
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

describe('desde Hoy', () => {
  test('pide nombre y fecha de hoy, muestra el ritmo, guarda y vuelve', async () => {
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

  test('un doble toque en Guardar anota una sola', async () => {
    const { currentPath } = render()
    await ready()
    fireEvent.change(field('Nombre'), { target: { value: 'Rodaje' } })
    fireEvent.change(field('Distancia (km)'), { target: { value: '5' } })
    fireEvent.click(save())
    fireEvent.click(save())
    await waitFor(() => expect(currentPath()).toBe('/'))
    expect(await stored()).toHaveLength(1)
  })

  test('cada texto de error, y no guarda nada', async () => {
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

  test('la coma y los dos puntos en el tiempo no se borran: dan error', async () => {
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

  test('los atajos van del nombre usado hace menos al de hace más', async () => {
    await past({ name: 'Ronda lunar', day: '2026-12-01' })
    await past({ name: 'Cuestas', day: '2026-12-10' })
    await past({ name: 'Rodaje', day: '2026-12-05' })
    await past({ name: 'Ronda lunar', day: '2026-12-20' })
    render()
    await ready()
    const chips = screen.getAllByRole('button', { name: /^(Ronda lunar|Cuestas|Rodaje)$/ })
    expect(chips.map((c) => c.textContent)).toEqual(['Ronda lunar', 'Cuestas', 'Rodaje'])
  })

  test('si falla al guardar lo dice y se puede reintentar', async () => {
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

  test('los nombres usados son atajos y traen el tipo, la cantidad y la pausa, con "La vez pasada"', async () => {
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

  test('la precarga se aplica al salir del nombre y no pisa lo tocado', async () => {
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

  test('el tope de 100 pasadas', async () => {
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

  test('una por una copia lo escrito arriba, oculta el resumen y la lista manda', async () => {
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

  test('?de=dia sin sesión se comporta como desde Hoy', async () => {
    render('/correr/nueva?de=dia')
    await ready()
    expect(screen.queryByLabelText('¿Qué ejercicio era?')).not.toBeInTheDocument()
    expect(field('Fecha')).toHaveValue(today())
  })
})

describe('desde un día', () => {
  const path = '/correr/nueva?de=dia'

  test('sin fecha; preselecciona el único con carreras, dice cuántas series marca, guarda hoy y las tilda', async () => {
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

  test('sin candidato hay que elegir; una serie, todas hechas y Ninguno', async () => {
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

  test('dos opciones con el mismo nombre se distinguen por el bloque', async () => {
    await startDay([item('Ronda lunar', 1, '10 min', 'Entrada en calor'), item('Ronda lunar', 3)])
    await past()
    render(path)
    await ready()
    expect([...select().options].map((o) => o.textContent))
      .toEqual(['Elegí uno', 'Ronda lunar (Entrada en calor)', 'Ronda lunar (Principal)', 'Ninguno'])
    expect(select().value).toBe('')
  })

  test('un nombre largo se acorta en el selector, se muestra entero abajo y se guarda entero', async () => {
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

  test('si la sesión desaparece no se pierde lo escrito y se guarda con el nombre efectivo, sin tildar', async () => {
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

  test('si el elegido se borra de la rutina, queda "Ninguno" con el campo Nombre y lo escrito', async () => {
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

  test('con el nombre cambiado preselecciona, precarga y muestra la vez pasada', async () => {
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

describe('editar', () => {
  test('abre con lo guardado, completo, sin precarga ni "La vez pasada", y guarda el cambio', async () => {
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

  test('pasadas iguales abren en el resumen; distintas, en la lista', async () => {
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

  test('una con la lista de pasadas vacía se abre y se puede arreglar', async () => {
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

  test('el nombre cambiado se muestra actual y, sin tocarlo, se conserva el guardado', async () => {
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

  test('borrar pide confirmación', async () => {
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

  test('borrada por la sincronización mientras se edita: vuelve a Carrera y no la revive', async () => {
    const run = await past()
    const { user, currentPath } = render(`/correr/${run.id}`)
    await ready()
    await act(() => applyRemote(db, [{ table: 'runs', op: 'delete', id: run.id, updatedAt: '2999-01-01T00:00:00.000Z' }], 1))
    expect(field('Nombre')).toHaveValue('Ronda lunar')
    await user.click(save())
    await waitFor(() => expect(currentPath()).toBe('/correr'))
    expect(await db.runs.count()).toBe(0)
  })

  test('una que no existe va a Carrera', async () => {
    const { currentPath } = render('/correr/no-existe')
    await waitFor(() => expect(currentPath()).toBe('/correr'))
  })
})
