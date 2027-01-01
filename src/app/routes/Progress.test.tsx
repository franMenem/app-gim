import { beforeEach, describe, expect, test } from 'vitest'
import { screen, within } from '@testing-library/react'
import { History } from './History'
import { Progress } from './Progress'
import { repos, renderScreen, resetDb, seedRoutine } from '../../test/renderScreen'
import { db } from '../../data/db'
import { exerciseKey } from '../../domain/text'
import { localDay } from '../../domain/reminders'
import { formatDayMonth, formatShortDate } from '../../lib/format'

const DAY = 24 * 60 * 60 * 1000
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString()

// straight to the database: these sets are from old sessions that the test does not need to build
async function logSet(exerciseName: string, sessionId: string, days: number, weightKg: number) {
  const doneAt = ago(days)
  await db.setLogs.add({
    id: `${exerciseName}-${sessionId}`, sessionId, exerciseName, exerciseKey: exerciseKey(exerciseName), setNumber: 1,
    weightKg, reps: 5, doneAt, createdAt: doneAt, updatedAt: doneAt,
  })
}

const renderProgress = () => renderScreen('/progreso', { '/progreso': <Progress />, '/historial/:exerciseKey': <History /> })

beforeEach(resetDb)

describe('with a routine in use', () => {
  beforeEach(async () => {
    await seedRoutine()
    await logSet('Back Squat', 'a', 30, 70)
    await logSet('Back Squat', 'b', 1, 75)
    await logSet('Hip thrust', 'a', 30, 95)
    await logSet('Hip thrust', 'b', 2, 90)
    await repos.maxes.add({ exerciseName: 'Press Banca', weightKg: 61.5, source: 'manual' })
  })

  test('groups, shows the last time, the change and the 1RM, and each row is a link to the exercise', async () => {
    renderProgress()
    const routine = within(await screen.findByRole('region', { name: 'En tu rutina' }))
    const [squat, bench] = routine.getAllByRole('link')
    expect(squat).toHaveAttribute('href', '/historial/back%20squat')
    expect(squat).toHaveTextContent(`75 kg × 5 · ${formatShortDate(ago(1))}`)
    expect(within(squat).getByText(`+5 kg desde el ${formatDayMonth(ago(30))}`)).toHaveClass('text-done')
    expect(squat).toHaveTextContent('Cargar RM')
    expect(bench).toHaveTextContent('Press Banca')
    expect(bench).toHaveTextContent('Todavía no lo hiciste')
    expect(bench).toHaveTextContent('RM 61,5 kg')

    const others = within(screen.getByRole('region', { name: 'Otros que hiciste' }))
    expect(others.getByText(`−5 kg desde el ${formatDayMonth(ago(30))}`)).toHaveClass('text-muted')
  })

  test('what has no weights stays collapsed and also leads to the exercise', async () => {
    const { user } = renderProgress()
    const toggle = await screen.findByRole('button', { name: 'Sin pesos todavía · 3 ejercicios' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('link', { name: /Box Jump/ })).not.toBeInTheDocument()
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('link', { name: /Box Jump/ })).toHaveAttribute('href', '/historial/box%20jump')
  })

  test('going back from an exercise returns to Progress', async () => {
    const { user, currentPath } = renderProgress()
    await user.click(await screen.findByRole('link', { name: /Back Squat/ }))
    expect(await screen.findByRole('heading', { name: 'Back Squat', level: 1 })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Volver' }))
    expect(currentPath()).toBe('/progreso')
  })
})

test('without a routine in use there is a single group, not collapsed, and it says when it did not change', async () => {
  await logSet('Curl', 'a', 30, 12)
  await logSet('Curl', 'b', 1, 12)
  renderProgress()
  const only = within(await screen.findByRole('region', { name: 'Tus ejercicios' }))
  expect(only.getByText(`Igual que el ${formatDayMonth(ago(30))}`)).toHaveClass('text-muted')
  expect(screen.queryByRole('region', { name: 'En tu rutina' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Sin pesos todavía/ })).not.toBeInTheDocument()
})

test('"Cargar RM" only on exercises that take weight; a 1RM already entered always shows', async () => {
  const row = (name: string, reps: string, targetLoad?: string) => ({ block: 'B', name, sets: 3, reps, alternatives: [], ...(targetLoad ? { targetLoad } : {}) })
  await repos.routines.importDraft({ days: [{ name: 'Lunes', items: [
    row('Bici', '5 min', 'Suave'), row('Sentadilla', '5', '75%'), row('Militar', '5', '40 kg'), row('Plancha', '30 seg'),
  ] }] }, 'R')
  await repos.maxes.add({ exerciseName: 'Plancha', weightKg: 10, source: 'manual' })
  const { user } = renderProgress()
  await user.click(await screen.findByRole('button', { name: /Sin pesos todavía/ }))
  expect(screen.getByRole('link', { name: /Bici/ })).not.toHaveTextContent('RM')
  expect(screen.getByRole('link', { name: /Sentadilla/ })).toHaveTextContent('Cargar RM')
  expect(screen.getByRole('link', { name: /Militar/ })).toHaveTextContent('Cargar RM')
  expect(screen.getByRole('link', { name: /Plancha/ })).toHaveTextContent('RM 10 kg')
})

test('with nothing logged it explains it, after loading', async () => {
  renderProgress()
  expect(screen.getByText('Cargando…')).toBeInTheDocument()
  expect(await screen.findByText('Cuando anotes pesos en tus series, acá vas a ver cómo progresa cada ejercicio.')).toBeInTheDocument()
})

describe('runs and sets without values', () => {
  async function done(exerciseName: string, sessionId: string, values: object = {}) {
    const doneAt = ago(1)
    await db.setLogs.add({
      id: `${exerciseName}-${sessionId}`, sessionId, exerciseName, exerciseKey: exerciseKey(exerciseName), setNumber: 1,
      doneAt, createdAt: doneAt, updatedAt: doneAt, ...values,
    })
  }

  test('without runs there is no card', async () => {
    renderProgress()
    await screen.findByText(/Cuando anotes pesos/)
    expect(screen.queryByRole('link', { name: /Carrera/ })).not.toBeInTheDocument()
  })

  test.each([
    [{ distanceMeters: 7400 }, 'Carrera · 7,4 km esta semana'],
    [{ durationSeconds: 600 }, 'Carrera · 1 salida esta semana'],
  ])('with runs, the card leads to Run: %o', async (values, text) => {
    await repos.runs.save({ day: localDay(new Date()), name: 'Rodaje', ...values })
    renderProgress()
    expect(await screen.findByRole('link', { name: text })).toHaveAttribute('href', '/correr')
  })

  test('in the history, with only some sets having a value, the others show "–"', async () => {
    await done('Ronda lunar', 'a')
    await done('Ronda lunar', 'a', { id: 'segunda', setNumber: 2, reps: 4 })
    await repos.maxes.add({ exerciseName: 'Ronda lunar', weightKg: 1, source: 'manual' })
    const { user } = renderProgress()
    await user.click(await screen.findByRole('link', { name: /Ronda lunar/ }))
    expect(await screen.findByRole('list', { name: 'Sesiones' })).toHaveTextContent(/– 4$/)
  })

  test('an exercise with sets without values says "Hecho" in the history, even if another in the session does have them', async () => {
    await done('Ronda lunar', 'a')
    await done('Remo', 'a', { weightKg: 30, reps: 5 })
    await repos.maxes.add({ exerciseName: 'Ronda lunar', weightKg: 1, source: 'manual' })
    const { user } = renderProgress()
    const row = await screen.findByRole('link', { name: /Ronda lunar/ })
    expect(row).toHaveTextContent('Hecho ·')
    await user.click(row)
    expect(await screen.findByRole('list', { name: 'Sesiones' })).toHaveTextContent(/Hecho$/)
    expect(screen.getByText(/Última vez/).parentElement).toHaveTextContent('Hecho')
  })
})
