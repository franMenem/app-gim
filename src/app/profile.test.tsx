/** Profile, injuries on closing and bodyweight exercises on each screen. All the data is made up. */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { Close } from './routes/Close'
import { Day } from './routes/Day'
import { History } from './routes/History'
import { Profile } from './routes/Profile'
import { Progress } from './routes/Progress'
import { Rest } from './routes/Rest'
import { Routine } from './routes/Routine'
import { repos, renderScreen, resetDb } from '../test/renderScreen'
import { db } from '../data/db'
import { localDay } from '../domain/reminders'
import type { RoutineDraft, RoutineTree, Session } from '../domain/types'
import { formatDayMonth } from '../lib/format'
import { DOUBLE_TAP_MS } from '../lib/touch'

const item = (name: string, targetLoad?: string) =>
  ({ block: 'Fuerza', name, sets: 2, reps: '5', alternatives: [], ...(targetLoad ? { targetLoad } : {}) })
const draft = (...items: ReturnType<typeof item>[]): RoutineDraft => ({ days: [{ name: 'Lunes', items }] })

let tree: RoutineTree
let session: Session

async function start(...items: ReturnType<typeof item>[]) {
  const routine = await repos.routines.importDraft(draft(...items), 'Rutina')
  tree = (await repos.routines.getTree(routine.id))!
  session = await repos.sessions.start(routine.id, tree.days[0].id)
}
/** "Dominadas" marked, 80 kg and a 1RM of 30 kg of added weight. */
async function pullUps({ countsBody = true, weightKg = 30 } = {}) {
  await repos.profile.setMarked('Dominadas', true)
  await repos.profile.setWeight(localDay(new Date()), 80)
  await repos.maxes.add({ exerciseName: 'Dominadas', weightKg, source: 'manual', ...(countsBody ? { countsBody } : {}) })
}
const LINE = '85% de tu RM: 110 kg en total. Hoy pesás 80 kg.'
const ZERO = 'Sin lastre, anotá 0 para que cuente.'
const HELP = 'Necesitarías unos 3 kg de ayuda (banda o máquina)'

function afterDoubleTap() {
  const now = Date.now.bind(Date)
  vi.spyOn(Date, 'now').mockImplementation(() => now() + DOUBLE_TAP_MS)
}

beforeEach(async () => {
  vi.restoreAllMocks()
  await resetDb()
})

