import { describe, expect, it } from 'vitest'
import type { DietDay, DietItem, FoodMark } from '../types'
import { entryAmount } from './amount'
import {
  copyName, countItems, dietDayFor, fromNoted, hasFood, isNoted, itemData, itemFrom, itemOption, linesToItems, newDayName,
  toNoted, toggleWeekday,
} from './diet'
import type { FoodOption } from './search'
import { entry } from './testFixtures'

/** Made-up data. */
const stamp = '2026-01-01T00:00:00.000Z'
const MONDAY = '2026-12-28'

const bread: DietItem = { id: 'i1', name: 'Pan de prueba', foodId: 'pan', grams: 60, kcalPer100: 250, measure: 'g' }
const tomato: DietItem = { id: 'i2', name: 'Tomate o pepino' }
const yogurt: DietItem = { id: 'i3', name: 'Yogur de prueba', foodId: 'yog', grams: 100, kcalPer100: 60, units: 1, unitName: 'porción/porciones', measure: 'g' }

const day = (over: Partial<DietDay> = {}): DietDay =>
  ({ id: 'd1', createdAt: stamp, updatedAt: stamp, name: 'Mi dieta', position: 0, weekdays: [], meals: {}, ...over })

const option = (over: Partial<FoodOption> & { id: string }): FoodOption => ({ name: 'Algo', kcal: 100, measure: 'g', ...over })

const mark = (over: Partial<FoodMark> = {}): FoodMark =>
  ({ id: 'm', createdAt: stamp, updatedAt: stamp, day: MONDAY, meal: 'lunch', name: 'Tomate', itemId: 'i2', ...over })

describe('which day type applies', () => {
  const one = day({ id: 'a', weekdays: [3] })
  const rest = day({ id: 'b', position: 1, weekdays: [] })
  const monday = day({ id: 'c', position: 2, weekdays: [1] })

  it('with none, none', () => expect(dietDayFor([], MONDAY)).toBeUndefined())

  it('with only one, that one, regardless of the marked weekdays', () => {
    expect(dietDayFor([one], MONDAY)).toBe(one)
    expect(dietDayFor([one], MONDAY, 'borrado')).toBe(one)
  })

  it('a chosen "ninguno" applies even with only one', () => expect(dietDayFor([one], MONDAY, 'none')).toBeUndefined())

  it('with more: the chosen one, the one for the weekday, the first without weekdays, or none', () => {
    expect(dietDayFor([one, rest, monday], MONDAY, 'a')).toBe(one)
    expect(dietDayFor([one, rest, monday], MONDAY)).toBe(monday)
    expect(dietDayFor([one, rest, monday], '2026-12-29')).toBe(rest)
    expect(dietDayFor([one, monday], '2026-12-29')).toBeUndefined()
    expect(dietDayFor([one, rest, monday], MONDAY, 'borrado')).toBe(monday)
  })

  it('a repeated weekday is won by the lowest position and, on a tie, the lowest id', () => {
    const late = day({ id: 'z', position: 5, weekdays: [1] })
    expect(dietDayFor([late, monday], MONDAY)).toBe(monday)
    expect(dietDayFor([day({ id: 'y', position: 2, weekdays: [1] }), monday], MONDAY)).toBe(monday)
  })

  it('deleting one of two leaves the other applying every day', () => {
    expect(dietDayFor([day({ id: 'c', weekdays: [5] })], MONDAY)?.id).toBe('c')
  })
})

describe('logged', () => {
  it('with an amount: the same food in that meal, wherever it came from', () => {
    expect(isNoted(bread, 'lunch', [entry({ foodId: 'pan' })], [])).toBe(true)
    expect(isNoted(bread, 'dinner', [entry({ foodId: 'pan' })], [])).toBe(false)
    expect(isNoted(bread, 'lunch', [entry({ foodId: 'otro' })], [])).toBe(false)
  })

  it('without an amount: that same line', () => {
    expect(isNoted(tomato, 'lunch', [], [mark()])).toBe(true)
    expect(isNoted(tomato, 'lunch', [], [mark({ itemId: 'otro', name: 'Tomate o pepino' })])).toBe(false)
    expect(isNoted(tomato, 'dinner', [], [mark()])).toBe(false)
  })
})

