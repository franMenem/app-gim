import { beforeEach, describe, expect, test, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import { Runs } from './Runs'
import { db } from '../../data/db'
import { renderScreen, repos, resetDb } from '../../test/renderScreen'
import { localDay } from '../../domain/reminders'
import { formatShortDate, parseDay } from '../../lib/format'

/* Datos inventados. */
const render = () => renderScreen('/correr', { '/correr': <Runs />, '/correr/nueva': <div>Nueva</div>, '/correr/:id': <div>Editar</div> })
const shown = (day: string) => formatShortDate(parseDay(day))
const daysAgo = (n: number) => {
  const date = new Date()
  date.setDate(date.getDate() - n)
  return localDay(date)
}
const save = (day: string, name: string, distanceMeters?: number, durationSeconds?: number) =>
  repos.runs.save({ day, name, ...(distanceMeters ? { distanceMeters } : {}), ...(durationSeconds ? { durationSeconds } : {}) })
const chart = () => screen.queryByRole('img')

beforeEach(async () => {
  await resetDb()
  vi.useRealTimers()
})

describe('Carrera', () => {
  test('vacía', async () => {
    render()
    expect(await screen.findByText('Todavía no anotaste ninguna carrera.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Anotar carrera' })).toHaveAttribute('href', '/correr/nueva')
    expect(screen.queryByText(/Esta semana/)).not.toBeInTheDocument()
    expect(chart()).not.toBeInTheDocument()
  })

  test('kilómetros de esta semana y la anterior, y la lista con su resumen', async () => {
    await save(daysAgo(0), 'Rodaje', 5000, 1880)
    await save(daysAgo(7), 'Rodaje', 10_000)
    const old = await repos.runs.save({ day: '2026-03-01', name: 'Cuestas', intervals: Array.from({ length: 8 }, () => ({ durationSeconds: 20 })) })
    render()
    expect(await screen.findByText('Esta semana 5 km · La anterior 10 km')).toBeInTheDocument()
    const rows = within(screen.getByRole('list', { name: 'Salidas' })).getAllByRole('link')
    expect(rows.map((r) => r.textContent)).toEqual([
      `${shown(daysAgo(0))}5 km · 31:20 · 6:16 /km`, `${shown(daysAgo(7))}10 km`, `${shown('2026-03-01')}8 pasadas · 2:40`,
    ])
    expect(rows[2]).toHaveAttribute('href', `/correr/${old.id}`)
  })

  test('sin kilómetros en la semana dice las salidas', async () => {
    await save(daysAgo(0), 'Rodaje', undefined, 600)
    render()
    expect(await screen.findByText('Esta semana 1 salida · La anterior 0 salidas')).toBeInTheDocument()
  })

  test('un chip por nombre y el gráfico de ritmo desde dos salidas, sin correr las fechas un día', async () => {
    await save('2026-03-01', 'Rodaje', 5000, 1750)
    await save('2026-03-08', 'Rodaje', 5000, 1700)
    await save('2026-03-09', 'Cuestas', 2000, 900)
    const { user } = render()
    const cuestas = await screen.findByRole('button', { name: 'Cuestas' })
    expect(cuestas).toHaveAttribute('aria-pressed', 'true')
    expect(chart()).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Rodaje' }))
    expect(screen.getByText('Ritmo por salida (más abajo es más rápido)')).toBeInTheDocument()
    expect(chart()).toHaveAccessibleName('Ritmo por salida (más abajo es más rápido): 1 mar 5:50, 8 mar 5:40')
    for (const mark of screen.getAllByTestId('marca-y')) expect(mark.textContent).toMatch(/^\d+:\d\d$/)
  })

  test('el nombre viejo y el nuevo de un ejercicio renombrado van juntos', async () => {
    await save('2026-03-01', 'Ronda vieja', 1000, 300)
    await save('2026-03-08', 'Ronda lunar', 1000, 290)
    const at = '2026-03-02T00:00:00.000Z'
    await db.exerciseAliases.put({ id: 'ronda vieja', fromName: 'Ronda vieja', toName: 'Ronda lunar', renamedAt: at, createdAt: at, updatedAt: at })
    render()
    expect(await screen.findByRole('button', { name: 'Ronda lunar' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ronda vieja' })).not.toBeInTheDocument()
    expect(chart()).toHaveAccessibleName(/1 mar 5:00, 8 mar 4:50/)
  })
})
