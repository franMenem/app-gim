/** Lo que muestran las pantallas cuando un ejercicio cambió de nombre. */
import { beforeEach, describe, expect, test } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import { Close } from './routes/Close'
import { Day } from './routes/Day'
import { History } from './routes/History'
import { Progress } from './routes/Progress'
import { Rest } from './routes/Rest'
import { Routine } from './routes/Routine'
import HowToSheet from '../components/HowToSheet'
import { db } from '../data/db'
import { exerciseNames } from '../domain/aliases'
import { swap } from '../domain/overrides'
import type { ExerciseAlias, RoutineItem, RoutineTree } from '../domain/types'
import { repos, renderScreen, resetDb, seedRoutine } from '../test/renderScreen'

let tree: RoutineTree
let squat: RoutineItem

beforeEach(async () => {
  await resetDb()
  ;({ tree } = await seedRoutine())
  ;[squat] = tree.days[0].items
})

const stamp = '2026-10-01T10:00:00.000Z'
const alias = (id: string, fromName: string, toName: string): ExerciseAlias =>
  ({ id, fromName, toName, renamedAt: stamp, createdAt: stamp, updatedAt: stamp })
/** El renombre tal como queda guardado: la equivalencia y el ejercicio con el nombre nuevo. */
async function renamedSquat() {
  await db.exerciseAliases.add(alias('back squat', 'Back Squat', 'Sentadilla trasera'))
  await repos.routines.updateItem({ ...squat, name: 'Sentadilla trasera', targetLoad: '70%' })
}

/** Una sesión terminada con el nombre viejo, y un RM cargado con ese nombre. */
async function oldData(name = 'Back Squat') {
  const session = await repos.sessions.start(tree.routine.id, tree.days[0].id)
  await repos.sessions.logSet({ sessionId: session.id, itemId: squat.id, exerciseName: name, setNumber: 1, weightKg: 70, reps: 5, doneAt: stamp })
  await repos.sessions.finish(session.id, {})
  await repos.maxes.add({ exerciseName: name, weightKg: 100, source: 'manual' })
}

test('Progreso muestra una sola fila con el nombre actual, su última vez y su RM', async () => {
  await oldData()
  await renamedSquat()
  renderScreen('/progreso', { '/progreso': <Progress /> })
  const row = await screen.findByRole('link', { name: /Sentadilla trasera/ })
  expect(row).toHaveTextContent('70 kg × 5')
  expect(row).toHaveTextContent('100 kg')
  expect(row).toHaveAttribute('href', '/historial/sentadilla%20trasera')
  expect(screen.queryByRole('link', { name: /Back Squat/ })).not.toBeInTheDocument()
})

test('Progreso usa el nombre actual también fuera de la rutina', async () => {
  await oldData('Viejo')
  await db.exerciseAliases.add(alias('viejo', 'Viejo', 'Nuevo'))
  renderScreen('/progreso', { '/progreso': <Progress /> })
  expect(await screen.findByRole('link', { name: /Nuevo/ })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: /Viejo/ })).not.toBeInTheDocument()
})

test('la rutina calcula los kilos con el RM cargado con el nombre viejo', async () => {
  await oldData()
  await renamedSquat()
  renderScreen('/rutina', { '/rutina': <Routine /> })
  expect(await screen.findByText('Con tu RM: 70 kg')).toBeInTheDocument()
})

