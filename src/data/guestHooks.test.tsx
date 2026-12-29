import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import Dexie from 'dexie'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { CloudProvider } from './CloudProvider'
import { createRepos } from './createRepos'
import { db, GymDb } from './db'
import { useDayCounts, useFirstSync, useGuestSpace } from './hooks'
import { ReposProvider } from './ReposProvider'
import { ApiError, type SyncApi } from './sync/client'
import { syncNow } from './sync/engine'
import { markConnected } from './sync/cloud'
import { sampleDraft } from './testFixtures'

const repos = createRepos()
const account = { id: 'a1', username: 'ana', isOwner: false }

beforeEach(async () => {
  await db.delete()
  await db.open()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const wait = (ms = 50) => act(() => new Promise<void>(resolve => setTimeout(resolve, ms)))

describe('useDayCounts', () => {
  test('da los días de cada rutina', async () => {
    const routine = await repos.routines.importDraft(sampleDraft(), 'A')
    const { result } = renderHook(() => useDayCounts(), {
      wrapper: ({ children }) => <ReposProvider repos={repos}>{children}</ReposProvider>,
    })
    expect(result.current).toBeUndefined()
    await waitFor(() => expect(result.current).toEqual({ [routine.id]: 2 }))
  })
})

describe('useGuestSpace', () => {
  const render = (base: GymDb = db) =>
    renderHook(() => useGuestSpace(), { wrapper: ({ children }: { children: ReactNode }) => <CloudProvider db={base}>{children}</CloudProvider> })

  async function start() {
    const routine = await repos.routines.importDraft(sampleDraft(), 'A')
    const tree = (await repos.routines.getTree(routine.id))!
    return { session: await repos.sessions.start(routine.id, tree.days[0].id), tree }
  }

  test('sin nada cargado no tiene datos ni entrenamiento', async () => {
    const { result } = render()
    expect(result.current).toBeUndefined()
    await waitFor(() => expect(result.current).toEqual({ hasData: false }))
  })

  test('con una rutina tiene datos', async () => {
    await repos.routines.importDraft(sampleDraft(), 'A')
    const { result } = render()
    await waitFor(() => expect(result.current).toEqual({ hasData: true }))
  })

  test('con un entrenamiento abierto da su día y sus series', async () => {
    const { session } = await start()
    await repos.sessions.logSet({ sessionId: session.id, exerciseName: 'Back Squat', setNumber: 1, reps: 5, doneAt: new Date().toISOString() })
    const { result } = render()
    await waitFor(() => expect(result.current).toEqual({ hasData: true, open: { id: session.id, dayName: 'Lunes', sets: 1 } }))
  })

  test('si el día ya no existe no lo nombra, y sigue contando como datos', async () => {
    const { session } = await start()
    await Promise.all([db.routines.clear(), db.routineDays.clear(), db.routineItems.clear()])
    const { result } = render()
    await waitFor(() => expect(result.current).toEqual({ hasData: true, open: { id: session.id, sets: 0 } }))
    expect(result.current!.open).not.toHaveProperty('dayName')
  })

  test('si la base no se puede leer, da undefined y la pantalla sigue en pie', async () => {
    const broken = new GymDb('rota')
    broken.close({ disableAutoOpen: true })
    const { result } = render(broken)
    await wait()
    expect(result.current).toBeUndefined()
    await Dexie.delete('rota')
  })
})

describe('useFirstSync', () => {
  test('con un problema viejo, mientras baja lo que falta todavía espera', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(60_000)
    await markConnected(db)
    await db.meta.put({ key: 'lastSyncAt', value: '2026-12-01T00:00:00.000Z' })
    await db.meta.put({ key: 'syncProblem', value: 'offline' })
    let fail!: () => void
    const api: SyncApi = { sync: () => new Promise((_, reject) => { fail = () => reject(new ApiError('offline')) }) }
    const { result } = renderHook(() => useFirstSync(false), {
      wrapper: ({ children }: { children: ReactNode }) => <CloudProvider db={db} account={account}>{children}</CloudProvider>,
    })
    await waitFor(() => expect(result.current).toBe('failed'))

    let run!: Promise<unknown>
    act(() => void (run = syncNow(db, api)))
    await waitFor(() => expect(result.current).toBe('waiting'))
    await wait()
    fail()
    await act(async () => void (await run))
    await waitFor(() => expect(result.current).toBe('failed'))
  })

  const render = (connected = true) =>
    renderHook(() => useFirstSync(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <CloudProvider db={db} account={connected ? account : undefined}>{children}</CloudProvider>
      ),
    })
  const meta = (key: string, value: string) => db.meta.put({ key, value })
  /** Lo que lleva cargada la página. */
  const pageAge = (ms: number) => vi.spyOn(performance, 'now').mockReturnValue(ms)

  test('mientras lee no sabe', async () => {
    const { result } = render()
    expect(result.current).toBeUndefined()
    await wait()
  })

  test('sin cuenta, o ya sincronizada alguna vez, está hecho', async () => {
    pageAge(60_000)
    const guest = render(false)
    await waitFor(() => expect(guest.result.current).toBe('done'))
    guest.unmount()

    await meta('lastSyncAt', '2026-12-01T00:00:00.000Z')
    await meta('syncProblem', 'offline')
    const { result } = render()
    await waitFor(() => expect(result.current).toBe('done'))
  })

  test('recién cargada espera, y pasados los 10 segundos sin nada corriendo falló', async () => {
    pageAge(9_800)
    const { result } = render()
    await waitFor(() => expect(result.current).toBe('waiting'))
    await waitFor(() => expect(result.current).toBe('failed'), { timeout: 2000 })
  })

  test('pasados los 10 segundos sigue esperando mientras sincroniza, y un reintento después de un fallo no vuelve a esperar', async () => {
    pageAge(60_000)
    await markConnected(db)
    let fail!: () => void
    const api: SyncApi = { sync: () => new Promise((_, reject) => { fail = () => reject(new ApiError('offline')) }) }
    const { result } = render()
    await waitFor(() => expect(result.current).toBe('failed'))

    let run!: Promise<unknown>
    act(() => void (run = syncNow(db, api)))
    await waitFor(() => expect(result.current).toBe('waiting'))
    await wait()
    fail()
    await act(async () => void (await run))
    await waitFor(() => expect(result.current).toBe('failed'))

    // el reintento
    act(() => void (run = syncNow(db, api)))
    await wait()
    expect(result.current).toBe('failed')
    fail()
    await act(async () => void (await run))
  })
})
