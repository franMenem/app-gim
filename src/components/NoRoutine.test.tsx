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
  test('mientras no sabe, dice que está trayendo los datos, debajo de lo de arriba', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(0)
    show()
    expect(screen.getByText('Cargando…')).toBeInTheDocument() // todavía lee el teléfono
    expect(await screen.findByText('Trayendo tus datos…')).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByText('Arriba')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: HEADING })).not.toBeInTheDocument()
  })

  test('si la primera sincronización falló, muestra la pantalla vacía con el aviso y el camino a Cuenta', async () => {
    await db.meta.put({ key: 'syncProblem', value: 'offline' })
    show()
    expect(await screen.findByRole('heading', { name: HEADING })).toBeInTheDocument()
    expect(screen.getByText(FAILED)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver Cuenta' })).toHaveAttribute('href', '/cuenta')
    expect(screen.getByRole('link', { name: 'Agregar una rutina' })).toHaveAttribute('href', '/rutinas/agregar')
  })

  test('ya sincronizada, es la pantalla vacía de siempre', async () => {
    await db.meta.put({ key: 'lastSyncAt', value: new Date().toISOString() })
    show()
    expect(await screen.findByRole('heading', { name: HEADING })).toBeInTheDocument()
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Ver Cuenta' })).not.toBeInTheDocument()
  })
})
