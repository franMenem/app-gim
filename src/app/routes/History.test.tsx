import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { History } from './History'
import { db } from '../../data/db'
import { ReposProvider } from '../../data/ReposProvider'
import { exerciseKey } from '../../domain/text'
import { swap } from '../../domain/overrides'
import { repos, resetDb } from '../../test/renderScreen'
import { formatDayMonth, formatShortDate } from '../../lib/format'
import { DOUBLE_TAP_MS } from '../../lib/touch'
import type { ExerciseMax, SetLog } from '../../domain/types'

const DAY = 24 * 60 * 60 * 1000
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString()

function Probe() {
  const { pathname, state } = useLocation()
  return <div data-testid="location">{pathname}|{JSON.stringify(state)}</div>
}

function renderHistory(key: string, state?: unknown) {
  const user = userEvent.setup()
  const view = render(
    <ReposProvider repos={repos}>
      <MemoryRouter useTransitions={false} initialEntries={[{ pathname: `/historial/${encodeURIComponent(key)}`, state }]}>
        <Routes>
          <Route path="/historial/:exerciseKey" element={<History />} />
          <Route path="*" element={<div>Otra pantalla</div>} />
        </Routes>
        <Probe />
      </MemoryRouter>
    </ReposProvider>,
  )
  return { user, currentPath: () => view.getByTestId('location').textContent, ...view }
}

let counter = 0
async function addLog(name: string, sessionId: string, setNumber: number, doneAt: string, values: Partial<SetLog> = {}) {
  counter += 1
  const log: SetLog = {
    id: `log-${counter}`, createdAt: doneAt, updatedAt: doneAt, sessionId, exerciseName: name, exerciseKey: exerciseKey(name),
    setNumber, doneAt, ...values,
  }
  await db.setLogs.add(log)
}

/** A session with the given sets (weight and reps per set) `days` days ago. */
async function addSession(name: string, sessionId: string, days: number, sets: Array<[number | undefined, number]>) {
  for (const [i, [weightKg, reps]] of sets.entries()) {
    await addLog(name, sessionId, i + 1, new Date(Date.parse(ago(days)) + i * 60_000).toISOString(), { reps, ...(weightKg !== undefined ? { weightKg } : {}) })
  }
}

beforeEach(async () => {
  await resetDb()
  counter = 0
})
afterEach(() => vi.restoreAllMocks())

