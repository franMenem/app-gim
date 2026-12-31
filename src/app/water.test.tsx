import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { CloudProvider } from '../data/CloudProvider'
import { db } from '../data/db'
import { SIZES_ID } from '../domain/water'
import { DOUBLE_TAP_MS } from '../lib/touch'
import { renderScreen, repos, resetDb, seedRoutine } from '../test/renderScreen'
import { BottomNav } from '../components/BottomNav'
import { Home } from './routes/Home'
import { Water } from './routes/Water'
import { WaterSettings } from './routes/WaterSettings'

const TODAY = '2026-03-10' // Tuesday
const account = { id: 'a1', username: 'ana', isOwner: false }
const routes = { '/': <Home />, '/agua': <Water />, '/agua/ajustes': <WaterSettings /> }
const show = (path = '/agua') => renderScreen(path, routes)
const showConnected = (path: string) =>
  renderScreen(path, { '/agua/ajustes': <CloudProvider db={db} account={account}><WaterSettings /></CloudProvider> })
const goals = async () => (await db.waterGoals.toArray()).map(({ createdAt: _c, updatedAt: _u, ...row }) => row)
const field = (name: string) => screen.getByRole('textbox', { name })

beforeEach(async () => {
  await resetDb()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 2, 10, 9, 12))
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('la tarjeta en Hoy', () => {
  const water = () => screen.findByRole('region', { name: 'Agua' })

  test('sin rutina', async () => {
    show('/')
    await screen.findByRole('heading', { name: 'Todavía no tenés una rutina' })
    expect(await water()).toHaveTextContent(/(?<![\d.])0 ml hoy/)
  })

  test('con rutina activa, debajo del día que toca', async () => {
    const { routine } = await seedRoutine()
    show('/')
    await screen.findByRole('heading', { name: routine.name })
    const card = await water()
    expect(screen.getByRole('button', { name: /^Empezar/ }).compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test('con una sesión en curso y sin rutina activa', async () => {
    const { routine, tree } = await seedRoutine()
    await repos.sessions.start(routine.id, tree.days[0].id)
    await db.routines.update(routine.id, { isActive: false })
    show('/')
    await screen.findByRole('button', { name: /^Seguir/ })
    expect(screen.queryByRole('heading', { name: routine.name })).not.toBeInTheDocument()
    expect(await water()).toBeInTheDocument()
  })

  test('sin rutina y trayendo la cuenta: se avisa una sola vez y la tarjeta no se vuelve a armar al terminar', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(0)
    renderScreen('/', { '/': <CloudProvider db={db} account={account}><Home /></CloudProvider> })
    const before = await water()
    expect(screen.getAllByText('Trayendo tus datos…')).toHaveLength(1)
    await db.meta.put({ key: 'lastSyncAt', value: new Date().toISOString() })
    await screen.findByRole('heading', { name: 'Todavía no tenés una rutina' })
    expect(await water()).toBe(before)
  })
})

test.each(['/agua', '/agua/ajustes'])('en %s no va la barra de secciones', async (path) => {
  renderScreen(path, { [path]: <><BottomNav /><p>pantalla</p></> })
  await screen.findByText('pantalla')
  expect(screen.queryByRole('navigation', { name: 'Secciones' })).not.toBeInTheDocument()
})

describe('/agua', () => {
  test('lo de hoy con su hora; borrar pide dos toques', async () => {
    await repos.water.add(TODAY, 250)
    show()
    const today = await screen.findByRole('region', { name: 'Hoy' })
    expect(today).toHaveTextContent('9:12')
    expect(today).toHaveTextContent('250 ml')
    const remove = within(today).getByRole('button', { name: /Borrar/ })
    const removed = vi.spyOn(repos.water, 'remove')
    fireEvent.click(remove)
    expect(remove).toHaveTextContent('Tocá otra vez para borrar')
    fireEvent.click(remove) // the same gesture
    expect(removed).not.toHaveBeenCalled()
    expect(await db.waterLogs.count()).toBe(1)
    vi.setSystemTime(Date.now() + DOUBLE_TAP_MS)
    fireEvent.click(remove)
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Hoy' })).not.toBeInTheDocument())
    expect(await db.waterLogs.count()).toBe(0)
    expect(screen.queryByRole('link', { name: 'Ver más' })).not.toBeInTheDocument()
  })

  test('sin nada en 14 días dice para qué es', async () => {
    show()
    expect(await screen.findByText('Cuando anotes agua, acá vas a ver cómo viene.')).toBeInTheDocument()
  })

  test('con solo lo de hoy', async () => {
    await repos.water.add(TODAY, 250)
    show()
    expect(await screen.findByText('Todavía no hay días anteriores.')).toBeInTheDocument()
  })

  test('los 14 días, con huecos, el objetivo de cada día y el promedio', async () => {
    await repos.water.saveSettings('2026-03-08', { goal: 2000 })
    await repos.water.add('2026-03-09', 1000)
    await repos.water.add('2026-03-07', 2600)
    show()
    const list = await screen.findByRole('region', { name: 'Últimos 14 días' })
    const rows = within(list).getAllByRole('listitem')
    expect(rows).toHaveLength(14)
    expect(rows[0]).toHaveTextContent('Ayer1.000 ml')
    expect(within(rows[0]).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50')
    expect(rows[1]).toHaveTextContent('dom 8 marSin anotar')
    expect(rows[2]).toHaveTextContent('sáb 7 mar2.600 ml')
    expect(within(rows[2]).queryByRole('progressbar')).not.toBeInTheDocument()
    expect(screen.getByText('Promedio de los 7 días anteriores: 1.800 ml · 2 de 7 días anotados')).toBeInTheDocument()
  })

  test('sin anotar la última semana no hay promedio', async () => {
    await repos.water.add('2026-03-01', 1000)
    show()
    expect(await screen.findByText('Todavía no hay días para promediar.')).toBeInTheDocument()
  })

  test('va a los ajustes y la flecha vuelve a Hoy', async () => {
    const { user, currentPath } = show('/')
    // without a routine, the screen is built again on learning that there is nothing to fetch
    await screen.findByRole('heading', { name: 'Todavía no tenés una rutina' })
    await user.click(await screen.findByRole('link', { name: 'Ver más' }))
    expect(currentPath()).toBe('/agua')
    await user.click(await screen.findByRole('link', { name: 'Ajustes de agua' }))
    expect(currentPath()).toBe('/agua/ajustes')
    await user.click(screen.getByRole('link', { name: 'Volver' }))
    expect(currentPath()).toBe('/agua')
    await user.click(screen.getByRole('link', { name: 'Volver a Hoy' }))
    expect(currentPath()).toBe('/')
  })
})

describe('/agua/ajustes', () => {
  const save = () => screen.getByRole('button', { name: 'Guardar' })
  const open = async (path = '/agua/ajustes') => {
    const view = show(path)
    await screen.findByRole('textbox', { name: 'Objetivo por día (ml)' })
    return view
  }

  test('la primera vez el objetivo está vacío, con − y + apagados, y los tamaños de arranque', async () => {
    await open()
    expect(field('Objetivo por día (ml)')).toHaveValue('')
    expect(screen.getByRole('button', { name: '250 menos' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '250 más' })).toBeDisabled()
    expect(field('Vaso (ml)')).toHaveValue('250')
    expect(field('Botella (ml)')).toHaveValue('500')
    expect(screen.queryByRole('button', { name: 'Usar sin objetivo' })).not.toBeInTheDocument()
  })

  test('guarda el objetivo desde hoy y vuelve', async () => {
    const { user, currentPath } = await open()
    await user.type(field('Objetivo por día (ml)'), '2000')
    await user.click(screen.getByRole('button', { name: '250 más' }))
    await user.click(save())
    await waitFor(() => expect(currentPath()).toBe('/agua'))
    expect(await goals()).toEqual([{ id: TODAY, day: TODAY, ml: 2250 }])
  })

  test('cambiar solo un tamaño no escribe ningún objetivo ni toca lo anotado', async () => {
    await repos.water.saveSettings('2026-03-01', { goal: 2000 })
    await repos.water.add(TODAY, 250)
    const { user } = await open()
    await user.clear(field('Vaso (ml)'))
    await user.type(field('Vaso (ml)'), '300')
    await user.click(save())
    await waitFor(async () => expect(await db.waterGoals.count()).toBe(2))
    expect(await db.waterGoals.get(SIZES_ID)).toMatchObject({ glassMl: 300, bottleMl: 500 })
    expect((await db.waterLogs.toArray()).map((l) => l.ml)).toEqual([250])
  })

  test('sin objetivo se puede guardar solo el tamaño', async () => {
    const { user, currentPath } = await open()
    await user.clear(field('Botella (ml)'))
    await user.type(field('Botella (ml)'), '750')
    await user.click(save())
    await waitFor(() => expect(currentPath()).toBe('/agua'))
    expect(await goals()).toEqual([{ id: SIZES_ID, day: SIZES_ID, glassMl: 250, bottleMl: 750 }])
  })

  test('con objetivo, dejarlo vacío no guarda nada', async () => {
    await repos.water.saveSettings('2026-03-01', { goal: 2000 })
    const { user } = await open()
    await user.clear(field('Objetivo por día (ml)'))
    await user.click(save())
    expect(screen.getByRole('alert')).toHaveTextContent('Escribí un número entre 250 y 6.000.')
    expect(await db.waterGoals.count()).toBe(1)
  })

  test.each([
    ['Objetivo por día (ml)', '100', 'Escribí un número entre 250 y 6.000.'],
    ['Vaso (ml)', '10', 'Escribí un número entre 50 y 2.000.'],
    ['Botella (ml)', '3000', 'Escribí un número entre 50 y 2.000.'],
  ])('%s fuera de rango', async (name, value, message) => {
    const { user } = await open()
    await user.clear(field(name))
    await user.type(field(name), value)
    await user.click(save())
    expect(screen.getByRole('alert')).toHaveTextContent(message)
    expect(field(name)).toHaveFocus()
    expect(await db.waterGoals.count()).toBe(0)
  })

  test('"Usar sin objetivo" deja los tamaños como estaban', async () => {
    await repos.water.saveSettings('2026-03-01', { goal: 2000, sizes: { glassMl: 300, bottleMl: 750 } })
    const { user, currentPath } = await open()
    await user.click(screen.getByRole('button', { name: 'Usar sin objetivo' }))
    await waitFor(() => expect(currentPath()).toBe('/agua'))
    expect(await goals()).toContainEqual({ id: TODAY, day: TODAY })
    expect(await db.waterGoals.get(SIZES_ID)).toMatchObject({ glassMl: 300, bottleMl: 750 })
  })

  test('el día desde el que vale es el del toque, no el de cuando se abrió', async () => {
    vi.setSystemTime(new Date(2026, 2, 10, 23, 59))
    const { user } = await open()
    await user.type(field('Objetivo por día (ml)'), '2000')
    vi.setSystemTime(new Date(2026, 2, 11, 0, 5))
    await user.click(save())
    await waitFor(async () => expect(await goals()).toEqual([{ id: '2026-03-11', day: '2026-03-11', ml: 2000 }]))
  })

  test('"Usar sin objetivo" guarda también los tamaños cambiados', async () => {
    await repos.water.saveSettings('2026-03-01', { goal: 2000 })
    const { user, currentPath } = await open()
    await user.clear(field('Vaso (ml)'))
    await user.type(field('Vaso (ml)'), '300')
    await user.click(screen.getByRole('button', { name: 'Usar sin objetivo' }))
    await waitFor(() => expect(currentPath()).toBe('/agua'))
    expect(await goals()).toContainEqual({ id: TODAY, day: TODAY })
    expect(await db.waterGoals.get(SIZES_ID)).toMatchObject({ glassMl: 300, bottleMl: 500 })
  })

  test.each(['Vaso (ml)', 'Botella (ml)'])('"Usar sin objetivo" con %s inválido lo dice y no sale', async (name) => {
    await repos.water.saveSettings('2026-03-01', { goal: 2000 })
    const { user, currentPath } = await open()
    await user.clear(field(name))
    await user.type(field(name), '10')
    await user.click(screen.getByRole('button', { name: 'Usar sin objetivo' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Escribí un número entre 50 y 2.000.')
    expect(field(name)).toHaveFocus()
    expect(currentPath()).toBe('/agua/ajustes')
    expect(await db.waterGoals.count()).toBe(1)
  })

  test('esperando la primera sincronización no se guarda', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(0)
    showConnected('/agua/ajustes')
    expect(await screen.findByText('Trayendo tus datos…')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled()
  })

  test('si falló, va el aviso y no se guarda', async () => {
    await db.meta.put({ key: 'syncProblem', value: 'offline' })
    await repos.water.saveSettings('2026-03-01', { goal: 2000 })
    showConnected('/agua/ajustes')
    expect(await screen.findByRole('link', { name: 'Ver Cuenta' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Usar sin objetivo' })).toBeDisabled()
  })
})
