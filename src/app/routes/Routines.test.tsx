import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Routines } from './Routines'
import { repos, renderScreen, resetDb, seedRoutine } from '../../test/renderScreen'
import { sampleDraft } from '../../data/testFixtures'
import { parseRoutineCsv } from '../../domain/csv/parse'
import { exportBackup } from '../../data/backupService'
import { shareOrDownload } from '../../lib/share'
import { db } from '../../data/db'
import { CloudProvider } from '../../data/CloudProvider'
import { ApiError } from '../../data/sync/client'
import { syncNow } from '../../data/sync/engine'
import { startScheduler } from '../../data/sync/scheduler'
import { createFakeServer, type FakeApi, type FakeServer } from '../../data/sync/fakeServer'

vi.mock('../../lib/share', () => ({ shareOrDownload: vi.fn() }))
const share = vi.mocked(shareOrDownload)

const VALID_CSV = [
  'dia,titulo_dia,aviso_dia,bloque,ejercicio,series,reps,tempo,carga,descanso_seg,grupo,notas,alternativas',
  'Lunes,Gym A,,Fuerza,Back Squat,4,5,,,120,,,',
  'Lunes,,,Accesorios,Press Militar,3,8-10,,,,,,Press con mancuernas :: si el hombro molesta',
  'Martes,,,Pecho,Press Banca,4,6,,,120,,,',
].join('\r\n')

const csvFile = (text: string, name = 'rutina-noviembre.csv') => new File([text], name, { type: 'text/csv' })
const jsonFile = (text: string, name = 'respaldo.json') => new File([text], name, { type: 'application/json' })

/** Elige un archivo recién cuando la pantalla terminó de cargar (hasta entonces las acciones están bloqueadas). */
async function choose(user: ReturnType<typeof userEvent.setup>, label: string, file: File) {
  const input = await screen.findByLabelText(label)
  await waitFor(() => expect(input).toBeEnabled())
  await user.upload(input, file)
}

function renderRoutines() {
  return renderScreen('/rutinas', { '/rutinas': <Routines /> })
}

beforeEach(async () => {
  await resetDb()
  share.mockReset()
})
afterEach(() => vi.restoreAllMocks())