describe('with history', () => {
  beforeEach(async () => {
    await addSession('Back Squat', 's1', 42, [[70, 6], [70, 6], [70, 6], [70, 6]])
    await addSession('Back Squat', 's2', 28, [[70, 6], [70, 6], [70, 6], [70, 6]])
    await addSession('Back Squat', 's3', 21, [[72, 6], [72, 6], [72, 6], [72, 5]])
    await addSession('Back Squat', 's4', 14, [[72, 6], [72, 6], [72, 6], [72, 6]])
    await addSession('Back Squat', 's5', 7, [[72.5, 5], [72.5, 5], [72.5, 5], [72.5, 5]])
  })

  test('shows last time, a month ago and the list of sessions with comma decimals in the weights', async () => {
    renderHistory('back squat')

    expect(await screen.findByRole('heading', { name: 'Back Squat', level: 1 })).toBeInTheDocument()
    expect(screen.getByText('Historial · 5 sesiones')).toBeInTheDocument()

    const last = screen.getByText(`Última vez · ${formatShortDate(ago(7))}`).parentElement!
    expect(within(last).getByText('72,5 kg × 5')).toBeInTheDocument()
    const month = screen.getByText(`Hace un mes · ${formatShortDate(ago(28))}`).parentElement!
    expect(within(month).getByText('70 kg × 6')).toBeInTheDocument()

    const list = screen.getByRole('list', { name: 'Sesiones' })
    const rows = within(list).getAllByRole('listitem')
    expect(rows).toHaveLength(5)
    expect(rows[0]).toHaveTextContent(`${formatShortDate(ago(7))}72,5 kg · 5 5 5 5`)
    expect(rows[2]).toHaveTextContent('72 kg · 6 6 6 5')
  })

  test('the chart aria-label lists each session with its value', async () => {
    renderHistory('back squat')
    const chart = await screen.findByRole('img', { name: /Peso de trabajo por sesión/ })
    const label = chart.getAttribute('aria-label')!
    expect(label).toMatch(/^Peso de trabajo por sesión: /)
    for (const [days, value] of [[42, '70 kg'], [28, '70 kg'], [21, '72 kg'], [14, '72 kg'], [7, '72,5 kg']] as const) {
      const d = new Date(Date.now() - days * DAY)
      const short = formatShortDate(d).split(' ').slice(1).join(' ') // "8 sep"
      expect(label).toContain(`${short} ${value}`)
    }
    expect(label.split(', ')).toHaveLength(5)
  })

  test('the chart has a single series, no legend, 4 ticks on the axis and only the last point labelled', async () => {
    renderHistory('back squat')
    const chart = await screen.findByRole('img', { name: /Peso de trabajo/ })
    expect(chart.querySelectorAll('polyline')).toHaveLength(1)
    expect(chart.querySelector('polyline')).toHaveAttribute('stroke-width', '2')
    expect(chart.querySelectorAll('circle')).toHaveLength(5)
    expect(screen.queryByText(/leyenda/i)).not.toBeInTheDocument()
    expect(chart.querySelectorAll('text.last-value-label')).toHaveLength(1)
    expect(chart.querySelector('text.last-value-label')).toHaveTextContent('72,5 kg')
    expect(screen.getAllByTestId('y-tick')).toHaveLength(4)
    const ticks = screen.getAllByTestId('y-tick').map((t) => Number((t.textContent ?? '').replace(',', '.')))
    expect(ticks[0]).toBeLessThanOrEqual(70)
    expect(ticks[3]).toBeGreaterThanOrEqual(72.5)
  })

  test('tapping a point shows its date and value, and tapping another or outside changes it or hides it', async () => {
    const { user } = renderHistory('back squat')
    await screen.findByRole('img', { name: /Peso de trabajo/ })
    const targets = screen.getAllByTestId('touch-point')
    expect(targets).toHaveLength(5)
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

    await user.click(targets[2]) // 21 days ago
    const tooltip = screen.getByRole('tooltip')
    expect(tooltip).toHaveTextContent(formatShortDate(ago(21)))
    expect(tooltip).toHaveTextContent('72 kg')

    await user.click(targets[0])
    expect(screen.getByRole('tooltip')).toHaveTextContent('70 kg')
    expect(screen.getByRole('tooltip')).toHaveTextContent(formatShortDate(ago(42)))

    await user.click(targets[0]) // the same point again hides it
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

    await user.click(targets[4])
    expect(screen.getByRole('tooltip')).toHaveTextContent('72,5 kg')
    await user.click(screen.getByTestId('chart-background'))
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })

  test('each point has a touch area at least 44 px wide, even with 12 sessions', async () => {
    for (let i = 0; i < 9; i++) await addSession('Back Squat', `extra${i}`, 50 + i * 7, [[60 + i, 5]])
    renderHistory('back squat')
    await screen.findByRole('img', { name: /Peso de trabajo/ })
    const targets = screen.getAllByTestId('touch-point')
    expect(targets).toHaveLength(12) // the last 12 sessions
    for (const target of targets) expect(Number(target.getAttribute('width'))).toBeGreaterThanOrEqual(44)
    // the areas do not overlap each other
    const xs = targets.map((t) => Number(t.getAttribute('x')))
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(44)
  })

  test('the name shown is the most recent one logged with that key', async () => {
    await addLog('BACK SQUAT', 's6', 1, ago(1), { reps: 5, weightKg: 75 })
    renderHistory('back squat')
    expect(await screen.findByRole('heading', { name: 'BACK SQUAT', level: 1 })).toBeInTheDocument()
  })

  test('a key with accents, slashes or a percent sign is decoded correctly', async () => {
    await addSession('Press 45° / inclinado 100%', 'p1', 3, [[30, 10]])
    renderHistory(exerciseKey('Press 45° / inclinado 100%'))
    expect(await screen.findByRole('heading', { name: 'Press 45° / inclinado 100%', level: 1 })).toBeInTheDocument()
    expect(screen.getByText('Historial · 1 sesión')).toBeInTheDocument()
  })
})

