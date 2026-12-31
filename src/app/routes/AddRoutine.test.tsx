import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AddRoutine } from './AddRoutine'
import { Routines } from './Routines'
import { repos, renderScreen, resetDb, seedRoutine } from '../../test/renderScreen'
import { CSV_COLUMNS } from '../../domain/csv/columns'
import { parseRoutineCsv } from '../../domain/csv/parse'
import { shareOrDownload } from '../../lib/share'

vi.mock('../../lib/share', () => ({ shareOrDownload: vi.fn() }))
const share = vi.mocked(shareOrDownload)

const VALID_CSV = [
  'dia,titulo_dia,aviso_dia,bloque,ejercicio,series,reps,tempo,carga,descanso_seg,grupo,notas,alternativas',
  'Lunes,Gym A,,Fuerza,Back Squat,4,5,,,120,,,',
  'Lunes,,,Accesorios,Press Militar,3,8-10,,,,,,Press con mancuernas :: si el hombro molesta',
  'Martes,,,Pecho,Press Banca,4,6,,,120,,,',
].join('\r\n')

const csvFile = (text: string, name = 'rutina-noviembre.csv') => new File([text], name, { type: 'text/csv' })

/** Elige un archivo recién cuando la pantalla terminó de cargar (hasta entonces las acciones están bloqueadas). */
async function choose(user: ReturnType<typeof userEvent.setup>, label: string, file: File) {
  const input = await screen.findByLabelText(label)
  await waitFor(() => expect(input).toBeEnabled())
  await user.upload(input, file)
}

function renderAdd() {
  return renderScreen('/rutinas/agregar', { '/rutinas/agregar': <AddRoutine />, '/rutinas': <Routines /> })
}

beforeEach(async () => {
  await resetDb()
  share.mockReset()
})
afterEach(() => vi.restoreAllMocks())

describe('importar una rutina', () => {
  test('importar un CSV válido muestra la vista previa y al guardar queda como rutina activa', async () => {
    const { user } = renderAdd()
    await screen.findByRole('heading', { name: 'Agregar rutina' })

    await choose(user, 'Archivo CSV de la rutina', csvFile(VALID_CSV))

    expect(await screen.findByText('2 días · 3 bloques · 3 ejercicios')).toBeInTheDocument()
    expect(screen.getByLabelText('Nombre de la rutina')).toHaveValue('Rutina noviembre')
    expect(await repos.routines.list()).toHaveLength(0)

    await user.clear(screen.getByLabelText('Nombre de la rutina'))
    await user.type(screen.getByLabelText('Nombre de la rutina'), 'Noviembre')
    await user.type(screen.getByLabelText('Duración en semanas (opcional)'), '6')
    await user.click(screen.getByRole('button', { name: 'Guardar rutina' }))

    expect(await screen.findByText('Rutina guardada. Ya está en uso.')).toBeInTheDocument()
    const tree = await repos.routines.getActiveTree()
    expect(tree?.routine.name).toBe('Noviembre')
    expect(tree?.routine.durationWeeks).toBe(6)
    expect(tree?.days.map((d) => d.items.length)).toEqual([2, 1])
    expect(screen.queryByRole('button', { name: 'Guardar rutina' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Ver mis rutinas' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Noviembre' })).toBeInTheDocument()
    expect(screen.getByText('En uso')).toBeInTheDocument()
  })

  test('importar un CSV con errores los lista por fila y no guarda nada', async () => {
    const bad = [
      'dia,bloque,ejercicio,series,reps',
      'Lunes,Fuerza,Back Squat,cuatro,5',
      'Lunes,Fuerza,Press,3,8',
      'Lunes,Fuerza,,3,8',
    ].join('\n')
    const { user } = renderAdd()
    await choose(user, 'Archivo CSV de la rutina', csvFile(bad))

    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('rutina-noviembre.csv tiene 2 errores')).toBeInTheDocument()
    expect(within(alert).getByText('Fila 2 · series tiene que ser un número entero mayor que 0 y dice "cuatro".')).toBeInTheDocument()
    expect(within(alert).getByText('Fila 4 · falta ejercicio.')).toBeInTheDocument()
    expect(within(alert).getByText('Corregí el archivo y volvé a elegirlo. No se guardó nada.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Guardar rutina' })).not.toBeInTheDocument()
    expect(await repos.routines.list()).toHaveLength(0)
  })

  test('un error de archivo sin fila (le falta una columna) también se muestra', async () => {
    const { user } = renderAdd()
    await choose(user, 'Archivo CSV de la rutina', csvFile('dia,bloque\nLunes,Fuerza'))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('Al archivo le falta la columna "ejercicio".')).toBeInTheDocument()
    expect(await repos.routines.list()).toHaveLength(0)
  })

  test('una columna desconocida se avisa en la vista previa', async () => {
    const { user } = renderAdd()
    await choose(user, 'Archivo CSV de la rutina', csvFile(`${VALID_CSV.replace('notas', 'comentarios')}`))
    expect(await screen.findByText('Se ignoró la columna "comentarios".')).toBeInTheDocument()
  })

  test('un CSV guardado en Windows-1252 con ";" (Excel en español) se lee con sus tildes', async () => {
    const csv = [
      'dia;bloque;ejercicio;series;reps',
      'Lunes;Fuerza;Sentadilla búlgara;3;8',
    ].join('\r\n')
    const { user } = renderAdd()
    await choose(user, 'Archivo CSV de la rutina', new File([Buffer.from(csv, 'latin1')], 'excel.csv', { type: 'text/csv' }))
    await user.click(await screen.findByRole('button', { name: 'Guardar rutina' }))
    await screen.findByText('Rutina guardada. Ya está en uso.')
    const tree = await repos.routines.getActiveTree()
    expect(tree?.days[0].items[0].name).toBe('Sentadilla búlgara')
  })

  test('un CSV UTF-8 con BOM se lee igual', async () => {
    const csv = '\ufeffdia,bloque,ejercicio,series,reps\nLunes,Fuerza,Sentadilla búlgara,3,8'
    const { user } = renderAdd()
    await choose(user, 'Archivo CSV de la rutina', new File([Buffer.from(csv, 'utf8')], 'bom.csv', { type: 'text/csv' }))
    await user.click(await screen.findByRole('button', { name: 'Guardar rutina' }))
    await screen.findByText('Rutina guardada. Ya está en uso.')
    expect((await repos.routines.getActiveTree())?.days[0].items[0].name).toBe('Sentadilla búlgara')
  })

  test('si el texto sigue con caracteres rotos, se rechaza con un mensaje claro y no se guarda nada', async () => {
    const csv = 'dia,bloque,ejercicio,series,reps\nLunes,Fuerza,Sentadilla b\ufffdlgara,3,8'
    const { user } = renderAdd()
    await choose(user, 'Archivo CSV de la rutina', new File([Buffer.from(csv, 'utf8')], 'roto.csv', { type: 'text/csv' }))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('No pude leer las tildes del archivo. Guardalo como CSV UTF-8 y volvé a elegirlo.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Guardar rutina' })).not.toBeInTheDocument()
    expect(await repos.routines.list()).toHaveLength(0)
  })

  test('una duración que no es un número entero de semanas impide guardar', async () => {
    const { user } = renderAdd()
    await choose(user, 'Archivo CSV de la rutina', csvFile(VALID_CSV))
    await user.type(await screen.findByLabelText('Duración en semanas (opcional)'), '0')
    expect(screen.getByText('La duración tiene que ser un número entero de semanas, 1 o más.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar rutina' })).toBeDisabled()
  })
})

