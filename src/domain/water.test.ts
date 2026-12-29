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

describe('total y lo último', () => {
  it('suma los ml', () => {
    expect(totalMl([])).toBe(0)
    expect(totalMl([log('a', TODAY, 250), log('b', TODAY, 500)])).toBe(750)
  })

  it('lo último es lo más nuevo y, con la misma hora, el id mayor', () => {
    expect(lastLog([])).toBeUndefined()
    const at = `${TODAY}T10:00:00.000Z`
    const rows = [log('b', TODAY, 500, at), log('z', TODAY, 250, `${TODAY}T09:00:00.000Z`), log('a', TODAY, 250, at)]
    expect(lastLog(rows)?.id).toBe('b')
    expect(lastLog([...rows].reverse())?.id).toBe('b')
  })
})

describe('objetivo y tamaños', () => {
  const goals = [sizes(300, 750), goal('2026-03-01', 2000), goal('2026-03-05'), goal('2026-03-08', 2500)]

  it('cada día usa el objetivo más nuevo igual o anterior, y puede no haber', () => {
    expect(waterGoalFor(goals, '2026-02-28')).toBeUndefined()
    expect(waterGoalFor(goals, '2026-03-04')).toBe(2000)
    expect(waterGoalFor(goals, '2026-03-05')).toBeUndefined()
    expect(waterGoalFor(goals, TODAY)).toBe(2500)
  })

  it('la fila de los tamaños no cuenta como objetivo', () => {
    expect(waterGoalFor([sizes(300, 750)], TODAY)).toBeUndefined()
  })

  it('sin fila fija, o sin un tamaño en ella, van los de arranque', () => {
    expect(DEFAULT_SIZES).toEqual({ glassMl: 250, bottleMl: 500 })
    expect(sizesOf([goal('2026-03-01', 2000)])).toEqual(DEFAULT_SIZES)
    expect(sizesOf(goals)).toEqual({ glassMl: 300, bottleMl: 750 })
    expect(sizesOf([sizes(300)])).toEqual({ glassMl: 300, bottleMl: 500 })
  })
})

describe('lo que se escribe en Ajustes', () => {
  it('el objetivo va de 250 a 6.000, en enteros', () => {
    expect(parseWaterGoal('250')).toBe(250)
    expect(parseWaterGoal('2.000')).toBe(2000)
    expect(parseWaterGoal('6000')).toBe(6000)
    for (const text of ['', '249', '6001', '1500,5', 'dos litros']) expect(parseWaterGoal(text), text).toBeUndefined()
    expect(GOAL_ERROR).toBe('Escribí un número entre 250 y 6.000.')
  })

  it('el vaso y la botella van de 50 a 2.000', () => {
    expect(parseSize('50')).toBe(50)
    expect(parseSize('2.000')).toBe(2000)
    for (const text of ['', '49', '2001', '250,5']) expect(parseSize(text), text).toBeUndefined()
    expect(SIZE_ERROR).toBe('Escribí un número entre 50 y 2.000.')
  })

  it('− y + mueven de a 250 y se apagan vacíos o en el límite', () => {
    expect(stepWaterGoal('2.000', 1)).toBe('2.250')
    expect(stepWaterGoal('2000', -1)).toBe('1.750')
    expect(stepWaterGoal('300', -1)).toBe('250')
    expect(stepWaterGoal('5.900', 1)).toBe('6.000')
    expect(stepWaterGoal('', 1)).toBeUndefined()
    expect(stepWaterGoal('250', -1)).toBeUndefined()
    expect(stepWaterGoal('6000', 1)).toBeUndefined()
  })
})

describe('los últimos 14 días', () => {
  const goals = [goal('2026-03-08', 2000), goal(TODAY, 3000)]
  const logs = [
    log('h', TODAY, 500), log('a', '2026-03-09', 1000), log('b', '2026-03-09', 750), log('c', '2026-03-07', 1250),
    log('v', '2026-02-24', 250), log('f', '2026-02-23', 9000),
  ]

  it('van de ayer para atrás, con huecos y el objetivo de cada día; hoy no entra', () => {
    const { days } = waterHistory(logs, goals, TODAY)
    expect(days).toHaveLength(14)
    expect(days[0]).toEqual({ day: '2026-03-09', ml: 1750, goal: 2000 })
    expect(days[1]).toEqual({ day: '2026-03-08', ml: undefined, goal: 2000 })
    expect(days[2]).toEqual({ day: '2026-03-07', ml: 1250, goal: undefined })
    expect(days[13]).toEqual({ day: '2026-02-24', ml: 250, goal: undefined })
  })

  it('el promedio cuenta solo los días anotados de los 7 anteriores', () => {
    expect(waterHistory(logs, goals, TODAY).average).toEqual({ ml: 1500, logged: 2 })
    expect(waterHistory([log('h', TODAY, 500)], goals, TODAY).average).toBeUndefined()
  })
})