describe('historial', () => {
  const route = { '/historial/:exerciseKey': <History /> }

  test('muestra el nombre actual y los anteriores, y deja separarlos', async () => {
    await oldData()
    await renamedSquat()
    const { user } = renderScreen('/historial/back%20squat', route)
    expect(await screen.findByRole('heading', { level: 1, name: 'Sentadilla trasera' })).toBeInTheDocument()
    expect(screen.getByText('Historial · 1 sesión')).toBeInTheDocument()
    const former = within(screen.getByRole('region', { name: 'Nombres anteriores' }))
    await user.click(former.getByRole('button', { name: 'Separar Back Squat' }))
    expect(former.getByText('¿Separar "Back Squat"? Vuelve a tener su historial y su RM aparte. Los nombres en tus rutinas no cambian: corregilos en cada ejercicio.')).toBeInTheDocument()
    await user.click(former.getByRole('button', { name: 'Cancelar' }))
    expect(await repos.aliases.list()).toHaveLength(1)
    await user.click(former.getByRole('button', { name: 'Separar Back Squat' }))
    await user.click(former.getByRole('button', { name: 'Separar' }))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Nombres anteriores' })).not.toBeInTheDocument())
    expect(await repos.aliases.list()).toEqual([])
    expect(screen.getByRole('heading', { level: 1, name: 'Back Squat' })).toBeInTheDocument()
  })

  test('sin cambios de nombre no aparece la sección', async () => {
    await oldData()
    renderScreen('/historial/back%20squat', route)
    expect(await screen.findByRole('heading', { level: 1, name: 'Back Squat' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Nombres anteriores' })).not.toBeInTheDocument()
  })
})

describe('sesión abierta con una alternativa elegida, y llega el renombre de otro dispositivo', () => {
  let sessionId: string

  beforeEach(async () => {
    const session = await repos.sessions.start(tree.routine.id, tree.days[0].id)
    sessionId = session.id
    await repos.sessions.setOverrides(session.id, swap(session.overrides, squat.id, 'Front Squat'))
    await db.exerciseAliases.add(alias('front squat', 'Front Squat', 'Sentadilla frontal'))
    await repos.routines.updateItem({ ...squat, alternatives: [{ name: 'Sentadilla frontal' }, { name: 'Goblet Squat' }] })
  })

  const day = () => renderScreen(`/dia/${tree.days[0].id}`, { '/dia/:dayId': <Day />, '/descanso': <Rest /> })

  test('la tarjeta y la hoja "Cambiar" usan el nombre actual, y la serie se guarda con él', async () => {
    const { user } = day()
    const card = await screen.findByRole('article', { name: 'Sentadilla frontal' })
    expect(within(card).getByText('En lugar de Back Squat')).toBeInTheDocument()
    await user.click(within(card).getByRole('button', { name: 'Cambiar' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Cambiar ejercicio' }))
    expect(sheet.getByRole('button', { name: /^Sentadilla frontal/ })).toHaveAttribute('aria-pressed', 'true')
    await user.click(sheet.getByRole('button', { name: 'Mantener Sentadilla frontal' }))
    await user.click(within(card).getByRole('button', { name: /Serie 1/ }))
    await waitFor(async () => expect((await repos.sessions.logsForSession(sessionId)).map((l) => l.exerciseName)).toEqual(['Sentadilla frontal']))
  })

  test('el cierre nombra el cambio y propone el RM con el nombre actual', async () => {
    await repos.maxes.add({ exerciseName: 'Front Squat', weightKg: 80, source: 'manual' })
    await repos.sessions.logSet({ sessionId, itemId: squat.id, exerciseName: 'Front Squat', setNumber: 1, weightKg: 100, reps: 5, doneAt: new Date(Date.now() + 1000).toISOString() })
    renderScreen('/cierre', { '/cierre': <Close /> })
    expect(await screen.findByText(/Cambiaste Back Squat por Sentadilla frontal\./)).toBeInTheDocument()
    expect(await screen.findByRole('listitem', { name: 'Sentadilla frontal' })).toBeInTheDocument()
  })
})

test('si el cambio elegido ahora es el mismo ejercicio, no dice "En lugar de"', async () => {
  const session = await repos.sessions.start(tree.routine.id, tree.days[0].id)
  await repos.sessions.setOverrides(session.id, swap(session.overrides, squat.id, 'Front Squat'))
  await db.exerciseAliases.add(alias('front squat', 'Front Squat', 'Back Squat'))
  renderScreen(`/dia/${tree.days[0].id}`, { '/dia/:dayId': <Day /> })
  const card = await screen.findByRole('article', { name: 'Back Squat' })
  expect(within(card).queryByText(/En lugar de/)).not.toBeInTheDocument()
})

describe('el dibujo', () => {
  const names = exerciseNames([alias('back squat', 'Back Squat', 'Zeta'), alias('zeta', 'Zeta', 'Omega')])

  test.each(['Omega', 'Zeta'])('%s hereda el de un nombre anterior', (name) => {
    render(<HowToSheet name={name} names={names} onClose={() => undefined} />)
    expect(screen.getByRole('img', { name: 'Dibujo de Back Squat' })).toBeInTheDocument()
  })

  test('sin equivalencia no se hereda', () => {
    render(<HowToSheet name="Omega" onClose={() => undefined} />)
    expect(screen.getByText('Todavía no hay dibujo de este ejercicio.')).toBeInTheDocument()
  })
})

/** Un CSV reimportado: la equivalencia ya está y el ejercicio de la rutina sigue con el nombre viejo. */
describe('un ejercicio que quedó con el nombre viejo', () => {
  const day = () => renderScreen(`/dia/${tree.days[0].id}`, { '/dia/:dayId': <Day /> })
  const card = (name = 'Back Squat') => screen.findByRole('article', { name })

  beforeEach(async () => {
    await db.exerciseAliases.add(alias('back squat', 'Back Squat', 'Sentadilla trasera'))
    await repos.routines.updateItem({ ...squat, targetLoad: '70%', notes: 'Bajar lento', alternatives: [{ name: 'Sentadilla trasera' }, { name: 'Goblet Squat' }] })
  })

  async function swappedTo(name: string) {
    const session = (await repos.sessions.getOpen()) ?? (await repos.sessions.start(tree.routine.id, tree.days[0].id))
    await repos.sessions.setOverrides(session.id, swap(session.overrides, squat.id, name))
    return session
  }
  const swaps = async () => (await repos.sessions.getOpen())!.overrides.swaps

  test('un cambio elegido con su nombre actual no es otro ejercicio: ni "En lugar de" ni nota "para"', async () => {
    await swappedTo('Sentadilla trasera')
    const { user } = day()
    const found = await card('Sentadilla trasera')
    expect(within(found).queryByText(/En lugar de/)).not.toBeInTheDocument()
    await user.click(within(found).getByRole('button', { name: 'Cómo se hace' }))
    expect(await screen.findByText('Nota de tu rutina')).toBeInTheDocument()
    expect(screen.queryByText(/Nota de tu rutina para/)).not.toBeInTheDocument()
  })

  test('elegir en "Cambiar" el mismo ejercicio con otro nombre es no cambiar', async () => {
    await swappedTo('Goblet Squat')
    const { user } = day()
    await user.click(within(await card('Goblet Squat')).getByRole('button', { name: 'Cambiar' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Cambiar ejercicio' }))
    await user.click(sheet.getByRole('button', { name: /^Sentadilla trasera/ }))
    expect(sheet.getByRole('button', { name: 'Volver a Back Squat', pressed: true })).toBeInTheDocument()
    await user.click(sheet.getAllByRole('button', { name: 'Volver a Back Squat' }).slice(-1)[0])
    await waitFor(async () => expect(await swaps()).toEqual({}))
  })

  test('con el nombre actual puesto, la hoja "Cambiar" ofrece mantener y marca las dos formas', async () => {
    await swappedTo('Sentadilla trasera')
    const { user } = day()
    await user.click(within(await card('Sentadilla trasera')).getByRole('button', { name: 'Cambiar' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Cambiar ejercicio' }))
    expect(sheet.getByRole('button', { name: /^Sentadilla trasera$/ })).toHaveAttribute('aria-pressed', 'true')
    expect(sheet.getByRole('button', { name: 'Mantener Back Squat' })).toHaveAttribute('aria-pressed', 'true')
    expect(sheet.getByRole('button', { name: 'Mantener Sentadilla trasera' })).toBeInTheDocument()
  })

  test('el día calcula los kilos con el RM del nombre nuevo', async () => {
    await repos.maxes.add({ exerciseName: 'Sentadilla trasera', weightKg: 100, source: 'manual' })
    await repos.sessions.start(tree.routine.id, tree.days[0].id)
    day()
    expect(within(await card()).getByText('70% de tu RM de 100 kg')).toBeInTheDocument()
  })

  test('la hoja de RM sigue abierta si llega un cambio de nombre, y junta las cargas del grupo', async () => {
    await repos.routines.updateItem({ ...tree.days[0].items[1], name: 'Frontal', targetLoad: '60%' })
    await db.exerciseAliases.add(alias('frontal', 'Frontal', 'Goblet Squat'))
    await swappedTo('Goblet Squat')
    const { user } = day()
    await user.click(within(await card('Goblet Squat')).getByRole('button', { name: 'Cargar RM' }))
    const sheet = await screen.findByRole('dialog', { name: 'Tu RM de Goblet Squat' })
    await user.clear(within(sheet).getByLabelText('RM (kg)'))
    await user.type(within(sheet).getByLabelText('RM (kg)'), '100')
    // el ítem que sigue como "Frontal" es el mismo ejercicio: su 60% también cambia
    expect(within(sheet).getByText(/60 kg/)).toBeInTheDocument()
    await db.exerciseAliases.add(alias('goblet squat', 'Goblet Squat', 'Copa'))
    expect(await card('Copa')).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Tu RM de Goblet Squat' })).toBeInTheDocument()
  })

  test('el descanso usa el nombre actual, su RM y su historial', async () => {
    await repos.maxes.add({ exerciseName: 'Sentadilla trasera', weightKg: 100, source: 'manual' })
    const press = tree.days[0].items[2]
    await db.exerciseAliases.add(alias('press viejo', 'Press viejo', 'Press nuevo'))
    const session = await repos.sessions.start(tree.routine.id, tree.days[0].id)
    await repos.sessions.setOverrides(session.id, swap(session.overrides, press.id, 'Press viejo'))
    await repos.sessions.logSet({ sessionId: session.id, itemId: press.id, exerciseName: 'Press nuevo', setNumber: 1, weightKg: 30, reps: 8, doneAt: new Date().toISOString() })
    await repos.meta.set('restEndAt', new Date(Date.now() + 60_000).toISOString())
    await repos.meta.set('restFor', '60')
    renderScreen('/descanso', { '/descanso': <Rest /> })
    expect(await screen.findByText('Press nuevo · serie 1 de 3 hecha')).toBeInTheDocument()
    expect(await screen.findByText(/70 kg/)).toBeInTheDocument()
  })

  test('el cierre no lo cuenta como un cambio', async () => {
    const session = await swappedTo('Sentadilla trasera')
    await repos.sessions.logSet({ sessionId: session.id, itemId: squat.id, exerciseName: 'Sentadilla trasera', setNumber: 1, weightKg: 70, reps: 5, doneAt: stamp })
    renderScreen('/cierre', { '/cierre': <Close /> })
    expect(await screen.findByRole('button', { name: /Terminar sin responder/ })).toBeInTheDocument()
    expect(screen.queryByText(/Cambiaste/)).not.toBeInTheDocument()
  })

  test('la rutina muestra los kilos del RM cargado con el nombre nuevo', async () => {
    await repos.maxes.add({ exerciseName: 'Sentadilla trasera', weightKg: 100, source: 'manual' })
    renderScreen('/rutina', { '/rutina': <Routine /> })
    expect(await screen.findByText('Con tu RM: 70 kg')).toBeInTheDocument()
  })

  test('con un porcentaje por serie, la hoja de RM, la rutina y el día usan el RM del nombre nuevo', async () => {
    await repos.routines.updateItem({ ...(await repos.routines.getItem(squat.id))!, targetLoad: '70/75/80%' })
    const session = await repos.sessions.start(tree.routine.id, tree.days[0].id)
    const first = day()
    await first.user.click(within(await card()).getByRole('button', { name: 'Cargar RM' }))
    const sheet = await screen.findByRole('dialog', { name: 'Tu RM de Back Squat' })
    await first.user.clear(within(sheet).getByLabelText('RM (kg)'))
    await first.user.type(within(sheet).getByLabelText('RM (kg)'), '100')
    expect(sheet).toHaveTextContent('70/75/80 kg')
    first.unmount()

    await repos.maxes.add({ exerciseName: 'Sentadilla trasera', weightKg: 100, source: 'manual' })
    const routine = renderScreen('/rutina', { '/rutina': <Routine /> })
    expect(await screen.findByText('Con tu RM: 70 · 75 · 80 kg')).toBeInTheDocument()
    routine.unmount()

    expect(session.id).toBeDefined()
    day()
    const found = within(await card())
    for (const [set, kg] of [[1, 70], [2, 75], [3, 80]]) {
      expect(found.getByRole('button', { name: new RegExp(`^Serie ${set}\\b.*: ${kg} kg`) })).toBeInTheDocument()
    }
  })

  test('"Cómo se hace" hereda el dibujo del nombre anterior', async () => {
    await db.exerciseAliases.add(alias('sentadilla trasera', 'Sentadilla trasera', 'Zeta'))
    await repos.sessions.start(tree.routine.id, tree.days[0].id)
    await repos.routines.updateItem({ ...squat, name: 'Zeta' })
    const { user } = day()
    await user.click(within(await card('Zeta')).getByRole('button', { name: 'Cómo se hace' }))
    expect(await screen.findByRole('img', { name: 'Dibujo de Back Squat' })).toBeInTheDocument()
  })
})
