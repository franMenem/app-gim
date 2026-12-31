/** What the screens show when an exercise has been renamed. */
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
/** The rename as it is stored: the alias and the exercise with the new name. */
async function renamedSquat() {
  await db.exerciseAliases.add(alias('back squat', 'Back Squat', 'Sentadilla trasera'))
  await repos.routines.updateItem({ ...squat, name: 'Sentadilla trasera', targetLoad: '70%' })
}

/** A finished session with the old name, and a 1RM entered with that name. */
async function oldData(name = 'Back Squat') {
  const session = await repos.sessions.start(tree.routine.id, tree.days[0].id)
  await repos.sessions.logSet({ sessionId: session.id, itemId: squat.id, exerciseName: name, setNumber: 1, weightKg: 70, reps: 5, doneAt: stamp })
  await repos.sessions.finish(session.id, {})
  await repos.maxes.add({ exerciseName: name, weightKg: 100, source: 'manual' })
}

test('Progress shows a single row with the current name, its last time and its 1RM', async () => {
  await oldData()
  await renamedSquat()
  renderScreen('/progreso', { '/progreso': <Progress /> })
  const row = await screen.findByRole('link', { name: /Sentadilla trasera/ })
  expect(row).toHaveTextContent('70 kg × 5')
  expect(row).toHaveTextContent('100 kg')
  expect(row).toHaveAttribute('href', '/historial/sentadilla%20trasera')
  expect(screen.queryByRole('link', { name: /Back Squat/ })).not.toBeInTheDocument()
})

test('Progress uses the current name outside the routine too', async () => {
  await oldData('Viejo')
  await db.exerciseAliases.add(alias('viejo', 'Viejo', 'Nuevo'))
  renderScreen('/progreso', { '/progreso': <Progress /> })
  expect(await screen.findByRole('link', { name: /Nuevo/ })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: /Viejo/ })).not.toBeInTheDocument()
})

test('the routine calculates the kilos with the 1RM entered under the old name', async () => {
  await oldData()
  await renamedSquat()
  renderScreen('/rutina', { '/rutina': <Routine /> })
  expect(await screen.findByText('Con tu RM: 70 kg')).toBeInTheDocument()
})

