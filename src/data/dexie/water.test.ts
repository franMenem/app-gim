import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { db } from '../db'
import { createWaterRepo } from './water'
import { SIZES_ID } from '../../domain/water'

const water = createWaterRepo(db)
const notes = async () => (await db.outbox.toArray()).map(o => [o.key, o.op]).sort()

beforeEach(async () => {
  await db.delete()
  await db.open()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-28T16:00:00.000Z'))
})
afterEach(() => vi.useRealTimers())

describe('glasses', () => {
  test('each tap is a row and is recorded for upload', async () => {
    const one = await water.add('2026-12-28', 250)
    const two = await water.add('2026-12-28', 250)
    expect(one.id).not.toBe(two.id)
    expect(await water.logsForDay('2026-12-28')).toHaveLength(2)
    expect(await notes()).toEqual([[`waterLogs:${one.id}`, 'put'], [`waterLogs:${two.id}`, 'put']].sort())
  })

  test('deleting records the deletion; deleting again does nothing', async () => {
    const one = await water.add('2026-12-28', 250)
    await water.remove(one.id)
    await db.outbox.clear()
    await water.remove(one.id)
    expect(await water.logsForDay('2026-12-28')).toEqual([])
    expect(await notes()).toEqual([])
  })

  test('between two days, both included', async () => {
    for (const day of ['2026-12-25', '2026-12-26', '2026-12-28']) await water.add(day, 250)
    expect((await water.logsBetween('2026-12-26', '2026-12-28')).map(l => l.day)).toEqual(['2026-12-26', '2026-12-28'])
  })
})

describe('settings', () => {
  const rows = async () => (await water.goals()).map(({ createdAt: _c, updatedAt: _u, ...row }) => row).sort((a, b) => a.id.localeCompare(b.id))

  test("the goal goes in the day's row, without sizes", async () => {
    await water.saveSettings('2026-12-28', { goal: 2000 })
    expect(await rows()).toEqual([{ id: '2026-12-28', day: '2026-12-28', ml: 2000 }])
  })

  test('the sizes go in their own row and write no goal', async () => {
    await water.saveSettings('2026-12-28', { sizes: { glassMl: 300, bottleMl: 750 } })
    expect(await rows()).toEqual([{ id: SIZES_ID, day: SIZES_ID, glassMl: 300, bottleMl: 750 }])
    expect(await notes()).toEqual([[`waterGoals:${SIZES_ID}`, 'put']])
  })

  test("without a goal it saves the day's row without `ml` and keeps the sizes", async () => {
    await water.saveSettings('2026-12-27', { goal: 2000, sizes: { glassMl: 300, bottleMl: 750 } })
    await water.saveSettings('2026-12-28', { goal: null })
    expect(await rows()).toEqual([
      { id: SIZES_ID, day: SIZES_ID, glassMl: 300, bottleMl: 750 },
      { id: '2026-12-27', day: '2026-12-27', ml: 2000 },
      { id: '2026-12-28', day: '2026-12-28' },
    ])
  })

  test('saving again keeps when the row was created', async () => {
    await water.saveSettings('2026-12-28', { goal: 2000 })
    vi.setSystemTime(new Date('2026-12-28T17:00:00.000Z'))
    await water.saveSettings('2026-12-28', { goal: 2500 })
    const [row] = await water.goals()
    expect(row).toMatchObject({ ml: 2500, createdAt: '2026-12-28T16:00:00.000Z', updatedAt: '2026-12-28T17:00:00.000Z' })
  })

  test('with nothing to change it does not write', async () => {
    await water.saveSettings('2026-12-28', {})
    expect(await water.goals()).toEqual([])
    expect(await notes()).toEqual([])
  })
})