describe('importar una rutina', () => {
  test('importar un CSV válido muestra la vista previa y al guardar queda como rutina activa', async () => {
    const { user } = renderRoutines()
    await screen.findByRole('heading', { name: 'Mis rutinas' })
    expect(await screen.findByText('Todavía no tenés rutinas.')).toBeInTheDocument()

    await choose(user, 'Archivo CSV de la rutina', csvFile(VALID_CSV))

    expect(await screen.findByText('2 días · 3 bloques · 3 ejercicios')).toBeInTheDocument()
    expect(screen.getByLabelText('Nombre de la rutina')).toHaveValue('Rutina noviembre')
    expect(await repos.routines.list()).toHaveLength(0)

    await user.clear(screen.getByLabelText('Nombre de la rutina'))
    await user.type(screen.getByLabelText('Nombre de la rutina'), 'Noviembre')
    await user.type(screen.getByLabelText('Duración en semanas (opcional)'), '6')
    await user.click(screen.getByRole('button', { name: 'Guardar rutina' }))

    expect(await screen.findByText('Rutina guardada. Ahora es tu rutina activa.')).toBeInTheDocument()
    const tree = await repos.routines.getActiveTree()
    expect(tree?.routine.name).toBe('Noviembre')
    expect(tree?.routine.durationWeeks).toBe(6)
    expect(tree?.days.map((d) => d.items.length)).toEqual([2, 1])
    expect(await screen.findByText('Activa')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Guardar rutina' })).not.toBeInTheDocument()
  })

  test('importar un CSV con errores los lista por fila y no guarda nada', async () => {
    const bad = [
      'dia,bloque,ejercicio,series,reps',
      'Lunes,Fuerza,Back Squat,cuatro,5',
      'Lunes,Fuerza,Press,3,8',
      'Lunes,Fuerza,,3,8',
    ].join('\n')
    const { user } = renderRoutines()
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
    const { user } = renderRoutines()
    await choose(user, 'Archivo CSV de la rutina', csvFile('dia,bloque\nLunes,Fuerza'))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('Al archivo le falta la columna "ejercicio".')).toBeInTheDocument()
    expect(await repos.routines.list()).toHaveLength(0)
  })

  test('una columna desconocida se avisa en la vista previa', async () => {
    const { user } = renderRoutines()
    await choose(user, 'Archivo CSV de la rutina', csvFile(`${VALID_CSV.replace('notas', 'comentarios')}`))
    expect(await screen.findByText('Se ignoró la columna "comentarios".')).toBeInTheDocument()
  })

  test('un CSV guardado en Windows-1252 con ";" (Excel en español) se lee con sus tildes', async () => {
    const csv = [
      'dia;bloque;ejercicio;series;reps',
      'Lunes;Fuerza;Sentadilla búlgara;3;8',
    ].join('\r\n')
    const { user } = renderRoutines()
    await choose(user, 'Archivo CSV de la rutina', new File([Buffer.from(csv, 'latin1')], 'excel.csv', { type: 'text/csv' }))
    await user.click(await screen.findByRole('button', { name: 'Guardar rutina' }))
    await screen.findByText('Rutina guardada. Ahora es tu rutina activa.')
    const tree = await repos.routines.getActiveTree()
    expect(tree?.days[0].items[0].name).toBe('Sentadilla búlgara')
  })

  test('un CSV UTF-8 con BOM se lee igual', async () => {
    const csv = '\ufeffdia,bloque,ejercicio,series,reps\nLunes,Fuerza,Sentadilla búlgara,3,8'
    const { user } = renderRoutines()
    await choose(user, 'Archivo CSV de la rutina', new File([Buffer.from(csv, 'utf8')], 'bom.csv', { type: 'text/csv' }))
    await user.click(await screen.findByRole('button', { name: 'Guardar rutina' }))
    await screen.findByText('Rutina guardada. Ahora es tu rutina activa.')
    expect((await repos.routines.getActiveTree())?.days[0].items[0].name).toBe('Sentadilla búlgara')
  })

  test('si el texto sigue con caracteres rotos, se rechaza con un mensaje claro y no se guarda nada', async () => {
    const csv = 'dia,bloque,ejercicio,series,reps\nLunes,Fuerza,Sentadilla b\ufffdlgara,3,8'
    const { user } = renderRoutines()
    await choose(user, 'Archivo CSV de la rutina', new File([Buffer.from(csv, 'utf8')], 'roto.csv', { type: 'text/csv' }))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('No pude leer las tildes del archivo. Guardalo como CSV UTF-8 y volvé a elegirlo.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Guardar rutina' })).not.toBeInTheDocument()
    expect(await repos.routines.list()).toHaveLength(0)
  })

  test('una duración que no es un número entero de semanas impide guardar', async () => {
    const { user } = renderRoutines()
    await choose(user, 'Archivo CSV de la rutina', csvFile(VALID_CSV))
    await user.type(await screen.findByLabelText('Duración en semanas (opcional)'), '0')
    expect(screen.getByText('La duración tiene que ser un número entero de semanas, 1 o más.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar rutina' })).toBeDisabled()
  })
})

