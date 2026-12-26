import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import { CloudPanel } from './CloudPanel'
import { CloudProvider } from '../data/CloudProvider'
import { db } from '../data/db'
import { ApiError, type SyncApi } from '../data/sync/client'
import { createFakeServer, FAKE_CODE, type FakeApi } from '../data/sync/fakeServer'
import { sampleDraft } from '../data/testFixtures'
import { shareOrDownload } from '../lib/share'
import { renderScreen, repos, resetDb } from '../test/renderScreen'

vi.mock('../lib/share', () => ({ shareOrDownload: vi.fn(async () => 'shared') }))

let api: FakeApi

beforeEach(async () => {
  await resetDb()
  api = createFakeServer().api()
})
afterEach(() => vi.restoreAllMocks())

const renderPanel = (using: SyncApi = api) =>
  renderScreen('/rutinas', { '/rutinas': <CloudProvider api={using}><CloudPanel /></CloudProvider> })

/** Un dispositivo conectado y al día hace `minutes` minutos, sin pedidos de por medio. */
async function connected(minutes = 0, problem?: string) {
  await repos.meta.set('cloudConnectedAt', new Date().toISOString())
  await repos.meta.set('lastSyncAt', new Date(Date.now() - minutes * 60_000).toISOString())
  await repos.meta.set('syncProblem', problem)
  await db.outbox.clear()
}

const addPending = async (count: number, blocked?: string) => {
  const now = new Date().toISOString()
  for (let i = 0; i < count; i++) {
    const id = `x${i}-${blocked ?? ''}`
    await db.outbox.put({ key: `sessions:${id}`, table: 'sessions', id, op: 'delete', updatedAt: now, queuedAt: now, token: id, ...(blocked ? { blocked } : {}) })
  }
}