describe('agregar rutina', () => {
  test('tiene el camino de vuelta a Mis rutinas', () => {
    renderAdd()
    expect(screen.getByRole('link', { name: 'Volver a Mis rutinas' })).toHaveAttribute('href', '/rutinas')
  })

  test('se pueden guardar dos rutinas seguidas sin salir de la pantalla', async () => {
    const { user, currentPath } = renderAdd()
    await choose(user, 'Archivo CSV de la rutina', csvFile(VALID_CSV, 'primera.csv'))
    await user.click(await screen.findByRole('button', { name: 'Guardar rutina' }))
    await screen.findByText('Rutina guardada. Ya está en uso.')

    await choose(user, 'Archivo CSV de la rutina', csvFile(VALID_CSV, 'segunda.csv'))
    expect(screen.queryByText('Rutina guardada. Ya está en uso.')).not.toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Guardar rutina' }))
    await screen.findByText('Rutina guardada. Ya está en uso.')

    expect((await repos.routines.list()).map((r) => r.name).sort()).toEqual(['Primera', 'Segunda'])
    expect((await repos.routines.getActiveTree())?.routine.name).toBe('Segunda')
    expect(currentPath()).toBe('/rutinas/agregar')
  })

  test('con una sesión abierta no deja elegir ni guardar', async () => {
    const { routine, tree } = await seedRoutine()
    await repos.sessions.start(routine.id, tree.days[0].id)
    renderAdd()

    expect(await screen.findByText('Terminá la sesión abierta para hacer esto')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Elegir archivo' })).toBeDisabled()
    expect(screen.getByLabelText('Archivo CSV de la rutina')).toBeDisabled()
    expect(screen.getByRole('link', { name: 'Volver a la sesión' })).toHaveAttribute('href', `/dia/${tree.days[0].id}`)
  })

  test('si la sesión se abre con la vista previa a la vista, tampoco deja guardar', async () => {
    const { routine, tree } = await seedRoutine()
    const { user } = renderAdd()
    await choose(user, 'Archivo CSV de la rutina', csvFile(VALID_CSV))
    const save = await screen.findByRole('button', { name: 'Guardar rutina' })
    await repos.sessions.start(routine.id, tree.days[0].id)
    await waitFor(() => expect(save).toBeDisabled())
  })
})

describe('el ejemplo y el formato', () => {
  test('Bajar un ejemplo comparte el CSV de ejemplo dentro del toque (ya no es un enlace de descarga)', async () => {
    share.mockResolvedValue('downloaded')
    renderAdd()
    fireEvent.click(screen.getByRole('button', { name: 'Bajar un ejemplo' }))
    expect(share).toHaveBeenCalledTimes(1)
    const file = share.mock.calls[0][0]
    expect(file.name).toBe('ejemplo-rutina.csv')
    expect(await screen.findByText('Se descargó ejemplo-rutina.csv')).toBeInTheDocument()
    const parsed = parseRoutineCsv(await file.text())
    expect(parsed.ok).toBe(true)
  })

  test('"Cómo se arma el archivo" despliega y cierra las columnas', async () => {
    const { user } = renderAdd()
    const row = screen.getByRole('button', { name: 'Cómo se arma el archivo' })
    expect(row).toHaveAccessibleDescription('Las 13 columnas, explicadas')
    expect(row).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('tempo')).not.toBeInTheDocument()

    await user.click(row)
    expect(row).toHaveAttribute('aria-expanded', 'true')
    for (const column of CSV_COLUMNS) expect(screen.getByText(column.name)).toBeInTheDocument()
    expect(screen.getAllByText('obligatorio')).toHaveLength(CSV_COLUMNS.filter((c) => c.required).length)

    await user.click(row)
    expect(screen.queryByText('tempo')).not.toBeInTheDocument()
  })
})