describe('rutina activa y anteriores', () => {
  test('Exportar CSV comparte dentro del toque, sin esperar nada', async () => {
    await seedRoutine()
    share.mockResolvedValue('shared')
    renderRoutines()
    fireEvent.click(await screen.findByRole('button', { name: 'Exportar CSV' }))
    expect(share).toHaveBeenCalledTimes(1)
  })

  test('Bajar ejemplo comparte el CSV de ejemplo dentro del toque (ya no es un enlace de descarga)', async () => {
    share.mockResolvedValue('downloaded')
    renderRoutines()
    fireEvent.click(await screen.findByRole('button', { name: 'Bajar ejemplo' }))
    expect(share).toHaveBeenCalledTimes(1)
    const file = share.mock.calls[0][0]
    expect(file.name).toBe('ejemplo-rutina.csv')
    const parsed = parseRoutineCsv(await file.text())
    expect(parsed.ok).toBe(true)
    expect(await screen.findByText('Se descargó ejemplo-rutina.csv')).toBeInTheDocument()
  })

  test('Exportar CSV comparte un archivo que vuelve a importarse igual', async () => {
    await seedRoutine()
    share.mockResolvedValue('shared')
    const { user } = renderRoutines()

    await user.click(await screen.findByRole('button', { name: 'Exportar CSV' }))

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1))
    const file = share.mock.calls[0][0]
    expect(file.name).toBe('Rutina 5 días.csv')
    const parsed = parseRoutineCsv(await file.text())
    expect(parsed.ok && parsed.draft).toEqual(sampleDraft())
  })

  test('muestra la activa con sus conteos y activar una anterior la cambia', async () => {
    const first = await repos.routines.importDraft(sampleDraft(), 'Rutina vieja')
    await seedRoutine()
    const { user } = renderRoutines()

    expect(await screen.findByText(/Importada el .* · 2 días · 5 ejercicios/)).toBeInTheDocument()
    const anterior = screen.getByText('Rutina vieja').closest('li')!
    expect(within(anterior).getByText('Todavía sin sesiones')).toBeInTheDocument()

    await user.click(within(anterior).getByRole('button', { name: 'Activar' }))
    await waitFor(async () => expect((await repos.routines.getActiveTree())?.routine.id).toBe(first.id))
    expect(await screen.findByText('Rutina 5 días', { selector: 'span' })).toBeInTheDocument()
  })

  test('si no se puede activar una rutina, lo avisa', async () => {
    await repos.routines.importDraft(sampleDraft(), 'Rutina vieja')
    await seedRoutine()
    vi.spyOn(repos.routines, 'activate').mockRejectedValue(new Error('falla'))
    const { user } = renderRoutines()
    await screen.findByText(/Importada el/)
    await user.click(within(screen.getByText('Rutina vieja').closest('li')!).getByRole('button', { name: 'Activar' }))
    expect(await screen.findByText('No se pudo activar la rutina')).toBeInTheDocument()
  })

  test('si no se puede guardar la duración, lo avisa', async () => {
    await seedRoutine()
    vi.spyOn(repos.routines, 'setDuration').mockRejectedValue(new Error('falla'))
    const { user } = renderRoutines()
    await user.type(await screen.findByLabelText('Duración en semanas'), '8')
    await user.tab()
    expect(await screen.findByText('No se pudo guardar la duración')).toBeInTheDocument()
  })

  test('las anteriores cuentan sus sesiones terminadas y dicen hasta cuándo se usaron', async () => {
    const { routine, tree } = await seedRoutine()
    const s = await repos.sessions.start(routine.id, tree.days[0].id)
    await repos.sessions.logSet({ sessionId: s.id, exerciseName: 'Back Squat', setNumber: 1, reps: 5, doneAt: new Date().toISOString() })
    await repos.sessions.finish(s.id, {})
    await repos.routines.importDraft(sampleDraft(), 'Rutina nueva')
    renderRoutines()
    expect(await screen.findByText(/Usada hasta el .* · 1 sesión/)).toBeInTheDocument()
  })

  test('la duración se edita y se guarda; vacía vuelve a "Sin duración"', async () => {
    const { routine } = await seedRoutine()
    const { user } = renderRoutines()
    const input = await screen.findByLabelText('Duración en semanas')
    expect(input).toHaveValue('')
    expect(input).toHaveAttribute('placeholder', 'Sin duración')

    await user.type(input, '8')
    await user.tab()
    await waitFor(async () => expect((await repos.routines.getTree(routine.id))?.routine.durationWeeks).toBe(8))

    await user.clear(screen.getByLabelText('Duración en semanas'))
    await user.tab()
    await waitFor(async () => expect((await repos.routines.getTree(routine.id))?.routine.durationWeeks).toBeUndefined())
  })

  test('lo que se cambia mientras la duración anterior se está guardando no se pierde', async () => {
    const { routine } = await seedRoutine()
    const original = repos.routines.setDuration.bind(repos.routines)
    let release!: () => void
    // El primer guardado queda en el aire hasta `release`; los siguientes hacen cola detrás, en orden.
    let queue = new Promise<void>((resolve) => { release = resolve })
    const save = vi.spyOn(repos.routines, 'setDuration').mockImplementation((id, weeks) => (queue = queue.then(() => original(id, weeks))))
    const { user } = renderRoutines()
    const input = await screen.findByLabelText('Duración en semanas')

    await user.type(input, '8')
    await user.tab()
    await user.clear(input)
    await user.tab()
    release()
    await queue

    expect(save.mock.calls.map(([, weeks]) => weeks)).toEqual([8, undefined])
    await waitFor(async () => expect((await repos.routines.getTree(routine.id))?.routine.durationWeeks).toBeUndefined())
    await waitFor(() => expect(input).toHaveValue(''))
  })

  test('si la duración guardada cambia, el campo la muestra sin volver a montarse', async () => {
    const { routine } = await seedRoutine()
    renderRoutines()
    const input = await screen.findByLabelText('Duración en semanas')
    input.focus()

    await repos.routines.setDuration(routine.id, 5)

    await waitFor(() => expect(input).toHaveValue('5'))
    expect(input).toHaveFocus()
  })

  test('una duración inválida no se guarda y avisa', async () => {
    const { routine } = await seedRoutine()
    const { user } = renderRoutines()
    await user.type(await screen.findByLabelText('Duración en semanas'), '2,5')
    await user.tab()
    expect(await screen.findByText('Poné un número entero de semanas, 1 o más.')).toBeInTheDocument()
    expect((await repos.routines.getTree(routine.id))?.routine.durationWeeks).toBeUndefined()
  })

  test('muestra el formato del archivo con el botón del ejemplo', async () => {
    const { user } = renderRoutines()
    expect(await screen.findByRole('button', { name: 'Bajar ejemplo' })).toBeInTheDocument()
    expect(screen.queryByText('tempo')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Ver las 13 columnas' }))
    expect(screen.getByText('tempo')).toBeInTheDocument()
    expect(screen.getByText('descanso_seg')).toBeInTheDocument()
  })
})