describe('cada estado de la tabla muestra su texto y su acción', () => {
  test('sin conectar: invita, pide el código y conecta', async () => {
    const { user } = renderPanel()
    expect(await screen.findByText('Guardá tus datos en la nube y usalos en todos tus dispositivos.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sincronizar ahora' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Conectar' })).toBeDisabled()
    await user.type(screen.getByLabelText('Tu código'), FAKE_CODE)
    await user.click(screen.getByRole('button', { name: 'Conectar' }))
    expect(await screen.findByText('Todo guardado hace un momento')).toBeInTheDocument()
    expect(screen.queryByLabelText('Tu código')).not.toBeInTheDocument()
  })

  test('código incorrecto', async () => {
    const { user } = renderPanel()
    await user.type(await screen.findByLabelText('Tu código'), 'mal')
    await user.click(screen.getByRole('button', { name: 'Conectar' }))
    expect(await screen.findByText('Ese código no es correcto.')).toBeInTheDocument()
    expect(screen.getByLabelText('Tu código')).toHaveValue('mal')
  })

  test('conectar sin señal o con el servidor caído avisa sin conectar', async () => {
    api.login = async () => { throw new ApiError('offline') }
    const { user } = renderPanel()
    await user.type(await screen.findByLabelText('Tu código'), FAKE_CODE)
    await user.click(screen.getByRole('button', { name: 'Conectar' }))
    expect(await screen.findByText('Sin conexión. Conectá cuando tengas señal.')).toBeInTheDocument()
    api.login = async () => { throw new ApiError('server_error') }
    await user.click(screen.getByRole('button', { name: 'Conectar' }))
    expect(await screen.findByText('No se pudo conectar. Probá de nuevo.')).toBeInTheDocument()
  })

  test('al día: hace cuánto, sincronizar ahora y desconectar con confirmación', async () => {
    await repos.routines.importDraft(sampleDraft(), 'R')
    await connected(5)
    const { user } = renderPanel()
    expect(await screen.findByText('Todo guardado hace 5 minutos')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Sincronizar ahora' }))
    expect(await screen.findByText('Todo guardado hace un momento')).toBeInTheDocument()
    expect(api.requests).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: 'Desconectar' }))
    expect(screen.getByText('Tus datos quedan en este dispositivo')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(await repos.meta.get('cloudConnectedAt')).toBeDefined()
    await user.click(screen.getByRole('button', { name: 'Desconectar' }))
    await user.click(screen.getByRole('button', { name: 'Sí, desconectar' }))
    expect(await screen.findByLabelText('Tu código')).toBeInTheDocument()
    expect(await repos.routines.list()).toHaveLength(1)
  })

  test('con pendientes', async () => {
    await connected()
    await addPending(3)
    renderPanel()
    expect(await screen.findByText('3 cambios sin subir')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sincronizar ahora' })).toBeEnabled()
  })

  test('sin señal', async () => {
    await connected(0, 'offline')
    await addPending(1)
    renderPanel()
    expect(await screen.findByText('Sin conexión. Se sube solo cuando vuelva.')).toBeInTheDocument()
    expect(screen.getByText('1 cambio sin subir')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sincronizar ahora' })).toBeEnabled()
  })

  test('el servidor no responde', async () => {
    await connected(0, 'server_error')
    renderPanel()
    expect(await screen.findByText('El servidor no respondió. Se reintenta solo.')).toBeInTheDocument()
  })

  test('sin acceso: pide el código de nuevo', async () => {
    await connected(0, 'no_access')
    const { user } = renderPanel()
    expect(await screen.findByText('Este dispositivo se desconectó. Poné tu código de nuevo.')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Tu código'), FAKE_CODE)
    await user.click(screen.getByRole('button', { name: 'Conectar' }))
    expect(await screen.findByText('Todo guardado hace un momento')).toBeInTheDocument()
    expect(screen.queryByLabelText('Tu código')).not.toBeInTheDocument()
  })

  test('hay una versión nueva', async () => {
    await connected(0, 'update_required')
    renderPanel()
    expect(await screen.findByText('Hay una versión nueva de la app. Cerrala y volvé a abrirla para sincronizar.')).toBeInTheDocument()
  })

  test('cambios que no se pudieron subir', async () => {
    await connected()
    await addPending(2, 'campo inválido')
    renderPanel()
    expect(await screen.findByText('2 cambios no se pudieron subir. Hacé un respaldo y avisá.')).toBeInTheDocument()
    expect(screen.queryByText(/Todo guardado/)).not.toBeInTheDocument()
  })

  test('"Sincronizar ahora" vuelve a intentar lo que no se había podido subir', async () => {
    await connected()
    await addPending(1, 'campo inválido')
    const { user } = renderPanel()
    await user.click(await screen.findByRole('button', { name: 'Sincronizar ahora' }))
    await waitFor(async () => expect(await db.outbox.count()).toBe(0))
  })

  test('mientras sincroniza lo dice y no deja pedir otra', async () => {
    await connected()
    let release!: () => void
    api.beforeServer = () => new Promise<void>(resolve => { release = resolve })
    const { user } = renderPanel()
    await user.click(await screen.findByRole('button', { name: 'Sincronizar ahora' }))
    expect(await screen.findByRole('button', { name: 'Sincronizando…' })).toBeDisabled()
    await waitFor(() => expect(release).toBeDefined()) // el pedido ya salió
    release()
    expect(await screen.findByRole('button', { name: 'Sincronizar ahora' })).toBeEnabled()
  })

  test('la copia de antes de conectar se puede bajar si existe', async () => {
    const view = renderPanel()
    await screen.findByLabelText('Tu código')
    expect(screen.queryByRole('button', { name: 'Bajar la copia de antes de conectar' })).not.toBeInTheDocument()
    await db.snapshots.put({ id: 'antes-de-la-nube', createdAt: '2026-12-26T12:00:00.000Z', json: '{"a":1}' })
    await view.user.click(await screen.findByRole('button', { name: 'Bajar la copia de antes de conectar' }))
    await waitFor(() => expect(shareOrDownload).toHaveBeenCalled())
    const file = vi.mocked(shareOrDownload).mock.calls[0][0]
    expect(file.name).toBe('respaldo-antes-de-la-nube-2026-12-26.json')
    expect(await file.text()).toBe('{"a":1}')
  })
})