describe('without data', () => {
  test('without data it shows the empty message and does not draw the chart', async () => {
    renderHistory('remo con barra', { name: 'Remo con barra' })
    expect(await screen.findByText('Todavía no registraste este ejercicio.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Remo con barra', level: 1 })).toBeInTheDocument()
    expect(screen.getByText('Historial · 0 sesiones')).toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    expect(screen.queryByText(/Última vez/)).not.toBeInTheDocument()
  })

  test('without data or a name passed in it rebuilds the name from the key', async () => {
    renderHistory('remo con barra')
    expect(await screen.findByRole('heading', { name: 'Remo con barra', level: 1 })).toBeInTheDocument()
  })

  test('while loading it does not show the empty message', () => {
    renderHistory('remo con barra')
    expect(screen.getByText('Cargando…')).toBeInTheDocument()
    expect(screen.queryByText('Todavía no registraste este ejercicio.')).not.toBeInTheDocument()
  })
})

describe('other units and cases', () => {
  test('without weight it charts the reps', async () => {
    await addSession('Dominadas', 'd1', 10, [[undefined, 6], [undefined, 5]])
    await addSession('Dominadas', 'd2', 3, [[undefined, 8], [undefined, 7]])
    renderHistory('dominadas')
    const chart = await screen.findByRole('img', { name: /Repeticiones por sesión/ })
    expect(chart.getAttribute('aria-label')).toContain('8 reps')
    expect(chart.querySelector('text.last-value-label')).toHaveTextContent('8 reps')
    const list = screen.getByRole('list', { name: 'Sesiones' })
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('8 7')
  })

  test('with time it charts the duration', async () => {
    await addLog('Plancha', 'p1', 1, ago(5), { durationSeconds: 30 })
    await addLog('Plancha', 'p2', 1, ago(2), { durationSeconds: 45 })
    renderHistory('plancha')
    const chart = await screen.findByRole('img', { name: /Duración por sesión/ })
    expect(chart.getAttribute('aria-label')).toContain('45 s')
  })

  test('with a single session it shows the chart with one point and does not repeat the month-ago card', async () => {
    await addSession('Remo', 'r1', 40, [[50, 8]])
    renderHistory('remo')
    const chart = await screen.findByRole('img', { name: /Peso de trabajo/ })
    expect(chart.querySelectorAll('circle')).toHaveLength(1)
    expect(screen.queryByText(/Hace un mes/)).not.toBeInTheDocument()
  })

  test('the back button returns to the previous screen', async () => {
    await addSession('Remo', 'r1', 4, [[50, 8]])
    const { user, currentPath } = renderHistory('remo')
    await user.click(await screen.findByRole('button', { name: 'Volver' }))
    expect(currentPath()).toBe('/|null')
  })
})

/**
 * A session without sets does not count for "En su lugar hiciste": something that does not touch these histories is
 * logged in it.
 */
const didSomething = (sessionId: string) =>
  repos.sessions.logSet({ sessionId, exerciseName: 'Plancha', setNumber: 1, durationSeconds: 30, doneAt: ago(1) })

