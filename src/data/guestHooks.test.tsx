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
  test('gives the days of each routine', async () => {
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

  test('with nothing loaded it has no data or workout', async () => {
    const { result } = render()
    expect(result.current).toBeUndefined()
    await waitFor(() => expect(result.current).toEqual({ hasData: false }))
  })

  test('with a routine it has data', async () => {
    await repos.routines.importDraft(sampleDraft(), 'A')
    const { result } = render()
    await waitFor(() => expect(result.current).toEqual({ hasData: true }))
  })

  test('with an open workout it gives its day and its sets', async () => {
    const { session } = await start()
    await repos.sessions.logSet({ sessionId: session.id, exerciseName: 'Back Squat', setNumber: 1, reps: 5, doneAt: new Date().toISOString() })
    const { result } = render()
    await waitFor(() => expect(result.current).toEqual({ hasData: true, open: { id: session.id, dayName: 'Lunes', sets: 1 } }))
  })

  test('if the day no longer exists it does not name it, and it still counts as data', async () => {
    const { session } = await start()
    await Promise.all([db.routines.clear(), db.routineDays.clear(), db.routineItems.clear()])
    const { result } = render()
    await waitFor(() => expect(result.current).toEqual({ hasData: true, open: { id: session.id, sets: 0 } }))
    expect(result.current!.open).not.toHaveProperty('dayName')
  })

  test('if the database cannot be read, it gives undefined and the screen stays up', async () => {
    const broken = new GymDb('rota')
    broken.close({ disableAutoOpen: true })
    const { result } = render(broken)
    await wait()
    expect(result.current).toBeUndefined()
    await Dexie.delete('rota')
  })
})

describe('useFirstSync', () => {
  test('with an old problem, while the rest is downloading it still waits', async () => {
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
  /** How long the page has been loaded. */
  const pageAge = (ms: number) => vi.spyOn(performance, 'now').mockReturnValue(ms)

  test('while reading it does not know', async () => {
    const { result } = render()
    expect(result.current).toBeUndefined()
    await wait()
  })

  test('as a guest, or already synced at some point, it is done', async () => {
    pageAge(60_000)
    const guest = render(false)
    await waitFor(() => expect(guest.result.current).toBe('done'))
    guest.unmount()

    await meta('lastSyncAt', '2026-12-01T00:00:00.000Z')
    await meta('syncProblem', 'offline')
    const { result } = render()
    await waitFor(() => expect(result.current).toBe('done'))
  })

  test('freshly loaded it waits, and after 10 seconds with nothing running it has failed', async () => {
    pageAge(9_800)
    const { result } = render()
    await waitFor(() => expect(result.current).toBe('waiting'))
    await waitFor(() => expect(result.current).toBe('failed'), { timeout: 2000 })
  })

  test('after 10 seconds it keeps waiting while syncing, and a retry after a failure does not wait again', async () => {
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

    // the retry
    act(() => void (run = syncNow(db, api)))
    await wait()
    expect(result.current).toBe('failed')
    fail()
    await act(async () => void (await run))
  })
})
