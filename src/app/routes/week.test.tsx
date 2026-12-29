/*
 * La semana de la rutina de punta a punta, con las pantallas y los datos de verdad: lo que el diseño pide que no se
 * rompa al combinar − y +, entrenamientos, tarjetas y cambios de rutina.
 */
import { beforeEach, describe, expect, test } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { Home } from './Home'
import { Routine } from './Routine'
import { repos, renderScreen, resetDb } from '../../test/renderScreen'
import { db } from '../../data/db'
import { sampleDraft } from '../../data/testFixtures'
import { weekCompletedAt } from '../../domain/schedule'
import { DOUBLE_TAP_MS } from '../../lib/touch'
import type { RoutineDraft, RoutineTree } from '../../domain/types'

/** Cuatro días de un ejercicio: Lunes a Jueves. */
function fourDays(): RoutineDraft {
  const item = sampleDraft().days[0].items[2]
  return { days: ['Lunes', 'Martes', 'Miércoles', 'Jueves'].map((name) => ({ name, items: [item] })) }
}

let tree: RoutineTree
const DAY_MS = 24 * 60 * 60 * 1000

async function setup(durationWeeks?: number) {
  const routine = await repos.routines.importDraft(fourDays(), 'Cuatro días', durationWeeks)
  tree = (await repos.routines.getTree(routine.id))!
}

beforeEach(resetDb)

const stored = async () => (await repos.routines.getTree(tree.routine.id))!.routine
const finished = () => repos.sessions.listFinished(tree.routine.id)
const complete = async (week: number) => weekCompletedAt((await repos.routines.getTree(tree.routine.id))!, await finished(), week)

/** Un reloj que avanza solo con cada entrenamiento, para que ninguno termine en el mismo instante. */
let minutes = 0
async function train(day: number) {
  const session = await repos.sessions.start(tree.routine.id, tree.days[day].id)
  await repos.sessions.logSet({ sessionId: session.id, exerciseName: 'Press Militar', setNumber: 1, reps: 8, doneAt: new Date().toISOString() })
  await repos.sessions.finish(session.id, {})
  const at = new Date(Date.now() - 60 * 60 * 1000 + ++minutes * 1000).toISOString()
  await db.sessions.update(session.id, { finishedAt: at })
  return session.id
}

function renderHome() {
  return renderScreen('/', { '/': <Home />, '/dia/:dayId': <div>Pantalla del día</div> })
}
/** Hoy, ya cargada: el día que ofrece empezar. */
async function suggested(): Promise<string> {
  const view = renderHome()
  const name = (await screen.findByRole('button', { name: /^Empezar (lunes|martes|miércoles|jueves)$/ })).textContent!
  view.unmount()
  return name.replace('Empezar ', '')
}

/** Toca − o + en Rutina las veces que se pida, esperando cada cambio. */
async function tapWeek(...deltas: Array<-1 | 1>) {
  const view = renderScreen('/rutina', { '/rutina': <Routine /> })
  const group = await screen.findByRole('group', { name: 'Semana' })
  for (const delta of deltas) {
    const before = group.textContent
    await view.user.click(within(group).getByRole('button', { name: delta === 1 ? 'Una semana más' : 'Una semana menos' }))
    await waitFor(() => expect(group.textContent).not.toBe(before))
  }
  view.unmount()
}

async function answer(name: string) {
  const view = renderHome()
  await view.user.click(await screen.findByRole('button', { name }))
  await waitFor(() => expect(screen.queryByRole('button', { name })).not.toBeInTheDocument())
  view.unmount()
}

test('una rutina de meses que recién suma cargas por semana: pregunta, partiendo de la 1', async () => {
  await setup()
  await db.routines.update(tree.routine.id, { activatedAt: new Date(Date.now() - 90 * DAY_MS).toISOString() })
  await train(0)
  await repos.routines.updateItem({ ...tree.days[0].items[0], targetLoad: 'Sem 1-2: 70% · Sem 3-4: 75%' })

  renderHome()
  const region = await screen.findByRole('region', { name: 'Qué semana te toca' })
  expect(within(region).getByRole('group', { name: 'Semana' })).toHaveTextContent('1 de 4')
  expect(screen.getByRole('button', { name: 'Empezar martes' })).toBeInTheDocument()
})

