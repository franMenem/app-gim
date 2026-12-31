import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { db } from '../db'
import { createRepos } from '../createRepos'

const { maxes } = createRepos()
const at = (iso: string) => vi.setSystemTime(new Date(iso))

beforeEach(async () => {
  await db.delete()
  await db.open()
  vi.useFakeTimers({ toFake: ['Date'] })
  at('2026-12-28T10:00:00.000Z')
})
afterEach(() => vi.useRealTimers())

const add = (exerciseName: string, weightKg: number) => maxes.add({ exerciseName, weightKg, source: 'manual' })

describe('MaxRepo', () => {
  test('add saves the 1RM with the key derived from the name and the current time', async () => {
    const saved = await maxes.add({ exerciseName: 'Sentadílla  Búlgara', weightKg: 61, source: 'estimated' })
    expect(saved).toMatchObject({
      exerciseName: 'Sentadílla  Búlgara', exerciseKey: 'sentadilla bulgara', weightKg: 61, source: 'estimated',
      setAt: '2026-12-28T10:00:00.000Z', createdAt: '2026-12-28T10:00:00.000Z',
    })
    expect(await maxes.list()).toEqual([saved])
  })

  test("forExercise returns only that key's, from the current one to the oldest", async () => {
    const first = await add('Sentadilla', 60)
    at('2026-12-28T11:00:00.000Z')
    const second = await add('sentadilla', 64)
    await add('Remo', 40)
    expect(await maxes.forExercise('sentadilla')).toEqual([second, first])
    expect(await maxes.forExercise('press')).toEqual([])
  })

  test("correcting a 1RM counts even if the other device's one has its time ahead", async () => {
    at('2027-01-01T00:00:00.000Z')
    const ahead = await add('Sentadilla', 90)
    at('2026-12-28T10:00:00.000Z')
    const fixed = await add('Sentadilla', 60)
    expect(fixed.setAt).toBe('2027-01-01T00:00:00.001Z')
    expect(await maxes.forExercise('sentadilla')).toEqual([fixed, ahead])
  })

  test('remove deletes that row and the previous one counts again', async () => {
    const first = await add('Sentadilla', 60)
    at('2026-12-28T11:00:00.000Z')
    const second = await add('Sentadilla', 64)
    await maxes.remove(second.id)
    expect(await maxes.forExercise('sentadilla')).toEqual([first])
  })
})
