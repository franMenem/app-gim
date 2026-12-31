import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SIZES, GOAL_ERROR, lastLog, parseWaterGoal, parseSize, SIZE_ERROR, SIZES_ID, sizesOf, stepWaterGoal, totalMl,
  waterGoalFor, waterHistory,
} from './water'
import type { WaterGoal, WaterLog } from './types'

const TODAY = '2026-03-10'
const stamp = (at: string) => ({ createdAt: at, updatedAt: at })
const log = (id: string, day: string, ml: number, at = `${day}T12:00:00.000Z`): WaterLog => ({ id, day, ml, ...stamp(at) })
const goal = (day: string, ml?: number): WaterGoal => ({ id: day, day, ...(ml !== undefined && { ml }), ...stamp(`${TODAY}T00:00:00.000Z`) })
const sizes = (glassMl?: number, bottleMl?: number): WaterGoal => ({ ...goal(SIZES_ID), glassMl, bottleMl })

describe('total and latest one', () => {
  it('adds up the ml', () => {
    expect(totalMl([])).toBe(0)
    expect(totalMl([log('a', TODAY, 250), log('b', TODAY, 500)])).toBe(750)
  })

  it('the latest is the newest one and, at the same time of day, the highest id', () => {
    expect(lastLog([])).toBeUndefined()
    const at = `${TODAY}T10:00:00.000Z`
    const rows = [log('b', TODAY, 500, at), log('z', TODAY, 250, `${TODAY}T09:00:00.000Z`), log('a', TODAY, 250, at)]
    expect(lastLog(rows)?.id).toBe('b')
    expect(lastLog([...rows].reverse())?.id).toBe('b')
  })
})

describe('goal and sizes', () => {
  const goals = [sizes(300, 750), goal('2026-03-01', 2000), goal('2026-03-05'), goal('2026-03-08', 2500)]

  it('each day uses the newest goal on or before it, and there may be none', () => {
    expect(waterGoalFor(goals, '2026-02-28')).toBeUndefined()
    expect(waterGoalFor(goals, '2026-03-04')).toBe(2000)
    expect(waterGoalFor(goals, '2026-03-05')).toBeUndefined()
    expect(waterGoalFor(goals, TODAY)).toBe(2500)
  })

  it('the sizes row does not count as a goal', () => {
    expect(waterGoalFor([sizes(300, 750)], TODAY)).toBeUndefined()
  })

  it('without the fixed row, or without a size in it, the default ones apply', () => {
    expect(DEFAULT_SIZES).toEqual({ glassMl: 250, bottleMl: 500 })
    expect(sizesOf([goal('2026-03-01', 2000)])).toEqual(DEFAULT_SIZES)
    expect(sizesOf(goals)).toEqual({ glassMl: 300, bottleMl: 750 })
    expect(sizesOf([sizes(300)])).toEqual({ glassMl: 300, bottleMl: 500 })
  })
})

describe('what is typed in Settings', () => {
  it('the goal goes from 250 to 6,000, in integers', () => {
    expect(parseWaterGoal('250')).toBe(250)
    expect(parseWaterGoal('2.000')).toBe(2000)
    expect(parseWaterGoal('6000')).toBe(6000)
    for (const text of ['', '249', '6001', '1500,5', 'dos litros']) expect(parseWaterGoal(text), text).toBeUndefined()
    expect(GOAL_ERROR).toBe('Escribí un número entre 250 y 6.000.')
  })

  it('the glass and the bottle go from 50 to 2,000', () => {
    expect(parseSize('50')).toBe(50)
    expect(parseSize('2.000')).toBe(2000)
    for (const text of ['', '49', '2001', '250,5']) expect(parseSize(text), text).toBeUndefined()
    expect(SIZE_ERROR).toBe('Escribí un número entre 50 y 2.000.')
  })

  it('− and + move by 250 and are disabled when empty or at the limit', () => {
    expect(stepWaterGoal('2.000', 1)).toBe('2.250')
    expect(stepWaterGoal('2000', -1)).toBe('1.750')
    expect(stepWaterGoal('300', -1)).toBe('250')
    expect(stepWaterGoal('5.900', 1)).toBe('6.000')
    expect(stepWaterGoal('', 1)).toBeUndefined()
    expect(stepWaterGoal('250', -1)).toBeUndefined()
    expect(stepWaterGoal('6000', 1)).toBeUndefined()
  })
})

describe('the last 14 days', () => {
  const goals = [goal('2026-03-08', 2000), goal(TODAY, 3000)]
  const logs = [
    log('h', TODAY, 500), log('a', '2026-03-09', 1000), log('b', '2026-03-09', 750), log('c', '2026-03-07', 1250),
    log('v', '2026-02-24', 250), log('f', '2026-02-23', 9000),
  ]

  it("go from yesterday backwards, with gaps and each day's goal; today is not included", () => {
    const { days } = waterHistory(logs, goals, TODAY)
    expect(days).toHaveLength(14)
    expect(days[0]).toEqual({ day: '2026-03-09', ml: 1750, goal: 2000 })
    expect(days[1]).toEqual({ day: '2026-03-08', ml: undefined, goal: 2000 })
    expect(days[2]).toEqual({ day: '2026-03-07', ml: 1250, goal: undefined })
    expect(days[13]).toEqual({ day: '2026-02-24', ml: 250, goal: undefined })
  })

  it('the average counts only the logged days among the previous 7', () => {
    expect(waterHistory(logs, goals, TODAY).average).toEqual({ ml: 1500, logged: 2 })
    expect(waterHistory([log('h', TODAY, 500)], goals, TODAY).average).toBeUndefined()
  })
})