test('actualizar a mitad de semana: lo de antes no cuenta, sigue la regla de siempre y después la semana', async () => {
  await setup(4)
  for (const day of [0, 1]) await train(day)
  // como quedan los datos al actualizar: sin semana en ningún lado
  await db.sessions.toCollection().modify((s) => void delete s.week)
  await db.routines.toCollection().modify((r) => void delete r.currentWeek)

  await answer('Listo')
  expect(await suggested()).toBe('miércoles')
  await train(2)
  expect(await suggested()).toBe('jueves')
  await train(3)
  // los dos de antes no tienen semana: faltan, y la pregunta llega más tarde
  expect(await complete(1)).toBeUndefined()
  expect(await suggested()).toBe('lunes')
})

test('saltear un día, pasar de semana y arrancar por ese día', async () => {
  await setup(4)
  for (const day of [0, 1, 3]) await train(day)
  expect(await suggested()).toBe('miércoles')
  await tapWeek(1)
  expect(await suggested()).toBe('lunes')
  await train(2)
  expect(await suggested()).toBe('jueves')
  const done = (await finished()).filter((s) => s.week === 2).map((s) => s.dayId)
  expect(done).toEqual([tree.days[2].id])
})

test('+ y − equivocados, seguidos y con un entrenamiento en el medio, no pierden días', async () => {
  await setup(4)
  await train(0)
  await tapWeek(1, 1, -1, -1)
  await train(1)
  await tapWeek(1)
  await train(2) // con la 2
  await tapWeek(-1)
  expect(await suggested()).toBe('miércoles')
  await train(2)
  await train(3)
  expect(await complete(1)).toBeDefined()
  expect('weekCutAt' in (await stored())).toBe(false)
})

test('contestar tarde, con sesiones en el medio: seguir las cuenta y pasar no', async () => {
  await setup(4)
  for (const day of [0, 1, 2, 3]) await train(day)
  await train(0) // todavía en la 1
  await answer('Seguir en la 1')
  expect(await suggested()).toBe('martes')

  for (const day of [1, 2, 3]) await train(day)
  await train(0)
  await answer('Pasar a la semana 2')
  expect(await suggested()).toBe('lunes')
})

describe('repetir', () => {
  test('la semana: los días vuelven a faltar', async () => {
    await setup(2)
    for (const day of [0, 1, 2, 3]) await train(day)
    await answer('Seguir en la 1')
    expect(await complete(1)).toBeUndefined()
    expect(await suggested()).toBe('lunes')
    for (const day of [0, 1, 2, 3]) await train(day)
    expect(await complete(1)).toBeDefined()
  })

  test.each([['completa', [0, 1, 2, 3]], ['incompleta', [0, 1]]])('el ciclo, con la última %s: nada de este cuenta en el siguiente', async (_name, last) => {
    await setup(2)
    for (const day of [0, 1, 2, 3]) await train(day)
    await answer('Pasar a la semana 2')
    for (const day of last) await train(day)

    if (last.length === 4) await answer('Volver a la semana 1')
    else {
      const view = renderScreen('/rutina', { '/rutina': <Routine /> })
      await view.user.click(await screen.findByRole('button', { name: 'Volver a la semana 1' }))
      await new Promise((done) => setTimeout(done, DOUBLE_TAP_MS))
      await view.user.click(screen.getByRole('button', { name: 'Sí, volver a la 1' }))
      await waitFor(async () => expect((await stored()).currentWeek).toBe(1))
      view.unmount()
    }

    expect(await suggested()).toBe('lunes')
    for (const day of [0, 1, 2]) await train(day)
    expect(await complete(1)).toBeUndefined()
    await tapWeek(1)
    expect(await complete(2)).toBeUndefined()
  })
})

test('cambiar de rutina y volver: los días hechos siguen', async () => {
  await setup(4)
  await tapWeek(1)
  await train(0)
  const first = tree
  await setup(4)
  await train(2)
  await repos.routines.activate(first.routine.id)
  tree = first
  expect(await stored()).toMatchObject({ currentWeek: 2 })
  expect(await suggested()).toBe('martes')
})

test('vaciar un día: deja de pedirse para completar la semana', async () => {
  await setup(4)
  for (const day of [0, 1, 2]) await train(day)
  await repos.routines.removeItem(tree.days[3].items[0].id)
  renderHome()
  expect(await screen.findByRole('region', { name: 'Semana completa' })).toHaveTextContent('Completaste los 3 días de la semana 1.')
  expect(screen.getByRole('button', { name: 'Empezar lunes' })).toBeInTheDocument()
})
