import type { ReactNode } from 'react'
import { beforeEach, describe, expect, test } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { createRepos } from './createRepos'
import { db } from './db'
import { ReposProvider } from './ReposProvider'
import { useWaterBetween, useWaterDay, useWaterGoals } from './waterHooks'

const repos = createRepos()
const wrapper = ({ children }: { children: ReactNode }) => <ReposProvider repos={repos}>{children}</ReposProvider>

beforeEach(async () => {
  await db.delete()
  await db.open()
})

/** Records on each render what was requested and what the hook returned. */
function watch<T>(useHook: (key: string) => T, initial: string) {
  const seen: Array<{ asked: string; got: T }> = []
  const view = renderHook(
    ({ key }: { key: string }) => {
      const got = useHook(key)
      seen.push({ asked: key, got })
      return got
    },
    { wrapper, initialProps: { key: initial } },
  )
  return { ...view, seen }
}

describe('water hooks', () => {
  test("useWaterDay: undefined while reading, updates on its own and never shows another day's", async () => {
    await repos.water.add('2026-12-27', 500)
    const { result, rerender, seen } = watch(useWaterDay, '2026-12-28')
    expect(result.current).toBeUndefined()
    await waitFor(() => expect(result.current).toEqual([]))
    await act(async () => { await repos.water.add('2026-12-28', 250) })
    await waitFor(() => expect(result.current).toHaveLength(1))
    rerender({ key: '2026-12-27' })
    await waitFor(() => expect(result.current?.map(l => l.day)).toEqual(['2026-12-27']))
    for (const { asked, got } of seen) for (const log of got ?? []) expect(log.day).toBe(asked)
  })

  test('useWaterBetween: never returns that of another range', async () => {
    await repos.water.add('2026-12-20', 250)
    await repos.water.add('2026-12-28', 250)
    const { result, rerender, seen } = watch((from: string) => useWaterBetween(from, '2026-12-28'), '2026-12-22')
    await waitFor(() => expect(result.current).toHaveLength(1))
    rerender({ key: '2026-12-01' })
    await waitFor(() => expect(result.current).toHaveLength(2))
    for (const { asked, got } of seen) if (got) expect(got).toHaveLength(asked === '2026-12-22' ? 1 : 2)
  })

  test('useWaterGoals: updates on its own', async () => {
    const { result } = renderHook(() => useWaterGoals(), { wrapper })
    await waitFor(() => expect(result.current).toEqual([]))
    await act(async () => { await repos.water.saveSettings('2026-12-28', { goal: 2000 }) })
    await waitFor(() => expect(result.current).toHaveLength(1))
  })
})