describe('history', () => {
  const route = { '/historial/:exerciseKey': <History /> }

  test('shows the current name and the former ones, and lets you separate them', async () => {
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

  test('without renames the section does not appear', async () => {
    await oldData()
    renderScreen('/historial/back%20squat', route)
    expect(await screen.findByRole('heading', { level: 1, name: 'Back Squat' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Nombres anteriores' })).not.toBeInTheDocument()
  })
})

describe('open session with a chosen alternative, and the rename from another device arrives', () => {
  let sessionId: string

  beforeEach(async () => {
    const session = await repos.sessions.start(tree.routine.id, tree.days[0].id)
    sessionId = session.id
    await repos.sessions.setOverrides(session.id, swap(session.overrides, squat.id, 'Front Squat'))
    await db.exerciseAliases.add(alias('front squat', 'Front Squat', 'Sentadilla frontal'))
    await repos.routines.updateItem({ ...squat, alternatives: [{ name: 'Sentadilla frontal' }, { name: 'Goblet Squat' }] })
  })

  const day = () => renderScreen(`/dia/${tree.days[0].id}`, { '/dia/:dayId': <Day />, '/descanso': <Rest /> })

  test('the card and the "Cambiar" bottom sheet use the current name, and the set is saved with it', async () => {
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

  test('closing the workout names the swap and suggests the 1RM with the current name', async () => {
    await repos.maxes.add({ exerciseName: 'Front Squat', weightKg: 80, source: 'manual' })
    await repos.sessions.logSet({ sessionId, itemId: squat.id, exerciseName: 'Front Squat', setNumber: 1, weightKg: 100, reps: 5, doneAt: new Date(Date.now() + 1000).toISOString() })
    renderScreen('/cierre', { '/cierre': <Close /> })
    expect(await screen.findByText(/Cambiaste Back Squat por Sentadilla frontal\./)).toBeInTheDocument()
    expect(await screen.findByRole('listitem', { name: 'Sentadilla frontal' })).toBeInTheDocument()
  })
})

test('if the chosen swap is now the same exercise, it does not say "En lugar de"', async () => {
  const session = await repos.sessions.start(tree.routine.id, tree.days[0].id)
  await repos.sessions.setOverrides(session.id, swap(session.overrides, squat.id, 'Front Squat'))
  await db.exerciseAliases.add(alias('front squat', 'Front Squat', 'Back Squat'))
  renderScreen(`/dia/${tree.days[0].id}`, { '/dia/:dayId': <Day /> })
  const card = await screen.findByRole('article', { name: 'Back Squat' })
  expect(within(card).queryByText(/En lugar de/)).not.toBeInTheDocument()
})

describe('the figure', () => {
  const names = exerciseNames([alias('back squat', 'Back Squat', 'Zeta'), alias('zeta', 'Zeta', 'Omega')])

  test.each(['Omega', 'Zeta'])('%s inherits the one from a former name', (name) => {
    render(<HowToSheet name={name} names={names} onClose={() => undefined} />)
    expect(screen.getByRole('img', { name: 'Dibujo de Back Squat' })).toBeInTheDocument()
  })

  test('without an alias nothing is inherited', () => {
    render(<HowToSheet name="Omega" onClose={() => undefined} />)
    expect(screen.getByText('Todavía no hay dibujo de este ejercicio.')).toBeInTheDocument()
  })
})

/** A re-imported CSV: the alias already exists and the routine's exercise still has the old name. */
describe('an exercise left with the old name', () => {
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

  test('a swap chosen by its current name is not another exercise: neither "En lugar de" nor a "para" note', async () => {
    await swappedTo('Sentadilla trasera')
    const { user } = day()
    const found = await card('Sentadilla trasera')
    expect(within(found).queryByText(/En lugar de/)).not.toBeInTheDocument()
    await user.click(within(found).getByRole('button', { name: 'Cómo se hace' }))
    expect(await screen.findByText('Nota de tu rutina')).toBeInTheDocument()
    expect(screen.queryByText(/Nota de tu rutina para/)).not.toBeInTheDocument()
  })

  test('choosing in "Cambiar" the same exercise under another name means not swapping', async () => {
    await swappedTo('Goblet Squat')
    const { user } = day()
    await user.click(within(await card('Goblet Squat')).getByRole('button', { name: 'Cambiar' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Cambiar ejercicio' }))
    await user.click(sheet.getByRole('button', { name: /^Sentadilla trasera/ }))
    expect(sheet.getByRole('button', { name: 'Volver a Back Squat', pressed: true })).toBeInTheDocument()
    await user.click(sheet.getAllByRole('button', { name: 'Volver a Back Squat' }).slice(-1)[0])
    await waitFor(async () => expect(await swaps()).toEqual({}))
  })

  test('with the current name set, the "Cambiar" bottom sheet offers to keep it and marks both forms', async () => {
    await swappedTo('Sentadilla trasera')
    const { user } = day()
    await user.click(within(await card('Sentadilla trasera')).getByRole('button', { name: 'Cambiar' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Cambiar ejercicio' }))
    expect(sheet.getByRole('button', { name: /^Sentadilla trasera$/ })).toHaveAttribute('aria-pressed', 'true')
    expect(sheet.getByRole('button', { name: 'Mantener Back Squat' })).toHaveAttribute('aria-pressed', 'true')
    expect(sheet.getByRole('button', { name: 'Mantener Sentadilla trasera' })).toBeInTheDocument()
  })

  test('the day calculates the kilos with the 1RM of the new name', async () => {
    await repos.maxes.add({ exerciseName: 'Sentadilla trasera', weightKg: 100, source: 'manual' })
    await repos.sessions.start(tree.routine.id, tree.days[0].id)
    day()
    expect(within(await card()).getByText('70% de tu RM de 100 kg')).toBeInTheDocument()
  })

  test('the 1RM bottom sheet stays open if a rename arrives, and combines the loads of the group', async () => {
    await repos.routines.updateItem({ ...tree.days[0].items[1], name: 'Frontal', targetLoad: '60%' })
    await db.exerciseAliases.add(alias('frontal', 'Frontal', 'Goblet Squat'))
    await swappedTo('Goblet Squat')
    const { user } = day()
    await user.click(within(await card('Goblet Squat')).getByRole('button', { name: 'Cargar RM' }))
    const sheet = await screen.findByRole('dialog', { name: 'Tu RM de Goblet Squat' })
    await user.clear(within(sheet).getByLabelText('RM (kg)'))
    await user.type(within(sheet).getByLabelText('RM (kg)'), '100')
    // the item still named "Frontal" is the same exercise: its 60% changes too
    expect(within(sheet).getByText(/60 kg/)).toBeInTheDocument()
    await db.exerciseAliases.add(alias('goblet squat', 'Goblet Squat', 'Copa'))
    expect(await card('Copa')).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Tu RM de Goblet Squat' })).toBeInTheDocument()
  })

  test('the rest screen uses the current name, its 1RM and its history', async () => {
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

  test('closing the workout does not count it as a swap', async () => {
    const session = await swappedTo('Sentadilla trasera')
    await repos.sessions.logSet({ sessionId: session.id, itemId: squat.id, exerciseName: 'Sentadilla trasera', setNumber: 1, weightKg: 70, reps: 5, doneAt: stamp })
    renderScreen('/cierre', { '/cierre': <Close /> })
    expect(await screen.findByRole('button', { name: 'Guardar y terminar' })).toBeInTheDocument()
    expect(screen.queryByText(/Cambiaste/)).not.toBeInTheDocument()
  })

  test('the routine shows the kilos from the 1RM entered under the new name', async () => {
    await repos.maxes.add({ exerciseName: 'Sentadilla trasera', weightKg: 100, source: 'manual' })
    renderScreen('/rutina', { '/rutina': <Routine /> })
    expect(await screen.findByText('Con tu RM: 70 kg')).toBeInTheDocument()
  })

  test('with a percentage per set, the 1RM bottom sheet, the routine and the day use the 1RM of the new name', async () => {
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

  test('"Cómo se hace" inherits the figure from the former name', async () => {
    await db.exerciseAliases.add(alias('sentadilla trasera', 'Sentadilla trasera', 'Zeta'))
    await repos.sessions.start(tree.routine.id, tree.days[0].id)
    await repos.routines.updateItem({ ...squat, name: 'Zeta' })
    const { user } = day()
    await user.click(within(await card('Zeta')).getByRole('button', { name: 'Cómo se hace' }))
    expect(await screen.findByRole('img', { name: 'Dibujo de Back Squat' })).toBeInTheDocument()
  })
})
