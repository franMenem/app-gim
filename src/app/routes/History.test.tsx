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
import { formatShortDate } from '../../lib/format'
import type { SetLog } from '../../domain/types'

const DAY = 24 * 60 * 60 * 1000
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString()

function Probe() {
  const { pathname, state } = useLocation()
  return <div data-testid="ubicacion">{pathname}|{JSON.stringify(state)}</div>
}

function renderHistory(key: string, state?: unknown) {
  const user = userEvent.setup()
  const view = render(
    <ReposProvider repos={repos}>
      <MemoryRouter initialEntries={[{ pathname: `/historial/${encodeURIComponent(key)}`, state }]}>
        <Routes>
          <Route path="/historial/:exerciseKey" element={<History />} />
          <Route path="*" element={<div>Otra pantalla</div>} />
        </Routes>
        <Probe />
      </MemoryRouter>
    </ReposProvider>,
  )
  return { user, ubicacion: () => view.getByTestId('ubicacion').textContent, ...view }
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

/** Una sesión con las series indicadas (peso y repeticiones por serie) hace `days` días. */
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

describe('con historial', () => {
  beforeEach(async () => {
    await addSession('Back Squat', 's1', 42, [[70, 6], [70, 6], [70, 6], [70, 6]])
    await addSession('Back Squat', 's2', 28, [[70, 6], [70, 6], [70, 6], [70, 6]])
    await addSession('Back Squat', 's3', 21, [[72, 6], [72, 6], [72, 6], [72, 5]])
    await addSession('Back Squat', 's4', 14, [[72, 6], [72, 6], [72, 6], [72, 6]])
    await addSession('Back Squat', 's5', 7, [[72.5, 5], [72.5, 5], [72.5, 5], [72.5, 5]])
  })

  test('muestra última vez, hace un mes y la lista de sesiones con pesos con coma', async () => {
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

  test('el aria-label del gráfico enumera cada sesión con su valor', async () => {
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

  test('el gráfico tiene una sola serie, sin leyenda, con 4 marcas en el eje y solo el último punto etiquetado', async () => {
    renderHistory('back squat')
    const chart = await screen.findByRole('img', { name: /Peso de trabajo/ })
    expect(chart.querySelectorAll('polyline')).toHaveLength(1)
    expect(chart.querySelector('polyline')).toHaveAttribute('stroke-width', '2')
    expect(chart.querySelectorAll('circle')).toHaveLength(5)
    expect(screen.queryByText(/leyenda/i)).not.toBeInTheDocument()
    expect(chart.querySelectorAll('text.etiqueta-ultimo')).toHaveLength(1)
    expect(chart.querySelector('text.etiqueta-ultimo')).toHaveTextContent('72,5 kg')
    expect(screen.getAllByTestId('marca-y')).toHaveLength(4)
    const ticks = screen.getAllByTestId('marca-y').map((t) => Number((t.textContent ?? '').replace(',', '.')))
    expect(ticks[0]).toBeLessThanOrEqual(70)
    expect(ticks[3]).toBeGreaterThanOrEqual(72.5)
  })

  test('tocar un punto muestra su fecha y valor, y tocar otro o afuera lo cambia o lo oculta', async () => {
    const { user } = renderHistory('back squat')
    await screen.findByRole('img', { name: /Peso de trabajo/ })
    const targets = screen.getAllByTestId('punto-tactil')
    expect(targets).toHaveLength(5)
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

    await user.click(targets[2]) // hace 21 días
    const tooltip = screen.getByRole('tooltip')
    expect(tooltip).toHaveTextContent(formatShortDate(ago(21)))
    expect(tooltip).toHaveTextContent('72 kg')

    await user.click(targets[0])
    expect(screen.getByRole('tooltip')).toHaveTextContent('70 kg')
    expect(screen.getByRole('tooltip')).toHaveTextContent(formatShortDate(ago(42)))

    await user.click(targets[0]) // el mismo punto otra vez lo oculta
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

    await user.click(targets[4])
    expect(screen.getByRole('tooltip')).toHaveTextContent('72,5 kg')
    await user.click(screen.getByTestId('fondo-grafico'))
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })

  test('cada punto tiene un área táctil de al menos 44 px de ancho, aunque haya 12 sesiones', async () => {
    for (let i = 0; i < 9; i++) await addSession('Back Squat', `extra${i}`, 50 + i * 7, [[60 + i, 5]])
    renderHistory('back squat')
    await screen.findByRole('img', { name: /Peso de trabajo/ })
    const targets = screen.getAllByTestId('punto-tactil')
    expect(targets).toHaveLength(12) // las últimas 12 sesiones
    for (const target of targets) expect(Number(target.getAttribute('width'))).toBeGreaterThanOrEqual(44)
    // las áreas no se pisan entre sí
    const xs = targets.map((t) => Number(t.getAttribute('x')))
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(44)
  })

  test('el nombre mostrado es el más reciente que se registró con esa clave', async () => {
    await addLog('BACK SQUAT', 's6', 1, ago(1), { reps: 5, weightKg: 75 })
    renderHistory('back squat')
    expect(await screen.findByRole('heading', { name: 'BACK SQUAT', level: 1 })).toBeInTheDocument()
  })

  test('una clave con acentos, barras o porcentaje se decodifica bien', async () => {
    await addSession('Press 45° / inclinado 100%', 'p1', 3, [[30, 10]])
    renderHistory(exerciseKey('Press 45° / inclinado 100%'))
    expect(await screen.findByRole('heading', { name: 'Press 45° / inclinado 100%', level: 1 })).toBeInTheDocument()
    expect(screen.getByText('Historial · 1 sesión')).toBeInTheDocument()
  })
})

describe('sin datos', () => {
  test('sin datos muestra el mensaje vacío y no dibuja el gráfico', async () => {
    renderHistory('remo con barra', { name: 'Remo con barra' })
    expect(await screen.findByText('Todavía no registraste este ejercicio.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Remo con barra', level: 1 })).toBeInTheDocument()
    expect(screen.getByText('Historial · 0 sesiones')).toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    expect(screen.queryByText(/Última vez/)).not.toBeInTheDocument()
  })

  test('sin datos ni nombre de origen reconstruye el nombre desde la clave', async () => {
    renderHistory('remo con barra')
    expect(await screen.findByRole('heading', { name: 'Remo con barra', level: 1 })).toBeInTheDocument()
  })

  test('mientras carga no muestra el mensaje vacío', () => {
    renderHistory('remo con barra')
    expect(screen.getByText('Cargando…')).toBeInTheDocument()
    expect(screen.queryByText('Todavía no registraste este ejercicio.')).not.toBeInTheDocument()
  })
})

describe('otras unidades y casos', () => {
  test('sin peso grafica las repeticiones', async () => {
    await addSession('Dominadas', 'd1', 10, [[undefined, 6], [undefined, 5]])
    await addSession('Dominadas', 'd2', 3, [[undefined, 8], [undefined, 7]])
    renderHistory('dominadas')
    const chart = await screen.findByRole('img', { name: /Repeticiones por sesión/ })
    expect(chart.getAttribute('aria-label')).toContain('8 reps')
    expect(chart.querySelector('text.etiqueta-ultimo')).toHaveTextContent('8 reps')
    const list = screen.getByRole('list', { name: 'Sesiones' })
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('8 7')
  })

  test('con tiempo grafica la duración', async () => {
    await addLog('Plancha', 'p1', 1, ago(5), { durationSeconds: 30 })
    await addLog('Plancha', 'p2', 1, ago(2), { durationSeconds: 45 })
    renderHistory('plancha')
    const chart = await screen.findByRole('img', { name: /Duración por sesión/ })
    expect(chart.getAttribute('aria-label')).toContain('45 s')
  })

  test('con una sola sesión muestra el gráfico con un punto y no repite la tarjeta de hace un mes', async () => {
    await addSession('Remo', 'r1', 40, [[50, 8]])
    renderHistory('remo')
    const chart = await screen.findByRole('img', { name: /Peso de trabajo/ })
    expect(chart.querySelectorAll('circle')).toHaveLength(1)
    expect(screen.queryByText(/Hace un mes/)).not.toBeInTheDocument()
  })

  test('el botón de volver regresa a la pantalla anterior', async () => {
    await addSession('Remo', 'r1', 4, [[50, 8]])
    const { user, ubicacion } = renderHistory('remo')
    await user.click(await screen.findByRole('button', { name: 'Volver' }))
    expect(ubicacion()).toBe('/|null')
  })
})

/** Una sesión sin series no cuenta para "En su lugar hiciste": se le registra algo que no toca estos historiales. */
const didSomething = (sessionId: string) =>
  repos.sessions.logSet({ sessionId, exerciseName: 'Plancha', setNumber: 1, durationSeconds: 30, doneAt: ago(1) })

describe('en su lugar', () => {
  test('En su lugar hiciste X lleva al historial de X', async () => {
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

    const { user, ubicacion } = renderHistory('back squat')
    const button = await screen.findByRole('button', { name: /En su lugar hiciste Prensa a una pierna 1 vez/ })
    await user.click(button)
    await waitFor(() => expect(ubicacion()).toBe(`/historial/prensa%20a%20una%20pierna|${JSON.stringify({ name: 'Prensa a una pierna' })}`))
  })

  test('al pasar a otro ejercicio no se ven los datos del anterior mientras carga', async () => {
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

  test('varias veces se dice en plural y sin cambios no aparece el botón', async () => {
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

  test('sin alternativas hechas no muestra el botón', async () => {
    await addSession('Back Squat', 's1', 7, [[72, 5]])
    renderHistory('back squat')
    await screen.findByRole('img', { name: /Peso de trabajo/ })
    expect(screen.queryByRole('button', { name: /En su lugar hiciste/ })).not.toBeInTheDocument()
  })
})