describe('Perfil', () => {
  const open = () => renderScreen('/perfil', { '/perfil': <Profile /> })

  test('agrega, renombra, deja de preguntar y borra con confirmación', async () => {
    const { user } = open()
    expect(await screen.findByText('Si cargás una lesión, al terminar de entrenar te pregunto cómo quedó.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '+ Agregar lesión' }))
    await user.type(screen.getByLabelText('Nombre'), 'Hombro')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await user.click(await screen.findByRole('button', { name: 'Hombro' }))
    await user.clear(screen.getByLabelText('Nombre'))
    await user.type(screen.getByLabelText('Nombre'), 'Muñeca')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await user.click(await screen.findByRole('button', { name: 'Muñeca' }))
    await user.click(screen.getByRole('button', { name: 'Dejar de preguntar' }))
    await user.click(await screen.findByRole('button', { name: 'Sin preguntar: Muñeca' }))
    await user.click(screen.getByRole('button', { name: 'Borrar con sus respuestas' }))
    expect(screen.getByText('Se borra el nombre. No se puede deshacer.')).toBeInTheDocument()
    afterDoubleTap()
    await user.click(screen.getByRole('button', { name: 'Sí, borrar' }))
    await waitFor(async () => expect(await db.injuries.count()).toBe(0))
  })

  test('volver a preguntar con un nombre ocupado avisa', async () => {
    await repos.profile.addInjury('Codo')
    const [{ id }] = await repos.profile.injuries()
    await repos.profile.setInjuryActive(id, false)
    await repos.profile.addInjury('codo')
    const { user } = open()
    await user.click(await screen.findByRole('button', { name: 'Sin preguntar: Codo' }))
    await user.click(screen.getByRole('button', { name: 'Volver a preguntar' }))
    expect(await screen.findByText('Ya tenés una lesión activa con ese nombre.')).toBeInTheDocument()
  })

  test.each(['19', '401', 'x'])('no guarda un peso de %s', async (value) => {
    const { user } = open()
    await user.type(await screen.findByLabelText('Peso (kg)'), value)
    await user.click(screen.getByRole('button', { name: 'Guardar peso' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Escribí tu peso en kilos, entre 20 y 400.')
    expect(await db.bodyWeights.count()).toBe(0)
  })

  test('guarda el peso de hoy con coma y no acepta una fecha futura', async () => {
    const { user } = open()
    await user.type(await screen.findByLabelText('Peso (kg)'), '80,5')
    expect(screen.getByLabelText('Fecha')).toHaveAttribute('max', localDay(new Date()))
    await user.click(screen.getByRole('button', { name: 'Guardar peso' }))
    await waitFor(async () => expect(await db.bodyWeights.toArray()).toMatchObject([{ day: localDay(new Date()), kg: 80.5 }]))
  })

  test('al borrar pesos avisa distinto según queden o no', async () => {
    await repos.profile.setMarked('Dominadas', true)
    await repos.profile.setWeight('2026-01-01', 80)
    await repos.profile.setWeight('2026-01-02', 81)
    const { user } = open()
    await user.click(await screen.findByRole('button', { name: 'Borrar el peso de 81 kg' }))
    expect(screen.getByText('Pueden cambiar los kilos de tus ejercicios con peso corporal.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    await user.click(screen.getByRole('button', { name: 'Borrar todos mis pesos' }))
    expect(screen.getByText('Los porcentajes vuelven a calcularse solo sobre el lastre: los kilos van a cambiar, y los RM de 0 kg dejan de contar.')).toBeInTheDocument()
    afterDoubleTap()
    await user.click(screen.getByRole('button', { name: 'Sí, borrar' }))
    await waitFor(async () => expect(await db.bodyWeights.count()).toBe(0))
  })

  test('lista los ejercicios marcados y abrirlo no escribe en las sesiones', async () => {
    await start(item('Dominadas'))
    await repos.profile.setMarked('Dominadas', true)
    await db.outbox.clear()
    open()
    expect(await screen.findByRole('link', { name: 'Dominadas' })).toHaveAttribute('href', '/historial/dominadas')
    expect(await db.outbox.count()).toBe(0)
  })
})

describe('cierre', () => {
  const open = () => renderScreen('/cierre', { '/cierre': <Close />, '/': <div>Inicio</div>, '/dia/:dayId': <div>Día</div> })
  const log = () => repos.sessions.logSet({
    sessionId: session.id, itemId: tree.days[0].items[0].id, exerciseName: 'Remo', setNumber: 1, reps: 5, doneAt: new Date().toISOString(),
  })

  test('sin lesiones no pregunta por el dolor y la nota se guarda', async () => {
    await start(item('Remo'))
    await log()
    const { user } = open()
    await user.type(await screen.findByLabelText('Nota de la sesión'), 'bien')
    expect(screen.queryByText('¿Cómo quedaron las lesiones?')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Terminar sin responder' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Guardar y terminar' }))
    await waitFor(async () => expect(await db.sessions.get(session.id)).toMatchObject({ notes: 'bien' }))
    expect(await db.sessions.get(session.id)).not.toHaveProperty('pains')
  })

  test('pregunta por las activas y guarda cada respuesta en su lugar', async () => {
    await start(item('Remo'))
    await log()
    await repos.profile.addInjury('Hombro')
    await repos.profile.addInjury('Codo')
    const elbow = (await repos.profile.injuries()).find((i) => i.name === 'Codo')!
    await repos.profile.setInjuryActive(elbow.id, false)
    await db.injuries.add({ id: 'knee', name: 'Rodilla', isActive: true, createdAt: session.createdAt, updatedAt: session.createdAt })
    const { user } = open()
    await user.click(await screen.findByRole('button', { name: 'Subir dolor de hombro' }))
    await user.click(screen.getByRole('button', { name: 'Bajar dolor de rodilla' }))
    expect(screen.queryByRole('group', { name: 'Codo' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Guardar y terminar' }))
    const own = (await repos.profile.injuries()).find((i) => i.name === 'Hombro')!.id
    await waitFor(async () => expect(await db.sessions.get(session.id)).toMatchObject({ kneePain: 0, pains: { [own]: 1 } }))
  })

  test('propone el RM en lastre, con lo que cambia, y lo guarda contando el cuerpo', async () => {
    await pullUps({ weightKg: 10 })
    await start(item('Dominadas', '85%'))
    await new Promise((r) => setTimeout(r, 5))
    await repos.sessions.logSet({
      sessionId: session.id, itemId: tree.days[0].items[0].id, exerciseName: 'Dominadas', setNumber: 1, weightKg: 20, reps: 5,
      doneAt: new Date().toISOString(),
    })
    const { user } = open()
    const card = within(await screen.findByRole('listitem', { name: 'Dominadas' }))
    expect(card.getByText('10 → 36,5 kg')).toBeInTheDocument()
    await user.click(card.getByRole('button', { name: 'Actualizar' }))
    await waitFor(async () => expect((await repos.maxes.forExercise('dominadas'))[0]).toMatchObject({ weightKg: 36.5, countsBody: true }))
  })
})

describe('cierre con un peso que no es de hoy', () => {
  const open = () => renderScreen('/cierre', { '/cierre': <Close />, '/': <div>Inicio</div>, '/dia/:dayId': <div>Día</div> })

  /** One set of "Dominadas" and another of "Sentadilla" that propose raising their 1RM. */
  async function session_(day: string) {
    await repos.profile.setMarked('Dominadas', true)
    await repos.profile.setWeight(day, 80)
    await repos.maxes.add({ exerciseName: 'Dominadas', weightKg: 10, source: 'manual', countsBody: true })
    await repos.maxes.add({ exerciseName: 'Sentadilla', weightKg: 50, source: 'manual' })
    await start(item('Dominadas', '85%'), item('Sentadilla'))
    await new Promise((r) => setTimeout(r, 5))
    for (const [i, name, weightKg] of [[0, 'Dominadas', 20], [1, 'Sentadilla', 60]] as const) {
      await repos.sessions.logSet({
        sessionId: session.id, itemId: tree.days[0].items[i].id, exerciseName: name, setNumber: 1, weightKg, reps: 5,
        doneAt: new Date().toISOString(),
      })
    }
    return open()
  }
  const card = async (name = 'Dominadas') => within(await screen.findByRole('listitem', { name }))
  const saved = () => repos.maxes.forExercise('dominadas')

  test('dice qué peso usa y de cuándo, y si no es viejo deja actualizar', async () => {
    const day = daysAgo(30)
    await session_(day)
    const own = await card()
    expect(own.getByText(`Con tu peso de 80 kg, del ${dayText(day)}.`)).toBeInTheDocument()
    expect(own.getByRole('button', { name: 'Actualizar' })).toBeInTheDocument()
    expect((await card('Sentadilla')).queryByText(/Con tu peso/)).not.toBeInTheDocument()
  })

  test('con más de 30 días no deja actualizar sin el peso; las otras sí, y "Sigue igual" lo guarda', async () => {
    const day = daysAgo(31)
    const { user } = await session_(day)
    const own = await card()
    expect(own.getByText(`Tu último peso es de 80 kg, del ${dayText(day)}: hace más de un mes.`)).toBeInTheDocument()
    expect(own.queryByRole('button', { name: 'Actualizar' })).not.toBeInTheDocument()
    await user.click((await card('Sentadilla')).getByRole('button', { name: 'Actualizar' }))
    await waitFor(async () => expect(await repos.maxes.forExercise('sentadilla')).toHaveLength(2))
    expect(await saved()).toHaveLength(1)

    afterDoubleTap()
    await user.click(own.getByRole('button', { name: 'Sigue igual: 80 kg' }))
    expect(await own.findByText('Con tu peso de hoy: 80 kg.')).toBeInTheDocument()
    expect((await repos.profile.weights()).map((w) => [w.day, w.kg])).toEqual([[localDay(new Date()), 80], [day, 80]])
    // the second tap of a double tap cannot accept what appeared under the finger
    await user.click(own.getByRole('button', { name: 'Actualizar' }))
    expect(await saved()).toHaveLength(1)
    afterDoubleTap()
    await user.click(own.getByRole('button', { name: 'Actualizar' }))
    await waitFor(async () => expect((await saved())[0]).toMatchObject({ weightKg: 36.5, countsBody: true }))
  })

  test('escribir el peso de hoy recalcula la propuesta', async () => {
    const { user } = await session_(daysAgo(40))
    const own = await card()
    await user.click(own.getByRole('button', { name: 'Guardar peso' }))
    expect(own.getByRole('alert')).toHaveTextContent('Escribí tu peso en kilos, entre 20 y 400.')
    await user.type(own.getByLabelText('Tu peso de hoy (kg)'), '82')
    await user.click(own.getByRole('button', { name: 'Guardar peso' }))
    expect(await own.findByText('10 → 37 kg')).toBeInTheDocument()
    expect((await repos.profile.weights())[0]).toMatchObject({ day: localDay(new Date()), kg: 82 })
  })

  test('si con el peso de hoy ya no hay nada que proponer, la tarjeta lo dice en vez de irse', async () => {
    const day = daysAgo(40)
    const { user } = await session_(day)
    // the 1RM is from when they weighed 80: its total does not change with today's weight
    await db.exerciseMaxes.where('exerciseKey').equals('dominadas').modify({ setAt: `${day}T12:00:00.000Z` })
    const own = await card()
    await user.type(own.getByLabelText('Tu peso de hoy (kg)'), '50')
    await user.click(own.getByRole('button', { name: 'Guardar peso' }))
    afterDoubleTap()
    await user.click(own.getByRole('button', { name: 'Sí, está bien' }))
    expect(await own.findByText('Con tu peso de hoy ya no hay un RM nuevo para proponer.')).toBeInTheDocument()
    expect(own.getByText('Dominadas')).toBeInTheDocument()
    expect(own.queryByRole('button')).not.toBeInTheDocument()
    expect(await saved()).toHaveLength(1)
  })

  test('un peso muy distinto pide confirmar antes de guardarlo', async () => {
    const day = daysAgo(40)
    const { user } = await session_(day)
    const own = await card()
    await user.type(own.getByLabelText('Tu peso de hoy (kg)'), '95')
    await user.click(own.getByRole('button', { name: 'Guardar peso' }))
    expect(own.getByText(`El ${dayText(day)} anotaste 80 kg y ahora ponés 95 kg. ¿Está bien?`)).toBeInTheDocument()
    expect(await repos.profile.weights()).toHaveLength(1)
    afterDoubleTap()
    await user.click(own.getByRole('button', { name: 'Sí, está bien' }))
    await waitFor(async () => expect(await repos.profile.weights()).toHaveLength(2))
  })
})

describe('día, descanso y rutina', () => {
  const openDay = () => renderScreen(`/dia/${session.dayId}`, { '/dia/:dayId': <Day />, '/descanso': <div>Descanso</div> })

  test('85%: precarga 12,5 kg de lastre y muestra la línea del total', async () => {
    await pullUps()
    await start(item('Dominadas', '85%'))
    openDay()
    expect(await screen.findByText(LINE)).toBeInTheDocument()
    expect(screen.getAllByText('12,5 kg')[0]).toBeInTheDocument()
    expect(screen.queryByText(ZERO)).not.toBeInTheDocument()
  })

  test('70%: casilla vacía, sin lastre y la ayuda; tildarla no anota peso', async () => {
    await pullUps()
    await start(item('Dominadas', '70%'))
    const { user } = openDay()
    expect(await screen.findByText(HELP)).toBeInTheDocument()
    expect(screen.getByText('Sin lastre')).toBeInTheDocument()
    expect(screen.queryByText(ZERO)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Serie 1/ }))
    await waitFor(async () => expect(await db.setLogs.count()).toBe(1))
    expect((await db.setLogs.toArray())[0]).not.toHaveProperty('weightKg')
  })

  test('un RM solo de lastre se calcula como antes, avisa y ofrece revisarlo', async () => {
    await pullUps({ countsBody: false })
    await start(item('Dominadas', '85%'))
    const { user } = openDay()
    expect(await screen.findByText('85% de tu RM de 30 kg · Es solo del lastre.')).toBeInTheDocument()
    expect(screen.getAllByText('25 kg')[0]).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Revisar' }))
    expect(screen.getByLabelText('RM de lastre (kg)')).toHaveValue('30')
  })

  test('sin casillas con peso pide anotar 0, y sin peso corporal cargado lo avisa', async () => {
    await repos.profile.setMarked('Dominadas', true)
    await start(item('Dominadas'))
    openDay()
    expect(await screen.findByText(ZERO)).toBeInTheDocument()
    expect(screen.getByText('Cargá tu peso para contar tu cuerpo.')).toBeInTheDocument()
  })

  test('sin marcar no dice nada nuevo', async () => {
    await start(item('Dominadas'))
    openDay()
    await screen.findByRole('article', { name: 'Dominadas' })
    expect(screen.queryByText(ZERO)).not.toBeInTheDocument()
  })

  test('el descanso muestra la línea y la ayuda', async () => {
    await pullUps()
    await start(item('Dominadas', '70%'))
    await repos.meta.set('restEndAt', new Date(Date.now() + 60_000).toISOString())
    await repos.meta.set('restFor', '60')
    renderScreen('/descanso', { '/descanso': <Rest /> })
    expect(await screen.findByText('70% de tu RM: 110 kg en total. Hoy pesás 80 kg.')).toBeInTheDocument()
    expect(screen.getByText(HELP)).toBeInTheDocument()
    expect(screen.getByText('× 5')).toBeInTheDocument()
  })

  test('la rutina muestra los kilos y la línea', async () => {
    await pullUps()
    await repos.routines.importDraft(draft(item('Dominadas', '85%')), 'Rutina')
    renderScreen('/rutina', { '/rutina': <Routine /> })
    expect(await screen.findByText('Con tu RM: 12,5 kg')).toBeInTheDocument()
    expect(screen.getByText(LINE)).toBeInTheDocument()
  })
})

describe('pantalla del ejercicio y progreso', () => {
  const open = () => renderScreen('/historial/dominadas', { '/historial/:exerciseKey': <History /> })
  const card = async () => within(await screen.findByRole('region', { name: 'Tu RM' }))
  const saved = () => repos.maxes.forExercise('dominadas')
  const save = async (user: ReturnType<typeof open>['user']) => {
    afterDoubleTap()
    await user.click(screen.getByRole('button', { name: 'Guardar RM' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  }

  test('el interruptor marca y desmarca', async () => {
    const { user } = open()
    const toggle = await screen.findByRole('switch', { name: 'Con peso corporal' })
    await user.click(toggle)
    await waitFor(async () => expect(await db.bodyweightExercises.count()).toBe(1))
    await user.click(await screen.findByRole('switch', { name: 'Con peso corporal', checked: true }))
    await waitFor(async () => expect(await db.bodyweightExercises.count()).toBe(0))
  })

  test('muestra el lastre de hoy, el total y en "Tus RM" el peso de ese día', async () => {
    await pullUps()
    open()
    const max = await card()
    expect(max.getByText('30 kg de lastre')).toBeInTheDocument()
    expect(max.getByText('RM: 110 kg en total. Hoy pesás 80 kg.')).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'Tus RM' })).getByText('30 kg · con 80 kg ese día · 110 en total')).toBeInTheDocument()
  })

  test('"Cambiar" sin tocar el número no suma filas', async () => {
    await pullUps()
    const { user } = open()
    await user.click((await card()).getByRole('button', { name: 'Cambiar' }))
    expect(screen.getByLabelText('RM de lastre (kg)')).toHaveValue('30')
    await save(user)
    expect(await saved()).toHaveLength(1)
  })

  test('"Cambiar" con el total por debajo del peso guarda 0 y lo aclara', async () => {
    await pullUps({ weightKg: 0 })
    await repos.profile.setWeight('2026-01-01', 80)
    await repos.profile.setWeight(localDay(new Date()), 90)
    await db.exerciseMaxes.toCollection().modify({ setAt: '2026-01-02T12:00:00.000Z' })
    const { user } = open()
    expect((await card()).getByText('Te faltarían 10 kg de ayuda.')).toBeInTheDocument()
    await user.click((await card()).getByRole('button', { name: 'Cambiar' }))
    expect(screen.getByText('Guardar 0 quiere decir que tu máximo de hoy es tu propio peso.')).toBeInTheDocument()
    await save(user)
    expect((await saved())).toHaveLength(2)
    expect((await saved())[0]).toMatchObject({ weightKg: 0, countsBody: true })
  })

  test('"Revisar" guarda aunque el número no cambie, con el mismo origen', async () => {
    await pullUps({ countsBody: false })
    const { user } = open()
    expect((await card()).getByText('Este RM es solo del lastre: no cuenta tu peso.')).toBeInTheDocument()
    await user.click((await card()).getByRole('button', { name: 'Revisar' }))
    await save(user)
    expect((await saved())[0]).toMatchObject({ weightKg: 30, countsBody: true, source: 'manual' })
  })

  test('"Revisar" de un RM estimado ofrece el recalculado con series anteriores', async () => {
    await start(item('Dominadas'))
    await repos.sessions.logSet({
      sessionId: session.id, itemId: tree.days[0].items[0].id, exerciseName: 'Dominadas', setNumber: 1, weightKg: 10, reps: 5,
      doneAt: new Date(Date.now() - 3_600_000).toISOString(),
    })
    await repos.profile.setMarked('Dominadas', true)
    await repos.profile.setWeight(localDay(new Date()), 80)
    await repos.maxes.add({ exerciseName: 'Dominadas', weightKg: 11.5, source: 'estimated' })
    const { user } = open()
    await user.click((await card()).getByRole('button', { name: 'Revisar' }))
    await user.click(await screen.findByRole('button', { name: 'Usar 25 kg · estimado con 10 kg × 5' }))
    expect(screen.getByLabelText('RM de lastre (kg)')).toHaveValue('25')
    await save(user)
    expect((await saved())[0]).toMatchObject({ weightKg: 25, countsBody: true, source: 'estimated' })
  })

  test('sin peso cargado, escribirlo recalcula el estimado y lo guarda junto con el RM', async () => {
    await start(item('Dominadas'))
    await repos.sessions.logSet({
      sessionId: session.id, itemId: tree.days[0].items[0].id, exerciseName: 'Dominadas', setNumber: 1, weightKg: 10, reps: 5,
      doneAt: new Date().toISOString(),
    })
    await repos.profile.setMarked('Dominadas', true)
    const { user } = open()
    await user.click((await card()).getByRole('button', { name: 'Cargar RM' }))
    const field = screen.getByLabelText('RM de lastre (kg)')
    expect(field).toHaveValue('11,5')
    await user.type(screen.getByLabelText('Tu peso (kg)'), '80')
    expect(field).toHaveValue('25')
    await save(user)
    expect((await saved())[0]).toMatchObject({ weightKg: 25, countsBody: true, source: 'estimated' })
    expect(await db.bodyWeights.toArray()).toMatchObject([{ kg: 80 }])
  })

  test('con series de 0 kg, el estimado aparece al escribir el peso', async () => {
    await start(item('Dominadas'))
    await repos.sessions.logSet({
      sessionId: session.id, itemId: tree.days[0].items[0].id, exerciseName: 'Dominadas', setNumber: 1, weightKg: 0, reps: 5,
      doneAt: new Date().toISOString(),
    })
    await repos.profile.setMarked('Dominadas', true)
    const { user } = open()
    await user.click((await card()).getByRole('button', { name: 'Cargar RM' }))
    expect(screen.getByLabelText('RM de lastre (kg)')).toHaveValue('')
    await user.type(screen.getByLabelText('Tu peso (kg)'), '80')
    expect(screen.getByLabelText('RM de lastre (kg)')).toHaveValue('13')
  })

  test('"Cambiar" sin tocar el número guarda solo el peso, y después aparece "Revisar"', async () => {
    await repos.profile.setMarked('Dominadas', true)
    await repos.maxes.add({ exerciseName: 'Dominadas', weightKg: 20, source: 'manual' })
    const { user } = open()
    await user.click((await card()).getByRole('button', { name: 'Cambiar' }))
    await user.type(screen.getByLabelText('Tu peso (kg)'), '80')
    await save(user)
    expect(await saved()).toHaveLength(1)
    expect(await db.bodyWeights.count()).toBe(1)
    expect((await card()).getByRole('button', { name: 'Revisar' })).toBeInTheDocument()
  })

  test('el gráfico de un ejercicio marcado: título del lastre, puntos con el peso de hoy y sin línea con un RM viejo', async () => {
    await start(item('Dominadas'))
    await repos.sessions.logSet({
      sessionId: session.id, itemId: tree.days[0].items[0].id, exerciseName: 'Dominadas', setNumber: 1, weightKg: 10, reps: 5,
      doneAt: new Date().toISOString(),
    })
    await pullUps({ countsBody: false })
    const { user } = open()
    expect(await screen.findByText('Lastre por sesión')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'RM estimado' }))
    expect(screen.getByText('Con tu peso de hoy (80 kg).')).toBeInTheDocument()
    expect(screen.queryByTestId('reference-line')).not.toBeInTheDocument()
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('25 kg')
  })

  test('progreso muestra el lastre de hoy', async () => {
    await pullUps()
    await repos.profile.setWeight('2026-01-01', 80)
    await repos.profile.setWeight(localDay(new Date()), 90)
    await db.exerciseMaxes.toCollection().modify({ setAt: '2026-01-02T12:00:00.000Z' })
    renderScreen('/progreso', { '/progreso': <Progress /> })
    expect(await screen.findByText('20 kg')).toBeInTheDocument()
  })
})

/** The day `n` days ago, on this phone. */
const daysAgo = (n: number) => {
  const d = new Date()
  return localDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() - n, 12))
}
const dayText = (day: string) => formatDayMonth(`${day}T12:00:00`)

describe('un peso que no es de hoy', () => {
  const open = () => renderScreen('/historial/dominadas', { '/historial/:exerciseKey': <History /> })
  const card = async () => within(await screen.findByRole('region', { name: 'Tu RM' }))
  const save = () => screen.getByRole('button', { name: 'Guardar RM' })
  async function withWeight(day: string) {
    await repos.profile.setMarked('Dominadas', true)
    await repos.profile.setWeight(day, 80)
    const max = await repos.maxes.add({ exerciseName: 'Dominadas', weightKg: 30, source: 'manual', countsBody: true })
    await db.exerciseMaxes.update(max.id, { setAt: `${day}T12:00:00.000Z` })
    const rendered = open()
    await rendered.user.click((await card()).getByRole('button', { name: 'Cambiar' }))
    afterDoubleTap()
    return rendered
  }

  test('el día dice de cuándo es el último peso', async () => {
    const day = daysAgo(3)
    await repos.profile.setMarked('Dominadas', true)
    await repos.profile.setWeight(day, 80)
    await repos.maxes.add({ exerciseName: 'Dominadas', weightKg: 30, source: 'manual', countsBody: true })
    await start(item('Dominadas', '85%'))
    renderScreen(`/dia/${session.dayId}`, { '/dia/:dayId': <Day /> })
    expect(await screen.findByText(`85% de tu RM: 110 kg en total. Tu último peso: 80 kg, del ${dayText(day)}.`)).toBeInTheDocument()
  })

  test('la hoja del RM dice qué peso usa y de cuándo, y si no es viejo no lo pide', async () => {
    const day = daysAgo(30)
    await withWeight(day)
    expect(screen.getByText(`Calculo con tu peso de 80 kg, del ${dayText(day)}.`)).toBeInTheDocument()
    expect(screen.queryByLabelText('Tu peso de hoy (kg)')).not.toBeInTheDocument()
  })

  test('con más de 30 días no guarda sin el peso de hoy, y "sigue igual" guarda uno nuevo', async () => {
    const day = daysAgo(31)
    const { user } = await withWeight(day)
    await user.clear(screen.getByLabelText('RM de lastre (kg)'))
    await user.type(screen.getByLabelText('RM de lastre (kg)'), '35')
    await user.click(save())
    expect(screen.getByRole('alert')).toHaveTextContent('Poné tu peso de hoy o marcá que sigue igual.')
    expect(await repos.maxes.forExercise('dominadas')).toHaveLength(1)
    await user.click(screen.getByRole('checkbox', { name: 'Sigue igual: 80 kg' }))
    await user.click(save())
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect((await repos.profile.weights()).map((w) => [w.day, w.kg])).toEqual([[localDay(new Date()), 80], [day, 80]])
    expect((await repos.maxes.forExercise('dominadas'))[0]).toMatchObject({ weightKg: 35, countsBody: true })
  })

  test('con un peso viejo, escribir el de hoy recalcula lo que no se tocó; muy distinto pide confirmar', async () => {
    const day = daysAgo(40)
    const { user } = await withWeight(day)
    await user.type(screen.getByLabelText('Tu peso de hoy (kg)'), '95')
    expect(screen.getByLabelText('RM de lastre (kg)')).toHaveValue('15')
    await user.click(save())
    expect(screen.getByText(`El ${dayText(day)} anotaste 80 kg y ahora ponés 95 kg. ¿Está bien?`)).toBeInTheDocument()
    expect(await repos.profile.weights()).toHaveLength(1)
    afterDoubleTap()
    await user.click(screen.getByRole('button', { name: 'Sí, está bien' }))
    await user.click(save())
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect((await repos.profile.weights())[0]).toMatchObject({ day: localDay(new Date()), kg: 95 })
  })

  test('Perfil pide confirmar un peso muy distinto, sin impedirlo', async () => {
    const day = daysAgo(2)
    await repos.profile.setWeight(day, 80)
    const { user } = renderScreen('/perfil', { '/perfil': <Profile /> })
    await user.type(await screen.findByLabelText('Peso (kg)'), '95')
    await user.click(screen.getByRole('button', { name: 'Guardar peso' }))
    expect(screen.getByText(`El ${dayText(day)} anotaste 80 kg y ahora ponés 95 kg. ¿Está bien?`)).toBeInTheDocument()
    expect(await db.bodyWeights.count()).toBe(1)
    afterDoubleTap()
    await user.click(screen.getByRole('button', { name: 'Sí, está bien' }))
    await waitFor(async () => expect(await db.bodyWeights.count()).toBe(2))
  })
})

describe('si no se puede leer el perfil', () => {
  const fail = () => vi.spyOn(repos.profile, 'marks').mockRejectedValue(new Error('no se puede leer'))
  const UNREAD = 'No se pudo leer tu perfil: no puedo calcular los kilos.'

  test('el día no precarga kilos en un RM que cuenta el cuerpo, y lo dice', async () => {
    await pullUps()
    await start(item('Dominadas', '85%'))
    await repos.sessions.logSet({
      sessionId: session.id, itemId: tree.days[0].items[0].id, exerciseName: 'Dominadas', setNumber: 1, weightKg: 10, reps: 5,
      doneAt: new Date().toISOString(),
    })
    fail()
    renderScreen(`/dia/${session.dayId}`, { '/dia/:dayId': <Day /> })
    expect(await screen.findByText(UNREAD)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Serie 2/ })).not.toHaveAccessibleName(/kg/)
    expect(screen.queryByRole('button', { name: 'Cargar RM' })).not.toBeInTheDocument()
  })

  test('la rutina y la pantalla del ejercicio tampoco muestran kilos calculados', async () => {
    await pullUps()
    await repos.routines.importDraft(draft(item('Dominadas', '85%')), 'Rutina')
    fail()
    renderScreen('/rutina', { '/rutina': <Routine /> })
    expect(await screen.findByText(UNREAD)).toBeInTheDocument()
    expect(screen.queryByText(/Con tu RM/)).not.toBeInTheDocument()
  })

  test('la pantalla del ejercicio no lee el RM como lastre', async () => {
    await pullUps()
    fail()
    renderScreen('/historial/dominadas', { '/historial/:exerciseKey': <History /> })
    const max = within(await screen.findByRole('region', { name: 'Tu RM' }))
    expect(max.getByText('No se pudo leer tu perfil: no puedo calcular tu RM.')).toBeInTheDocument()
    expect(max.queryByRole('button')).not.toBeInTheDocument()
  })
})

