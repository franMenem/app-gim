import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { CloudProvider } from '../data/CloudProvider'
import { db } from '../data/db'
import { resetDb } from '../test/renderScreen'
import { NoRoutine } from './NoRoutine'

beforeEach(async () => {
  await resetDb()
  vi.spyOn(performance, 'now').mockReturnValue(60_000)
})
afterEach(() => vi.restoreAllMocks())

const show = () =>
  render(
    <CloudProvider db={db} account={{ id: 'a1', username: 'ana', isOwner: false }}>
      <MemoryRouter useTransitions={false}><NoRoutine top={<p>Arriba</p>} /></MemoryRouter>
    </CloudProvider>,
  )
const HEADING = 'Todavía no tenés una rutina'
const FAILED = 'Todavía no pudimos traer los datos de tu cuenta.'

describe('NoRoutine', () => {
  test('while it does not know, it says it is fetching the data, below what is on top', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(0)
    show()
    expect(screen.getByText('Cargando…')).toBeInTheDocument() // still reading the phone
    expect(await screen.findByText('Trayendo tus datos…')).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByText('Arriba')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: HEADING })).not.toBeInTheDocument()
  })

  test('if the first sync failed, it shows the empty screen with the notice and the way to Account', async () => {
    await db.meta.put({ key: 'syncProblem', value: 'offline' })
    show()
    expect(await screen.findByRole('heading', { name: HEADING })).toBeInTheDocument()
    expect(screen.getByText(FAILED)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver Cuenta' })).toHaveAttribute('href', '/cuenta')
    expect(screen.getByRole('link', { name: 'Agregar una rutina' })).toHaveAttribute('href', '/rutinas/agregar')
  })

  test('once synced, it is the usual empty screen', async () => {
    await db.meta.put({ key: 'lastSyncAt', value: new Date().toISOString() })
    show()
    expect(await screen.findByRole('heading', { name: HEADING })).toBeInTheDocument()
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Ver Cuenta' })).not.toBeInTheDocument()
  })
})
