import type { ReactNode } from 'react'
import { beforeEach, describe, expect, test } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { createRepos } from './createRepos'
import { db } from './db'
import { useCustomFoods, useDayEntries, useEntriesBetween, useFoodEntry, useGoals, useRecentEntries } from './foodHooks'
import { ReposProvider } from './ReposProvider'

const repos = createRepos()
const wrapper = ({ children }: { children: ReactNode }) => <ReposProvider repos={repos}>{children}</ReposProvider>
const eat = (day: string) =>
  repos.food.addEntry({ foodId: 'arroz', name: 'Arroz', grams: 100, kcalPer100: 130, measure: 'g', day, meal: 'lunch' })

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

describe('food hooks', () => {
  test("useDayEntries: undefined while reading, updates on its own and never shows another day's", async () => {
    await eat('2026-12-27')
    const { result, rerender, seen } = watch(useDayEntries, '2026-12-28')
    expect(result.current).toBeUndefined()
    await waitFor(() => expect(result.current).toEqual([]))
    await act(async () => { await eat('2026-12-28') })
    await waitFor(() => expect(result.current).toHaveLength(1))
    rerender({ key: '2026-12-27' })
    await waitFor(() => expect(result.current?.map(e => e.day)).toEqual(['2026-12-27']))
    for (const { asked, got } of seen) for (const entry of got ?? []) expect(entry.day).toBe(asked)
  })

  test('useEntriesBetween: never returns those of another range', async () => {
    await eat('2026-12-20')
    await eat('2026-12-28')
    const { result, rerender, seen } = watch((from: string) => useEntriesBetween(from, '2026-12-28'), '2026-12-22')
    expect(result.current).toBeUndefined()
    await waitFor(() => expect(result.current).toHaveLength(1))
    rerender({ key: '2026-12-01' })
    await waitFor(() => expect(result.current).toHaveLength(2))
    for (const { asked, got } of seen) if (got) expect(got).toHaveLength(asked === '2026-12-22' ? 1 : 2)
  })

  test('useRecentEntries: the last 90 days according to the day passed in', async () => {
    await eat('2026-12-28')
    const { result, rerender } = watch(useRecentEntries, '2026-12-28')
    expect(result.current).toBeUndefined()
    await waitFor(() => expect(result.current).toHaveLength(1))
    rerender({ key: '2027-06-01' })
    await waitFor(() => expect(result.current).toEqual([]))
  })

  test('useFoodEntry: undefined while reading, null if it is not there, and never that of another id', async () => {
    const entry = await eat('2026-12-28')
    const { result, rerender, seen } = watch(useFoodEntry, entry.id)
    expect(result.current).toBeUndefined()
    await waitFor(() => expect(result.current).toEqual(entry))
    rerender({ key: 'no-existe' })
    await waitFor(() => expect(result.current).toBeNull())
    for (const { asked, got } of seen) if (got) expect(got.id).toBe(asked)
    rerender({ key: entry.id })
    await waitFor(() => expect(result.current).toEqual(entry))
    await act(() => repos.food.removeEntry(entry.id))
    await waitFor(() => expect(result.current).toBeNull())
  })

  test('useCustomFoods and useGoals: undefined while reading, empty with nothing, and up to date', async () => {
    const foods = renderHook(() => useCustomFoods(), { wrapper })
    const goals = renderHook(() => useGoals(), { wrapper })
    expect(foods.result.current).toBeUndefined()
    expect(goals.result.current).toBeUndefined()
    await waitFor(() => expect(foods.result.current).toEqual([]))
    await waitFor(() => expect(goals.result.current).toEqual([]))
    await act(async () => {
      await repos.food.saveCustomFood({ name: 'Barrita', basis: 'hundred', kcal: 400, measure: 'g' })
      await repos.food.setGoal('2026-12-28', 2200)
    })
    await waitFor(() => expect(foods.result.current).toHaveLength(1))
    await waitFor(() => expect(goals.result.current?.[0].kcal).toBe(2200))
  })
})
