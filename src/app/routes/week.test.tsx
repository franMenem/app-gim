/*
 * The routine's week end to end, with the real screens and data: what must not break when combining − and +, workouts,
 * cards and routine changes.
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

/** Four days with one exercise each: "Lunes" to "Jueves". */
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

/** A clock that advances by itself with each workout, so that none finishes at the same instant. */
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
/** "Hoy", already loaded: the day it offers to start. */
async function suggested(): Promise<string> {
  const view = renderHome()
  const name = (await screen.findByRole('button', { name: /^Empezar (lunes|martes|miércoles|jueves)$/ })).textContent!
  view.unmount()
  return name.replace('Empezar ', '')
}

/** Taps − or + on "Rutina" as many times as asked, waiting for each change. */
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

test('a months-old routine that has just added loads by week: it asks, starting from 1', async () => {
  await setup()
  await db.routines.update(tree.routine.id, { activatedAt: new Date(Date.now() - 90 * DAY_MS).toISOString() })
  await train(0)
  await repos.routines.updateItem({ ...tree.days[0].items[0], targetLoad: 'Sem 1-2: 70% · Sem 3-4: 75%' })

  renderHome()
  const region = await screen.findByRole('region', { name: 'Qué semana te toca' })
  expect(within(region).getByRole('group', { name: 'Semana' })).toHaveTextContent('1 de 4')
  expect(screen.getByRole('button', { name: 'Empezar martes' })).toBeInTheDocument()
})

test('updating mid-week: what came before does not count, the usual rule applies and then the week', async () => {
  await setup(4)
  for (const day of [0, 1]) await train(day)
  // how the data is left after updating: with no week anywhere
  await db.sessions.toCollection().modify((s) => void delete s.week)
  await db.routines.toCollection().modify((r) => void delete r.currentWeek)

  await answer('Listo')
  expect(await suggested()).toBe('miércoles')
  await train(2)
  expect(await suggested()).toBe('jueves')
  await train(3)
  // the two from before have no week: they are missing, and the question comes later
  expect(await complete(1)).toBeUndefined()
  expect(await suggested()).toBe('lunes')
})

test('skipping a day, moving to the next week and starting with that day', async () => {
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

test('mistaken + and −, in a row and with a workout in between, lose no days', async () => {
  await setup(4)
  await train(0)
  await tapWeek(1, 1, -1, -1)
  await train(1)
  await tapWeek(1)
  await train(2) // with week 2
  await tapWeek(-1)
  expect(await suggested()).toBe('miércoles')
  await train(2)
  await train(3)
  expect(await complete(1)).toBeDefined()
  expect('weekCutAt' in (await stored())).toBe(false)
})

test('answering late, with sessions in between: staying counts them and moving on does not', async () => {
  await setup(4)
  for (const day of [0, 1, 2, 3]) await train(day)
  await train(0) // still on week 1
  await answer('Seguir en la 1')
  expect(await suggested()).toBe('martes')

  for (const day of [1, 2, 3]) await train(day)
  await train(0)
  await answer('Pasar a la semana 2')
  expect(await suggested()).toBe('lunes')
})

describe('repeating', () => {
  test('the week: the days are missing again', async () => {
    await setup(2)
    for (const day of [0, 1, 2, 3]) await train(day)
    await answer('Seguir en la 1')
    expect(await complete(1)).toBeUndefined()
    expect(await suggested()).toBe('lunes')
    for (const day of [0, 1, 2, 3]) await train(day)
    expect(await complete(1)).toBeDefined()
  })

  test.each([['complete', [0, 1, 2, 3]], ['incomplete', [0, 1]]])('the cycle, with the last one %s: nothing from this one counts in the next', async (_name, last) => {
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

test('switching routines and back: the done days remain', async () => {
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

test('emptying a day: it is no longer required to complete the week', async () => {
  await setup(4)
  for (const day of [0, 1, 2]) await train(day)
  await repos.routines.removeItem(tree.days[3].items[0].id)
  renderHome()
  expect(await screen.findByRole('region', { name: 'Semana completa' })).toHaveTextContent('Completaste los 3 días de la semana 1.')
  expect(screen.getByRole('button', { name: 'Empezar lunes' })).toBeInTheDocument()
})