describe('con una sesión abierta', () => {
  test('Importar, Activar y Restaurar están deshabilitados con "Terminá la sesión abierta para hacer esto"', async () => {
    const { routine, tree } = await seedRoutine()
    await repos.routines.importDraft(sampleDraft(), 'Rutina nueva')
    await repos.sessions.start(routine.id, tree.days[0].id)
    renderRoutines()

    expect(await screen.findByText('Terminá la sesión abierta para hacer esto')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Elegir archivo' })).toBeDisabled()
    expect(screen.getByLabelText('Archivo CSV de la rutina')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Activar' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Restaurar respaldo' })).toBeDisabled()
    expect(screen.getByLabelText('Archivo de respaldo')).toBeDisabled()
    expect(await screen.findByRole('button', { name: 'Hacer respaldo' })).toBeEnabled()
  })
})

describe('respaldo', () => {
  test('restaurar un archivo que no es respaldo muestra el mensaje y no cambia la lista de rutinas', async () => {
    await seedRoutine()
    const user = userEvent.setup({ applyAccept: false })
    renderScreen('/rutinas', { '/rutinas': <Routines /> })
    await screen.findByText('Rutina 5 días', { selector: 'span' })

    await choose(user, 'Archivo de respaldo', csvFile(VALID_CSV))

    expect(await screen.findByText('Este archivo no es un respaldo de la app.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reemplazar todos mis datos' })).not.toBeInTheDocument()
    expect(await repos.routines.list()).toHaveLength(1)
    expect(screen.getByText('Rutina 5 días', { selector: 'span' })).toBeInTheDocument()
  })

  test('un respaldo de una versión más nueva se rechaza con su mensaje y no toca los datos', async () => {
    await seedRoutine()
    const { user } = renderRoutines()
    await choose(user, 'Archivo de respaldo', jsonFile(JSON.stringify({ app: 'app-gimnasio', version: 2 })))
    expect(await screen.findByText('Este respaldo es de una versión más nueva de la app. Actualizala e intentá de nuevo.')).toBeInTheDocument()
    expect(await repos.routines.list()).toHaveLength(1)
  })

  test('un respaldo válido muestra los conteos y reemplaza todo recién al confirmar', async () => {
    const { routine, tree } = await seedRoutine()
    const s = await repos.sessions.start(routine.id, tree.days[0].id)
    await repos.sessions.logSet({ sessionId: s.id, itemId: tree.days[0].items[0].id, exerciseName: 'Back Squat', setNumber: 1, weightKg: 75, reps: 5, doneAt: new Date().toISOString() })
    await repos.sessions.finish(s.id, {})
    const backupText = JSON.stringify(await exportBackup())

    await db.setLogs.clear()
    await db.sessions.clear()
    await repos.routines.importDraft(sampleDraft(), 'Otra rutina')

    const { user } = renderRoutines()
    await screen.findByText('Otra rutina', { selector: 'span' })
    await choose(user, 'Archivo de respaldo', jsonFile(backupText))

    expect(await screen.findByText('El respaldo tiene 1 rutina, 1 sesión y 1 serie.')).toBeInTheDocument()
    expect(await screen.findByText('Hoy tenés en el teléfono 2 rutinas, 0 sesiones y 0 series.')).toBeInTheDocument()
    expect(await repos.routines.list()).toHaveLength(2)

    await user.click(screen.getByRole('button', { name: 'Reemplazar todos mis datos' }))

    expect(await screen.findByText('Listo: se restauraron tus datos.')).toBeInTheDocument()
    const routines = await repos.routines.list()
    expect(routines.map((r) => r.name)).toEqual(['Rutina 5 días'])
    expect(await repos.sessions.listFinished()).toHaveLength(1)
    expect(await screen.findByText('Último respaldo: hoy')).toBeInTheDocument()
  })

  test('cancelar la restauración no cambia nada', async () => {
    await seedRoutine()
    const backupText = JSON.stringify(await exportBackup())
    await repos.routines.importDraft(sampleDraft(), 'Otra')
    const { user } = renderRoutines()
    await choose(user, 'Archivo de respaldo', jsonFile(backupText))
    await user.click(await screen.findByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('button', { name: 'Reemplazar todos mis datos' })).not.toBeInTheDocument()
    expect(await repos.routines.list()).toHaveLength(2)
  })

  test('Hacer respaldo comparte el JSON del día y recién ahí anota el último respaldo', async () => {
    await seedRoutine()
    share.mockResolvedValueOnce('cancelled').mockResolvedValueOnce('shared')
    const { user } = renderRoutines()
    expect(await screen.findByText('Nunca hiciste un respaldo')).toBeInTheDocument()

    await user.click(await screen.findByRole('button', { name: 'Hacer respaldo' }))
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1))
    expect(screen.getByText('Nunca hiciste un respaldo')).toBeInTheDocument()
    expect(await repos.meta.get('lastBackupAt')).toBeUndefined()

    await user.click(await screen.findByRole('button', { name: 'Hacer respaldo' }))
    expect(await screen.findByText('Último respaldo: hoy')).toBeInTheDocument()
    const file = share.mock.calls[1][0]
    expect(file.name).toMatch(/^respaldo-gimnasio-\d{4}-\d{2}-\d{2}\.json$/)
    const saved = JSON.parse(await file.text())
    expect(saved.app).toBe('app-gimnasio')
    expect(saved.routines).toHaveLength(1)
    expect(await repos.meta.get('lastBackupAt')).toBeDefined()
  })

  test('mientras se arma el archivo el botón dice "Preparando…" y está deshabilitado', async () => {
    await seedRoutine()
    renderRoutines()
    const preparing = await screen.findByRole('button', { name: 'Preparando…' })
    expect(preparing).toBeDisabled()
    expect(await screen.findByRole('button', { name: 'Hacer respaldo' })).toBeEnabled()
  })

  test('el respaldo se comparte dentro del toque: share se llama sin esperar nada', async () => {
    await seedRoutine()
    share.mockResolvedValue('shared')
    renderRoutines()
    const button = await screen.findByRole('button', { name: 'Hacer respaldo' })
    fireEvent.click(button)
    expect(share).toHaveBeenCalledTimes(1) // inmediato, en el mismo turno del toque
    await screen.findByText('Último respaldo: hoy')
  })

  test('el archivo preparado se actualiza cuando cambian los datos', async () => {
    await seedRoutine()
    share.mockResolvedValue('cancelled')
    renderRoutines()
    await screen.findByRole('button', { name: 'Hacer respaldo' })
    await repos.routines.importDraft(sampleDraft(), 'Rutina agregada después')
    await waitFor(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Hacer respaldo' }))
      await waitFor(() => expect(share).toHaveBeenCalled())
      const saved = JSON.parse(await share.mock.calls[share.mock.calls.length - 1][0].text())
      expect(saved.routines).toHaveLength(2)
    })
  })

  test('si el respaldo solo se pudo descargar, lo dice y igual anota el respaldo', async () => {
    await seedRoutine()
    share.mockResolvedValue('downloaded')
    const { user } = renderRoutines()
    await user.click(await screen.findByRole('button', { name: 'Hacer respaldo' }))
    expect(await screen.findByText('Se descargó el respaldo. Guardalo en un lugar seguro.')).toBeInTheDocument()
    expect(await repos.meta.get('lastBackupAt')).toBeDefined()
  })

  test('si el último respaldo fue hace días lo dice', async () => {
    await repos.meta.set('lastBackupAt', new Date(Date.now() - 9 * 24 * 3600 * 1000).toISOString())
    renderRoutines()
    expect(await screen.findByText('Último respaldo: hace 9 días')).toBeInTheDocument()
  })
})

