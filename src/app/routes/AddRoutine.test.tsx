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

/** Chooses a file only once the screen has finished loading (until then the actions are locked). */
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

describe('importing a routine', () => {
  test('importing a valid CSV shows the preview and on saving it becomes the active routine', async () => {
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

  test('importing a CSV with errors lists them by row and saves nothing', async () => {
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

  test('a file error without a row (a column is missing) is shown too', async () => {
    const { user } = renderAdd()
    await choose(user, 'Archivo CSV de la rutina', csvFile('dia,bloque\nLunes,Fuerza'))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('Al archivo le falta la columna "ejercicio".')).toBeInTheDocument()
    expect(await repos.routines.list()).toHaveLength(0)
  })

  test('an unknown column is flagged in the preview', async () => {
    const { user } = renderAdd()
    await choose(user, 'Archivo CSV de la rutina', csvFile(`${VALID_CSV.replace('notas', 'comentarios')}`))
    expect(await screen.findByText('Se ignoró la columna "comentarios".')).toBeInTheDocument()
  })

  test('a Windows-1252 CSV with ";" (Excel in Spanish) is read with its accents', async () => {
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

  test('a UTF-8 CSV with BOM is read the same way', async () => {
    const csv = '\ufeffdia,bloque,ejercicio,series,reps\nLunes,Fuerza,Sentadilla búlgara,3,8'
    const { user } = renderAdd()
    await choose(user, 'Archivo CSV de la rutina', new File([Buffer.from(csv, 'utf8')], 'bom.csv', { type: 'text/csv' }))
    await user.click(await screen.findByRole('button', { name: 'Guardar rutina' }))
    await screen.findByText('Rutina guardada. Ya está en uso.')
    expect((await repos.routines.getActiveTree())?.days[0].items[0].name).toBe('Sentadilla búlgara')
  })

  test('if the text still has broken characters, it is rejected with a clear message and nothing is saved', async () => {
    const csv = 'dia,bloque,ejercicio,series,reps\nLunes,Fuerza,Sentadilla b\ufffdlgara,3,8'
    const { user } = renderAdd()
    await choose(user, 'Archivo CSV de la rutina', new File([Buffer.from(csv, 'utf8')], 'roto.csv', { type: 'text/csv' }))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('No pude leer las tildes del archivo. Guardalo como CSV UTF-8 y volvé a elegirlo.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Guardar rutina' })).not.toBeInTheDocument()
    expect(await repos.routines.list()).toHaveLength(0)
  })

  test('a duration that is not a whole number of weeks prevents saving', async () => {
    const { user } = renderAdd()
    await choose(user, 'Archivo CSV de la rutina', csvFile(VALID_CSV))
    await user.type(await screen.findByLabelText('Duración en semanas (opcional)'), '0')
    expect(screen.getByText('La duración tiene que ser un número entero de semanas, 1 o más.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar rutina' })).toBeDisabled()
  })
})

describe('adding a routine', () => {
  test('has the way back to "Mis rutinas"', () => {
    renderAdd()
    expect(screen.getByRole('link', { name: 'Volver a Mis rutinas' })).toHaveAttribute('href', '/rutinas')
  })

  test('two routines can be saved in a row without leaving the screen', async () => {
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

  test('with an open session it does not let you choose or save', async () => {
    const { routine, tree } = await seedRoutine()
    await repos.sessions.start(routine.id, tree.days[0].id)
    renderAdd()

    expect(await screen.findByText('Terminá la sesión abierta para hacer esto')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Elegir archivo' })).toBeDisabled()
    expect(screen.getByLabelText('Archivo CSV de la rutina')).toBeDisabled()
    expect(screen.getByRole('link', { name: 'Volver a la sesión' })).toHaveAttribute('href', `/dia/${tree.days[0].id}`)
  })

  test('if the session is opened with the preview on screen, it does not let you save either', async () => {
    const { routine, tree } = await seedRoutine()
    const { user } = renderAdd()
    await choose(user, 'Archivo CSV de la rutina', csvFile(VALID_CSV))
    const save = await screen.findByRole('button', { name: 'Guardar rutina' })
    await repos.sessions.start(routine.id, tree.days[0].id)
    await waitFor(() => expect(save).toBeDisabled())
  })
})

describe('the example and the format', () => {
  test('"Bajar un ejemplo" shares the example CSV within the tap (it is no longer a download link)', async () => {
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

  test('"Cómo se arma el archivo" expands and collapses the columns', async () => {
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
