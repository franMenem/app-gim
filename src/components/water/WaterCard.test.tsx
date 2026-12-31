import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { CloudProvider } from '../../data/CloudProvider'
import { db } from '../../data/db'
import { DOUBLE_TAP_MS } from '../../lib/touch'
import { renderScreen, repos, resetDb } from '../../test/renderScreen'
import { WaterCard } from './WaterCard'

const TODAY = '2026-03-10'
const account = { id: 'a1', username: 'ana', isOwner: false }

const show = () => renderScreen('/', { '/': <WaterCard more />, '/agua': <div />, '/agua/ajustes': <div /> })
const showConnected = () => renderScreen('/', { '/': <CloudProvider db={db} account={account}><WaterCard more /></CloudProvider> })
const card = () => screen.findByRole('region', { name: 'Agua' })
/** The total at zero: without the anchor, "0 ml" is also inside "250 ml". */
const NOTHING = /(?<![\d.])0 ml hoy/
const glass = () => screen.getByRole('button', { name: 'Sumar un vaso, 250 ml' })
const bottle = () => screen.getByRole('button', { name: 'Sumar una botella, 500 ml' })
const logs = () => db.waterLogs.toArray()
/** The next tap is already another gesture. */
const later = () => vi.setSystemTime(Date.now() + DOUBLE_TAP_MS)

beforeEach(async () => {
  await resetDb()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 2, 10, 12, 0))
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('sumar y deshacer', () => {
  test('sin nada: "0 ml", sin deshacer y con los dos caminos', async () => {
    const { user, currentPath } = show()
    expect(await card()).toHaveTextContent(NOTHING)
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Deshacer/ })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver más' })).toHaveAttribute('href', '/agua')
    await user.click(screen.getByRole('link', { name: 'Poner un objetivo' }))
    expect(currentPath()).toBe('/agua/ajustes')
  })

  test('un vaso y una botella se suman al día de hoy', async () => {
    await repos.water.saveSettings(TODAY, { goal: 2000 })
    const { user } = show()
    await card()
    await user.click(glass())
    later()
    await user.click(bottle())
    await waitFor(async () => expect(await card()).toHaveTextContent('750 ml de 2.000'))
    expect((await logs()).map((l) => [l.day, l.ml]).sort()).toEqual([[TODAY, 250], [TODAY, 500]])
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '38')
    expect(screen.queryByRole('link', { name: 'Poner un objetivo' })).not.toBeInTheDocument()
  })

  test('los botones usan los tamaños guardados', async () => {
    await repos.water.saveSettings(TODAY, { sizes: { glassMl: 300, bottleMl: 750 } })
    const { user } = show()
    await user.click(await screen.findByRole('button', { name: 'Sumar una botella, 750 ml' }))
    await waitFor(async () => expect(await card()).toHaveTextContent('750 ml hoy'))
    expect(screen.getByRole('button', { name: 'Sumar un vaso, 300 ml' })).toBeInTheDocument()
  })

  test('pasado el objetivo la barra queda llena', async () => {
    await repos.water.saveSettings(TODAY, { goal: 500 })
    await repos.water.add(TODAY, 750)
    show()
    expect(await card()).toHaveTextContent('750 ml de 500')
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100')
  })

  test('un toque doble en el mismo botón suma una sola vez', async () => {
    show()
    await card()
    fireEvent.click(glass())
    fireEvent.click(glass())
    await waitFor(async () => expect(await card()).toHaveTextContent('250 ml hoy'))
    expect(await logs()).toHaveLength(1)
  })

  test('deshacer borra lo último, que es lo que dice, y un toque doble no borra dos', async () => {
    await repos.water.add(TODAY, 250)
    vi.setSystemTime(Date.now() + 1000)
    await repos.water.add(TODAY, 500)
    show()
    const undo = await screen.findByRole('button', { name: 'Deshacer último: 500 ml' })
    fireEvent.click(undo)
    fireEvent.click(undo)
    await screen.findByRole('button', { name: 'Deshacer último: 250 ml' })
    fireEvent.click(screen.getByRole('button', { name: /Deshacer/ }))
    expect((await logs()).map((l) => l.ml)).toEqual([250])
  })

  test('si no se puede guardar, lo dice', async () => {
    vi.spyOn(repos.water, 'add').mockRejectedValueOnce(new Error('disco lleno'))
    const { user } = show()
    await card()
    await user.click(glass())
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo guardar. Probá de nuevo.')
    // without waiting: what was not saved can be retried right away
    await user.click(glass())
    await waitFor(async () => expect(await logs()).toHaveLength(1))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  })
})

describe('la medianoche', () => {
  test('con la pantalla abierta vuelve a cero', async () => {
    vi.setSystemTime(new Date(2026, 2, 10, 23, 59, 59, 700))
    await repos.water.add(TODAY, 250)
    show()
    await waitFor(async () => expect(await card()).toHaveTextContent('250 ml hoy'))
    vi.setSystemTime(new Date(2026, 2, 11, 0, 0, 1))
    await waitFor(async () => expect(await card()).toHaveTextContent(NOTHING), { timeout: 2000 })
  })

  test('un toque pasada la medianoche anota en el día nuevo', async () => {
    vi.setSystemTime(new Date(2026, 2, 10, 23, 59))
    show()
    await card()
    vi.setSystemTime(new Date(2026, 2, 11, 0, 5))
    fireEvent.click(glass())
    await waitFor(async () => expect((await logs()).map((l) => l.day)).toEqual(['2026-03-11']))
  })
})

describe('sin haber traído la cuenta', () => {
  test('esperando y sin nada anotado: "Trayendo tus datos…", y se puede sumar', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(0)
    showConnected()
    expect(await screen.findByText('Trayendo tus datos…')).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByText(/ml hoy/)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Poner un objetivo' })).not.toBeInTheDocument()
    fireEvent.click(glass())
    await waitFor(async () => expect(await card()).toHaveTextContent('250 ml hoy'))
    expect(screen.queryByText('Trayendo tus datos…')).not.toBeInTheDocument()
  })

  test('si falló se muestra lo que hay acá', async () => {
    await db.meta.put({ key: 'syncProblem', value: 'offline' })
    showConnected()
    await waitFor(async () => expect(await card()).toHaveTextContent(NOTHING))
  })
})

test('el lugar de "Deshacer" está reservado aunque no haya nada: un segundo toque no cae en lo de abajo', async () => {
  show()
  const slot = (await card()).querySelector('[data-undo]')
  expect(slot).toHaveClass('min-h-11')
  fireEvent.click(glass())
  const undo = await screen.findByRole('button', { name: /Deshacer/ })
  expect(slot).toContainElement(undo)
})

test('sin saber todavía cómo va la primera sincronización, no muestra nada', async () => {
  const status = vi.spyOn(db.meta, 'bulkGet').mockReturnValue(new Promise(() => {}) as never)
  const goals = vi.spyOn(repos.water, 'goals')
  show()
  await waitFor(() => expect(goals).toHaveBeenCalled())
  await new Promise((done) => setTimeout(done, 100))
  expect(status).toHaveBeenCalled()
  expect(screen.queryByRole('region', { name: 'Agua' })).not.toBeInTheDocument()
})