describe('el aviso al restaurar sin conectar', () => {
  const ADDS = 'Cuando vuelvas a conectar la nube, se suman los datos que haya ahí.'
  async function chooseBackup() {
    await seedRoutine()
    const backup = await exportBackup()
    const { user } = renderRoutines()
    await choose(user, 'Archivo de respaldo', jsonFile(JSON.stringify(backup)))
    await screen.findByRole('button', { name: 'Reemplazar todos mis datos' })
  }

  test('si el dispositivo nunca estuvo conectado dice que no se mezclan', async () => {
    await chooseBackup()
    expect(screen.getByText('Al restaurarlo se reemplazan todos los datos que hay ahora en este teléfono. No se mezclan.')).toBeInTheDocument()
    expect(screen.queryByText(ADDS, { exact: false })).not.toBeInTheDocument()
  })

  test('si ya estuvo conectado aclara que al reconectar se suman los de la nube', async () => {
    await db.snapshots.put({ id: 'antes-de-la-nube', createdAt: '2026-12-26T12:00:00.000Z', json: '{}' })
    await chooseBackup()
    expect(await screen.findByText(`Al restaurarlo se reemplazan todos los datos que hay ahora en este teléfono. ${ADDS}`)).toBeInTheDocument()
  })
})

describe('restaurar con la nube conectada', () => {
  let server: FakeServer
  let api: FakeApi

  beforeEach(async () => {
    server = createFakeServer()
    api = server.api()
    await seedRoutine()
    await repos.meta.set('cloudConnectedAt', new Date().toISOString())
  })

  /** Elige un respaldo (el de la rutina de ejemplo, renombrada) y devuelve el botón que lo aplica. */
  async function chooseBackup() {
    const backup = await exportBackup()
    backup.routines = backup.routines.map(r => ({ ...r, name: 'Del respaldo' }))
    const { user } = renderScreen('/rutinas', { '/rutinas': <CloudProvider api={api}><Routines /></CloudProvider> })
    await choose(user, 'Archivo de respaldo', jsonFile(JSON.stringify(backup)))
    return { user, button: await screen.findByRole('button', { name: 'Reemplazar todos mis datos' }) }
  }
  const names = async () => (await repos.routines.list()).map(r => r.name)

  test('restaurar conectado sincroniza antes y después, y avisa que cambia todos tus dispositivos', async () => {
    const { user, button } = await chooseBackup()
    expect(screen.getByText('Al restaurarlo se reemplazan los datos en todos tus dispositivos. No se mezclan.')).toBeInTheDocument()
    await user.click(button)
    expect(await screen.findByText('Listo: se restauraron tus datos.')).toBeInTheDocument()
    await waitFor(() => expect(server.live('routines')).toMatchObject([{ name: 'Del respaldo' }]))
    expect(api.requests.length).toBeGreaterThanOrEqual(2)
    expect(api.requests[0].changes.some(c => c.op === 'put' && (c.row as { name?: string }).name === 'Del respaldo')).toBe(false)
  })

  test.each([
    ['offline', 'Para restaurar con la nube conectada hace falta señal'],
    ['no_access', 'Este dispositivo se desconectó. Poné tu código de nuevo.'],
    ['update_required', 'Hay una versión nueva de la app. Cerrala y volvé a abrirla para sincronizar.'],
    ['server_error', 'El servidor no respondió. No se cambió nada. Probá de nuevo.'],
  ] as const)('restaurar conectado se bloquea si sincronizar da %s, con el texto de ese estado', async (kind, text) => {
    api.sync = async () => { throw new ApiError(kind) }
    const { user, button } = await chooseBackup()
    await user.click(button)
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
    expect(await names()).toEqual(['Rutina 5 días'])
  })

  test('si esa sincronización trae una sesión abierta, la restauración se cancela con el aviso de siempre y no borra nada', async () => {
    api.beforeServer = async () => {
      api.beforeServer = undefined
      const tree = (await repos.routines.getActiveTree())!
      await repos.sessions.start(tree.routine.id, tree.days[0].id) // como si bajara de otro dispositivo
    }
    const { user, button } = await chooseBackup()
    await user.click(button)
    expect(await screen.findByRole('alert')).toHaveTextContent('Terminá la sesión abierta para hacer esto')
    expect(await names()).toEqual(['Rutina 5 días'])
    expect(await db.sessions.count()).toBe(1)
  })

  test('un fallo de sincronización no interrumpe el registro de una serie', async () => {
    api.sync = async () => { throw new ApiError('server_error') }
    const tree = (await repos.routines.getActiveTree())!
    const session = await repos.sessions.start(tree.routine.id, tree.days[0].id)
    const item = tree.days[0].items[0]
    const stop = startScheduler(() => syncNow(db, api), db)
    try {
      await repos.sessions.logSet({ sessionId: session.id, itemId: item.id, exerciseName: item.name, setNumber: 1, reps: 5, doneAt: new Date().toISOString() })
      await waitFor(async () => expect(await repos.meta.get('syncProblem')).toBe('server_error'))
      await repos.sessions.logSet({ sessionId: session.id, itemId: item.id, exerciseName: item.name, setNumber: 2, reps: 5, doneAt: new Date().toISOString() })
      expect(await db.setLogs.count()).toBe(2)
      expect(await db.outbox.get(`setLogs:${session.id}:${item.id}:2`)).toBeDefined()
    } finally {
      stop()
    }
  })
})