describe('sin poder leer el perfil no se ofrece cargar un RM', () => {
  const fail = () => vi.spyOn(repos.profile, 'marks').mockRejectedValue(new Error('no se puede leer'))
  const UNREAD = 'No se pudo leer tu perfil: por ahora no se puede cargar tu RM.'

  test('en el día', async () => {
    await start(item('Dominadas', '85%'))
    fail()
    renderScreen(`/dia/${session.dayId}`, { '/dia/:dayId': <Day /> })
    expect(await screen.findByText(UNREAD)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cargar RM' })).not.toBeInTheDocument()
  })

  test('en la pantalla del ejercicio', async () => {
    fail()
    renderScreen('/historial/dominadas', { '/historial/:exerciseKey': <History /> })
    expect(await screen.findByText(UNREAD)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cargar RM' })).not.toBeInTheDocument()
  })

  test('en la rutina y en Progreso', async () => {
    await repos.routines.importDraft(draft(item('Dominadas', '85%')), 'Rutina')
    fail()
    renderScreen('/rutina', { '/rutina': <Routine /> })
    expect(await screen.findByText(UNREAD)).toBeInTheDocument()
    expect(screen.queryByText(/cargalo en Progreso/)).not.toBeInTheDocument()
  })

  test('Progreso no dice "Cargar RM"', async () => {
    await pullUps()
    await start(item('Dominadas'))
    await repos.sessions.logSet({
      sessionId: session.id, itemId: tree.days[0].items[0].id, exerciseName: 'Dominadas', setNumber: 1, weightKg: 10, reps: 5,
      doneAt: new Date().toISOString(),
    })
    fail()
    renderScreen('/progreso', { '/progreso': <Progress /> })
    expect(await screen.findByRole('link', { name: /Dominadas/ })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Cargar RM')).not.toBeInTheDocument())
  })
})

describe('borrar en Perfil', () => {
  const open = () => renderScreen('/perfil', { '/perfil': <Profile /> })

  test('el segundo toque de un toque doble no borra el peso', async () => {
    await repos.profile.setWeight(localDay(new Date()), 80)
    const { user } = open()
    await user.click(await screen.findByRole('button', { name: 'Borrar el peso de 80 kg' }))
    await user.click(screen.getByRole('button', { name: 'Sí, borrar' }))
    expect(await db.bodyWeights.count()).toBe(1)
    afterDoubleTap()
    await user.click(screen.getByRole('button', { name: 'Sí, borrar' }))
    await waitFor(async () => expect(await db.bodyWeights.count()).toBe(0))
  })

  test('sin respuestas no dice "0 respuestas"', async () => {
    await repos.profile.addInjury('Codo')
    const { user } = open()
    await user.click(await screen.findByRole('button', { name: 'Codo' }))
    await user.click(screen.getByRole('button', { name: 'Borrar con sus respuestas' }))
    expect(screen.getByText('Se borra el nombre. No se puede deshacer.')).toBeInTheDocument()
  })
})

test('al cambiar el día, la línea deja de decir "Hoy"', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    vi.setSystemTime(new Date(2026, 11, 29, 23, 50))
    await repos.profile.setMarked('Dominadas', true)
    await repos.profile.setWeight('2026-12-29', 80)
    await repos.maxes.add({ exerciseName: 'Dominadas', weightKg: 30, source: 'manual', countsBody: true })
    renderScreen('/historial/dominadas', { '/historial/:exerciseKey': <History /> })
    expect(await screen.findByText('RM: 110 kg en total. Hoy pesás 80 kg.')).toBeInTheDocument()
    vi.setSystemTime(new Date(2026, 11, 30, 0, 10))
    window.dispatchEvent(new Event('pageshow'))
    expect(await screen.findByText('RM: 110 kg en total. Tu último peso: 80 kg, del 29 dic.')).toBeInTheDocument()
  } finally {
    vi.useRealTimers()
  }
})

describe('un porcentaje distinto en cada serie, con peso corporal', () => {
  const three = (targetLoad: string, sets = 3) => ({ ...item('Dominadas', targetLoad), sets })
  const openDay = () => renderScreen(`/dia/${session.dayId}`, { '/dia/:dayId': <Day />, '/descanso': <div>Descanso</div> })
  const set = (n: number) => screen.getByRole('button', { name: new RegExp(`^Serie ${n}\\b`) })

  test('el día muestra los kilos de cada serie, deja vacía la que pide ayuda y repite la última en las de más', async () => {
    await pullUps()
    await start(three('70/75/85%', 4))
    openDay()
    expect(await screen.findByText('sin lastre · 3 kg · 12,5 kg')).toBeInTheDocument()
    expect(screen.getByRole('article', { name: 'Dominadas' })).toHaveTextContent('70/75/85% de tu RM: 110 kg en total. Hoy pesás 80 kg.')
    expect(screen.getByText('Necesitarías hasta 3 kg de ayuda (banda o máquina)')).toBeInTheDocument()
    expect(screen.queryByText(ZERO)).not.toBeInTheDocument()
    expect(set(1)).not.toHaveAccessibleName(/kg/)
    expect(set(2)).toHaveAccessibleName(/\b3 kg/)
    expect(set(3)).toHaveAccessibleName(/12,5 kg/)
    expect(set(4)).toHaveAccessibleName(/12,5 kg/)
  })

  test('sin poder leer el perfil no precarga ninguna serie', async () => {
    await pullUps()
    await start(three('70/75/85%'))
    await repos.sessions.logSet({
      sessionId: session.id, itemId: tree.days[0].items[0].id, exerciseName: 'Dominadas', setNumber: 1, weightKg: 40, reps: 5,
      doneAt: new Date().toISOString(),
    })
    vi.spyOn(repos.profile, 'marks').mockRejectedValue(new Error('no se puede leer'))
    openDay()
    expect(await screen.findByText('No se pudo leer tu perfil: no puedo calcular los kilos.')).toBeInTheDocument()
    expect(set(2)).not.toHaveAccessibleName(/kg/)
    expect(set(3)).not.toHaveAccessibleName(/kg/)
  })

  test('la rutina muestra los mismos kilos y la línea del total', async () => {
    await pullUps()
    await repos.routines.importDraft(draft(three('70/75/85%')), 'Rutina')
    renderScreen('/rutina', { '/rutina': <Routine /> })
    expect(await screen.findByText(/sin lastre · 3 kg · 12,5 kg/)).toBeInTheDocument()
    expect(screen.getByText('Necesitarías hasta 3 kg de ayuda (banda o máquina)')).toBeInTheDocument()
  })
})