describe('the values of a line', () => {
  it('without an amount, only the name', () => expect(itemData(tomato, [])).toEqual({ name: 'Tomate o pepino' }))

  it('with the current values of the food and the same amount', () => {
    const now = option({ id: 'pan', name: 'Pan corregido', kcal: 300, protein: 9 })
    expect(itemData(bread, [now]).data).toEqual(
      { foodId: 'pan', name: 'Pan corregido', grams: 60, kcalPer100: 300, proteinPer100: 9, measure: 'g' })
  })

  it('a portion corrected from 100 to 120 g is still 1 portion, of 120 g', () => {
    const now = option({ id: 'yog', name: 'Yogur de prueba', kcal: 60, unitName: 'porción/porciones', unitGrams: 120 })
    const { data } = itemData(yogurt, [now])
    expect(data).toMatchObject({ grams: 120, units: 1, unitName: 'porción/porciones' })
    expect(entryAmount(data!)).toMatchObject({ mode: 'units', text: '1', grams: 120 })
    const [noted] = toNoted([yogurt], MONDAY, 'lunch', [now])
    expect(noted).toMatchObject({ grams: 120, units: 1 })
  })

  it('if the food lost its unit, the grams are kept', () => {
    const { data } = itemData(yogurt, [option({ id: 'yog', kcal: 60 })])
    expect(data).toMatchObject({ grams: 100 })
    expect(data).not.toHaveProperty('units')
    expect(data).not.toHaveProperty('unitName')
  })

  it('if the food no longer exists, the copy', () => {
    expect(itemData(yogurt, []).data).toEqual({ foodId: 'yog', name: 'Yogur de prueba', grams: 100, kcalPer100: 60, units: 1,
      unitName: 'porción/porciones', measure: 'g' })
    expect(itemOption(yogurt)).toEqual({ id: 'yog', name: 'Yogur de prueba', kcal: 60, measure: 'g',
      unitName: 'porción/porciones', unitGrams: 100 })
  })

  it('building a line from what the amount screen returns', () => {
    const item = itemFrom({ foodId: 'pan', name: 'Pan', grams: 60, kcalPer100: 250, measure: 'g' })
    expect(item).toMatchObject({ foodId: 'pan', name: 'Pan', grams: 60 })
    expect(item.id).toBeTruthy()
  })
})

it('logging: with an amount it becomes a log entry and without one a mark, in their order', () => {
  expect(toNoted([tomato, bread], MONDAY, 'snack', [])).toEqual([
    { day: MONDAY, meal: 'snack', name: 'Tomate o pepino', itemId: 'i2' },
    { day: MONDAY, meal: 'snack', foodId: 'pan', name: 'Pan de prueba', grams: 60, kcalPer100: 250, measure: 'g' },
  ])
})

it('building the diet from a logged day: one option per meal, in the order it was logged and without "Otras"', () => {
  const meals = fromNoted(
    [entry({ meal: 'lunch', createdAt: '2026-01-01T12:00:02.000Z' }), entry({ meal: 'otra' as never })],
    [mark({ createdAt: '2026-01-01T12:00:01.000Z' })],
  )
  expect(Object.keys(meals)).toEqual(['lunch'])
  expect(meals.lunch).toHaveLength(1)
  expect(meals.lunch![0].items.map((i) => i.name)).toEqual(['Tomate', 'Arroz'])
  expect(meals.lunch![0].items[1]).toMatchObject({ foodId: 'arroz', grams: 100, kcalPer100: 100 })
  expect(meals.lunch![0].items[0]).not.toHaveProperty('foodId')
})

it('building from a day takes up to 200', () => {
  const meals = fromNoted(Array.from({ length: 205 }, (_, i) => entry({ id: `e${i}` })), [])
  expect(countItems({ meals })).toBe(200)
})

it('typed lines: no blanks or surrounding spaces, with Windows line breaks and cut at 120', () => {
  const items = linesToItems('  Fruta  \r\n\r\n Leche vegetal\n   \n' + 'x'.repeat(130))
  expect(items.map((i) => i.name)).toEqual(['Fruta', 'Leche vegetal', 'x'.repeat(120)])
  expect(new Set(items.map((i) => i.id)).size).toBe(3)
  expect(Object.keys(items[0]).sort()).toEqual(['id', 'name'])
})

it('cutting does not split an emoji in half', () => {
  const [item] = linesToItems('x'.repeat(119) + '🥑')
  expect(item.name).toBe('x'.repeat(119))
  expect(copyName('x'.repeat(71) + '🥑' + 'x'.repeat(5))).toBe('x'.repeat(71) + ' (copia)')
  expect(linesToItems('x'.repeat(118) + '🥑y')[0].name).toBe('x'.repeat(118) + '🥑')
})

it('there is a diet only if some day type has foods', () => {
  expect(hasFood([])).toBe(false)
  expect(hasFood([day()])).toBe(false)
  expect(hasFood([day({ meals: { lunch: [{ id: 'o', items: [tomato] }] } })])).toBe(true)
})

it('a weekday belongs to only one: marking it takes it off the other', () => {
  const a = day({ id: 'a', weekdays: [1, 3] })
  const b = day({ id: 'b', weekdays: [] })
  const c = day({ id: 'c', weekdays: [5] })
  expect(toggleWeekday([a, b, c], 'b', 3).map((d) => [d.id, d.weekdays])).toEqual([['a', [1]], ['b', [3]]])
  expect(toggleWeekday([a, b, c], 'a', 3).map((d) => [d.id, d.weekdays])).toEqual([['a', [1]]])
})

it('initial names', () => {
  expect(newDayName([day()])).toBe('Día 2')
  // with one day type deleted, numbering by count would repeat one that already exists
  expect(newDayName([day({ name: 'Día 2' })])).toBe('Día 3')
  expect(newDayName([day({ name: 'Día 3' }), day({ name: 'Día 4' })])).toBe('Día 5')
  expect(copyName('Entreno')).toBe('Entreno (copia)')
  expect(copyName('x'.repeat(80))).toHaveLength(80)
  expect(copyName('x'.repeat(80)).endsWith(' (copia)')).toBe(true)
})