describe('instead', () => {
  test('"En su lugar hiciste X" leads to the history of X', async () => {
    const routine = await repos.routines.importDraft({
      days: [{ name: 'Lunes', items: [{ block: 'Fuerza', name: 'Back Squat', sets: 3, reps: '5', alternatives: [{ name: 'Prensa a una pierna' }] }] }],
    }, 'Rutina')
    const tree = (await repos.routines.getTree(routine.id))!
    const item = tree.days[0].items[0]
    const session = await repos.sessions.start(routine.id, tree.days[0].id)
    await repos.sessions.setOverrides(session.id, swap(session.overrides, item.id, 'Prensa a una pierna'))
    await didSomething(session.id)
    await repos.sessions.finish(session.id, {})
    await addSession('Back Squat', 's1', 7, [[72, 5]])

    const { user, currentPath } = renderHistory('back squat')
    const button = await screen.findByRole('button', { name: /En su lugar hiciste Prensa a una pierna 1 vez/ })
    await user.click(button)
    await waitFor(() => expect(currentPath()).toBe(`/historial/prensa%20a%20una%20pierna|${JSON.stringify({ name: 'Prensa a una pierna' })}`))
  })

  test("moving to another exercise does not show the previous one's data while loading", async () => {
    const routine = await repos.routines.importDraft({
      days: [{ name: 'Lunes', items: [{ block: 'Fuerza', name: 'Back Squat', sets: 3, reps: '5', alternatives: [{ name: 'Prensa a una pierna' }] }] }],
    }, 'Rutina')
    const tree = (await repos.routines.getTree(routine.id))!
    const item = tree.days[0].items[0]
    const session = await repos.sessions.start(routine.id, tree.days[0].id)
    await repos.sessions.setOverrides(session.id, swap(session.overrides, item.id, 'Prensa a una pierna'))
    await didSomething(session.id)
    await repos.sessions.finish(session.id, {})
    await addSession('Back Squat', 's1', 7, [[72, 5]])

    const real = repos.history.logsForExercise.bind(repos.history)
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    vi.spyOn(repos.history, 'logsForExercise').mockImplementation(async (key) => {
      if (key === 'prensa a una pierna') await gate
      return real(key)
    })

    const { user } = renderHistory('back squat')
    await screen.findByRole('heading', { name: 'Back Squat', level: 1 })
    await user.click(await screen.findByRole('button', { name: /En su lugar hiciste Prensa a una pierna 1 vez/ }))

    expect(await screen.findByText('Cargando…')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Back Squat', level: 1 })).not.toBeInTheDocument()
    release()
    expect(await screen.findByRole('heading', { name: 'Prensa a una pierna', level: 1 })).toBeInTheDocument()
  })

  test('several times is said in the plural and without swaps the button does not appear', async () => {
    const routine = await repos.routines.importDraft({
      days: [{ name: 'Lunes', items: [{ block: 'Fuerza', name: 'Back Squat', sets: 3, reps: '5', alternatives: [{ name: 'Prensa' }] }] }],
    }, 'Rutina')
    const tree = (await repos.routines.getTree(routine.id))!
    const item = tree.days[0].items[0]
    for (let i = 0; i < 2; i++) {
      const s = await repos.sessions.start(routine.id, tree.days[0].id)
      await repos.sessions.setOverrides(s.id, swap(s.overrides, item.id, 'Prensa'))
      await didSomething(s.id)
      await repos.sessions.finish(s.id, {})
    }
    await addSession('Back Squat', 's1', 7, [[72, 5]])
    renderHistory('back squat')
    expect(await screen.findByRole('button', { name: /En su lugar hiciste Prensa 2 veces/ })).toBeInTheDocument()
  })

  test('without alternatives done it does not show the button', async () => {
    await addSession('Back Squat', 's1', 7, [[72, 5]])
    renderHistory('back squat')
    await screen.findByRole('img', { name: /Peso de trabajo/ })
    expect(screen.queryByRole('button', { name: /En su lugar hiciste/ })).not.toBeInTheDocument()
  })
})

let maxCounter = 0
/** A 1RM with whatever date is needed: the repository always sets the current one. */
async function addMax(name: string, weightKg: number, days: number, source: ExerciseMax['source'] = 'manual') {
  maxCounter += 1
  const at = ago(days)
  await db.exerciseMaxes.add({
    id: `max-${maxCounter}`, createdAt: at, updatedAt: at, exerciseName: name, exerciseKey: exerciseKey(name), weightKg, source, setAt: at,
  })
}

const maxCard = () => screen.findByRole('region', { name: 'Tu RM' })
const ROUGH = 'Con más de 10 repeticiones el cálculo es menos preciso.'

describe('"Tu RM" card', () => {
  beforeEach(async () => {
    await addSession('Press banca', 's1', 14, [[50, 5]])
    await addSession('Press banca', 's2', 3, [[55, 5]])
  })

  test('without a 1RM it says so, suggests the estimate and lets you enter it', async () => {
    const { user } = renderHistory('press banca')
    const card = within(await maxCard())
    expect(card.getByText('Todavía no cargaste tu RM')).toBeInTheDocument()
    expect(card.getByText(`Con tu serie de 55 kg × 5 del ${formatShortDate(ago(3))}, tu RM sería de 64 kg.`)).toBeInTheDocument()

    await user.click(card.getByRole('button', { name: 'Cargar RM' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Tu RM de Press banca' }))
    expect(sheet.getByLabelText('RM (kg)')).toHaveValue('64')
    await user.click(sheet.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('with a 1RM it shows the kilos, since when and how it was entered; "Cambiar" brings the current one without an estimate', async () => {
    await addMax('Press banca', 70, 10, 'estimated')
    const { user } = renderHistory('press banca')
    const card = within(await maxCard())
    expect(card.getByText('70 kg')).toBeInTheDocument()
    expect(card.getByText(`Desde el ${formatDayMonth(ago(10))} · estimado`)).toBeInTheDocument()
    expect(card.queryByText(/Con tu serie/)).not.toBeInTheDocument()

    await user.click(card.getByRole('button', { name: 'Cambiar' }))
    const sheet = within(screen.getByRole('dialog'))
    expect(sheet.getByLabelText('RM (kg)')).toHaveValue('70')
    expect(sheet.queryByText(/Estimado con/)).not.toBeInTheDocument()
  })

  test('"Usar N kg" saves the estimate and the card updates', async () => {
    await addMax('Press banca', 61, 10)
    const { user } = renderHistory('press banca')
    const card = within(await maxCard())
    expect(card.getByText(`Desde el ${formatDayMonth(ago(10))} · a mano`)).toBeInTheDocument()
    await user.click(card.getByRole('button', { name: 'Usar 64 kg' }))
    // just opened, the sheet ignores "Guardar RM"
    await new Promise((done) => setTimeout(done, DOUBLE_TAP_MS))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Guardar RM' }))
    expect(await card.findByText(/· estimado/)).toBeInTheDocument()
    expect(card.getByText('64 kg')).toBeInTheDocument()
    expect(card.queryByRole('button', { name: /Usar/ })).not.toBeInTheDocument()
    expect((await repos.maxes.forExercise('press banca'))[0]).toMatchObject({ exerciseName: 'Press banca', weightKg: 64, source: 'estimated' })
  })

  test('a suggestion from more than 10 reps warns about it', async () => {
    await addSession('Curl', 'c1', 2, [[20, 12]])
    renderHistory('curl')
    expect(within(await maxCard()).getByText(ROUGH)).toBeInTheDocument()
  })

  test('the bottom sheet tells what changes in the loads of the routine in use', async () => {
    const routine = await repos.routines.importDraft({
      days: [{ name: 'Lunes', items: [{ block: 'Fuerza', name: 'PRESS  Banca', sets: 3, reps: '5', targetLoad: '75%', alternatives: [] }] }],
    }, 'Rutina')
    expect(routine.id).toBeTruthy()
    await addMax('Press banca', 61, 10)
    const { user } = renderHistory('press banca')
    await user.click(within(await maxCard()).getByRole('button', { name: 'Usar 64 kg' }))
    expect(await within(screen.getByRole('dialog')).findByText('Tu carga (75%) pasa de 45 a 47,5 kg.')).toBeInTheDocument()
  })

  test('marked as bodyweight it is there even without weights, with "Cargar RM"', async () => {
    await addSession('Dominadas', 'd1', 3, [[undefined, 8]])
    await repos.profile.setMarked('Dominadas', true)
    const { user } = renderHistory('dominadas')
    await user.click(within(await maxCard()).getByRole('button', { name: 'Cargar RM' }))
    expect(screen.getByRole('dialog', { name: 'Tu RM de Dominadas' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'RM estimado' })).not.toBeInTheDocument()
  })

  test('works without sessions and takes the name from the latest 1RM', async () => {
    await addMax('Peso Muerto', 100, 40)
    await addMax('Peso muerto', 110, 2)
    renderHistory('peso muerto')
    expect(await screen.findByRole('heading', { name: 'Peso muerto', level: 1 })).toBeInTheDocument()
    expect(within(await maxCard()).getByText('110 kg')).toBeInTheDocument()
    expect(screen.getByText('Todavía no registraste este ejercicio.')).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'Tus RM' })).getAllByRole('listitem')).toHaveLength(2)
  })
})

describe('exercises that take no 1RM', () => {
  const row = (name: string, reps: string, targetLoad?: string) => ({ block: 'B', name, sets: 3, reps, alternatives: [], ...(targetLoad ? { targetLoad } : {}) })
  beforeEach(async () => {
    await repos.routines.importDraft({ days: [{ name: 'Lunes', items: [
      row('Bici', '5 min', 'Suave'), row('Sentadilla', '5', '75%'), row('Militar', '5', '40 kg'), row('Plancha', '30 seg'),
    ] }] }, 'R')
  })

  test.each([['bici', 0], ['dominadas', 1]])('without weight anywhere there is no card, text or button: %s', async (key, sessions) => {
    if (sessions) await addSession('Dominadas', 'd1', 3, [[undefined, 8]])
    renderHistory(key)
    expect(await screen.findByText(`Historial · ${sessions} ${sessions === 1 ? 'sesión' : 'sesiones'}`)).toBeInTheDocument()
    // the switch is still there: it is the way to say that it carries added weight
    expect(await screen.findByRole('switch', { name: 'Con peso corporal' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Tu RM' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cargar RM' })).not.toBeInTheDocument()
  })

  test.each(['sentadilla', 'militar'])('with a percentage or kilos in the routine it is offered without any set: %s', async (key) => {
    renderHistory(key)
    expect(within(await maxCard()).getByRole('button', { name: 'Cargar RM' })).toBeInTheDocument()
  })

  test('a 1RM already entered is shown and can be changed', async () => {
    await addMax('Plancha', 10, 2)
    renderHistory('plancha')
    const card = within(await maxCard())
    expect(card.getByText('10 kg')).toBeInTheDocument()
    expect(card.getByRole('button', { name: 'Cambiar' })).toBeInTheDocument()
  })
})

describe('estimated 1RM chart', () => {
  beforeEach(async () => {
    await addSession('Press banca', 's1', 14, [[50, 5]])
    await addSession('Press banca', 's2', 3, [[55, 5]])
  })

  test('starts on "Peso", and switching to 1RM shows the estimate, the 1RM line and the note', async () => {
    await addMax('Press banca', 61, 10)
    const { user } = renderHistory('press banca')
    const weight = await screen.findByRole('button', { name: 'Peso' })
    const rm = screen.getByRole('button', { name: 'RM estimado' })
    expect(weight).toHaveAttribute('aria-pressed', 'true')
    expect(rm).toHaveAttribute('aria-pressed', 'false')
    expect(weight).toHaveClass('h-11')
    expect(rm).toHaveClass('h-11')
    expect(screen.queryByTestId('reference-line')).not.toBeInTheDocument()

    await user.click(rm)
    expect(rm).toHaveAttribute('aria-pressed', 'true')
    const chart = screen.getByRole('img', { name: /RM estimado por sesión/ })
    expect(chart.getAttribute('aria-label')).toContain('64 kg')
    expect(chart.getAttribute('aria-label')).toMatch(/Tu RM: 61 kg$/)
    expect(screen.getByTestId('reference-line')).toHaveAttribute('stroke-dasharray')
    expect(screen.getByText('Tu RM 61')).toBeInTheDocument()
    expect(screen.getByText('Si en la serie te sobraban repeticiones, tu RM real es más alto.')).toBeInTheDocument()
    expect(screen.queryByText(ROUGH)).not.toBeInTheDocument()
  })

  test('without a 1RM there is no reference line', async () => {
    const { user } = renderHistory('press banca')
    await user.click(await screen.findByRole('button', { name: 'RM estimado' }))
    expect(screen.queryByTestId('reference-line')).not.toBeInTheDocument()
  })

  test('the axis includes the reference and the last point label is not cut off', async () => {
    await addMax('Press banca', 90, 1)
    const { user } = renderHistory('press banca')
    await user.click(await screen.findByRole('button', { name: 'RM estimado' }))
    const ticks = screen.getAllByTestId('y-tick').map((t) => Number((t.textContent ?? '').replace(',', '.')))
    expect(ticks[3]).toBeGreaterThanOrEqual(90)
    const chart = screen.getByRole('img', { name: /RM estimado/ })
    // the letter height fits above the baseline
    expect(Number(chart.querySelector('text.last-value-label')!.getAttribute('y'))).toBeGreaterThanOrEqual(11)
  })

  test('if the reference is at the height of the last point, its label drops below', async () => {
    await addMax('Press banca', 64, 1)
    const { user } = renderHistory('press banca')
    await user.click(await screen.findByRole('button', { name: 'RM estimado' }))
    const line = Number(screen.getByTestId('reference-line').getAttribute('y1'))
    expect(Number(screen.getByText('Tu RM 64').getAttribute('y'))).toBeGreaterThan(line)
  })

  test('warns if any point comes from more than 10 reps', async () => {
    await addSession('Press banca', 's3', 1, [[30, 15]])
    const { user } = renderHistory('press banca')
    await user.click(await screen.findByRole('button', { name: 'RM estimado' }))
    const chart = screen.getByRole('img', { name: /RM estimado/ }).closest('figure')!
    expect(within(chart).getByText(ROUGH)).toBeInTheDocument()
  })

  test('two sessions with the same date do not clash', async () => {
    const error = vi.spyOn(console, 'error')
    const at = ago(20)
    await addLog('Remo', 'a', 1, at, { reps: 5, weightKg: 40 })
    await addLog('Remo', 'b', 1, at, { reps: 5, weightKg: 45 })
    renderHistory('remo')
    await screen.findByRole('img', { name: /Peso de trabajo/ })
    expect(error).not.toHaveBeenCalledWith(expect.stringContaining('same key'), expect.anything(), expect.anything())
  })
})

describe('if the 1RMs cannot be read', () => {
  test('the history shows as usual, without the "Tu RM" card or the list', async () => {
    await addSession('Press banca', 'p1', 2, [[55, 5]])
    vi.spyOn(repos.maxes, 'forExercise').mockRejectedValue(new Error('broken database'))
    renderHistory('press banca')
    expect(await screen.findByRole('list', { name: 'Sesiones' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Tu RM' })).not.toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Tus RM' })).not.toBeInTheDocument()
  })
})

describe('"Tus RM" list', () => {
  beforeEach(async () => {
    await addMax('Press banca', 58, 40)
    await addMax('Press banca', 61, 10, 'estimated')
  })

  const rows = () => within(screen.getByRole('list', { name: 'Tus RM' })).getAllByRole('listitem')

  test('shows each 1RM, the current one first', async () => {
    renderHistory('press banca')
    await maxCard()
    expect(rows()).toHaveLength(2)
    expect(rows()[0]).toHaveTextContent(`${formatShortDate(ago(10))} · estimado61 kg`)
    expect(rows()[1]).toHaveTextContent(`${formatShortDate(ago(40))} · a mano58 kg`)
  })

  test('deletes with two taps on the same row, and the previous one comes back', async () => {
    const { user } = renderHistory('press banca')
    await maxCard()
    const trash = within(rows()[0]).getByRole('button', { name: /Borrar RM de 61 kg/ })
    expect(trash).toHaveClass('h-11', 'w-11')
    await user.click(trash)
    expect(within(rows()[0]).getByText('¿Borrar este RM?')).toBeInTheDocument()
    await user.click(within(rows()[0]).getByRole('button', { name: 'Cancelar' }))
    expect(await repos.maxes.forExercise('press banca')).toHaveLength(2)

    await user.click(within(rows()[0]).getByRole('button', { name: /Borrar RM de 61 kg/ }))
    await user.click(within(rows()[0]).getByRole('button', { name: 'Borrar' }))
    await waitFor(() => expect(rows()).toHaveLength(1))
    expect(within(await maxCard()).getByText('58 kg')).toBeInTheDocument()
  })

  test('focus moves to "Borrar", which announces the question, and on cancel returns to the trash button', async () => {
    const { user } = renderHistory('press banca')
    await maxCard()
    const trash = () => within(rows()[0]).getByRole('button', { name: /Borrar RM de 61 kg/ })
    await user.click(trash())
    const confirm = within(rows()[0]).getByRole('button', { name: 'Borrar' })
    expect(confirm).toHaveFocus()
    expect(confirm).toHaveAccessibleDescription('¿Borrar este RM?')
    await user.click(within(rows()[0]).getByRole('button', { name: 'Cancelar' }))
    expect(trash()).toHaveFocus()
  })

  test('if it cannot be deleted it warns and the row stays', async () => {
    vi.spyOn(repos.maxes, 'remove').mockRejectedValue(new Error('broken database'))
    const { user } = renderHistory('press banca')
    await maxCard()
    await user.click(within(rows()[0]).getByRole('button', { name: /Borrar RM de/ }))
    await user.click(within(rows()[0]).getByRole('button', { name: 'Borrar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo borrar el RM. Probá de nuevo.')
    expect(rows()).toHaveLength(2)
  })
})
