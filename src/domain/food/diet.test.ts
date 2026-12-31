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

describe('qué tipo de día toca', () => {
  const one = day({ id: 'a', weekdays: [3] })
  const rest = day({ id: 'b', position: 1, weekdays: [] })
  const monday = day({ id: 'c', position: 2, weekdays: [1] })

  it('sin ninguno, ninguno', () => expect(dietDayFor([], MONDAY)).toBeUndefined())

  it('con uno solo, ese, sin mirar los días marcados', () => {
    expect(dietDayFor([one], MONDAY)).toBe(one)
    expect(dietDayFor([one], MONDAY, 'borrado')).toBe(one)
  })

  it('"ninguno" elegido vale también con uno solo', () => expect(dietDayFor([one], MONDAY, 'none')).toBeUndefined())

  it('con más: lo elegido, el del día de semana, el primero sin días, o ninguno', () => {
    expect(dietDayFor([one, rest, monday], MONDAY, 'a')).toBe(one)
    expect(dietDayFor([one, rest, monday], MONDAY)).toBe(monday)
    expect(dietDayFor([one, rest, monday], '2026-12-29')).toBe(rest)
    expect(dietDayFor([one, monday], '2026-12-29')).toBeUndefined()
    expect(dietDayFor([one, rest, monday], MONDAY, 'borrado')).toBe(monday)
  })

  it('un día de semana repetido lo gana la menor posición y, a igualdad, el menor id', () => {
    const late = day({ id: 'z', position: 5, weekdays: [1] })
    expect(dietDayFor([late, monday], MONDAY)).toBe(monday)
    expect(dietDayFor([day({ id: 'y', position: 2, weekdays: [1] }), monday], MONDAY)).toBe(monday)
  })

  it('borrar una de dos deja la otra valiendo todos los días', () => {
    expect(dietDayFor([day({ id: 'c', weekdays: [5] })], MONDAY)?.id).toBe('c')
  })
})

describe('anotado', () => {
  it('con cantidad: el mismo alimento en esa comida, venga de donde venga', () => {
    expect(isNoted(bread, 'lunch', [entry({ foodId: 'pan' })], [])).toBe(true)
    expect(isNoted(bread, 'dinner', [entry({ foodId: 'pan' })], [])).toBe(false)
    expect(isNoted(bread, 'lunch', [entry({ foodId: 'otro' })], [])).toBe(false)
  })

  it('sin cantidad: ese mismo renglón', () => {
    expect(isNoted(tomato, 'lunch', [], [mark()])).toBe(true)
    expect(isNoted(tomato, 'lunch', [], [mark({ itemId: 'otro', name: 'Tomate o pepino' })])).toBe(false)
    expect(isNoted(tomato, 'dinner', [], [mark()])).toBe(false)
  })
})

describe('los valores de un renglón', () => {
  it('sin cantidad, solo el nombre', () => expect(itemData(tomato, [])).toEqual({ name: 'Tomate o pepino' }))

  it('con los valores actuales del alimento y la misma cantidad', () => {
    const now = option({ id: 'pan', name: 'Pan corregido', kcal: 300, protein: 9 })
    expect(itemData(bread, [now]).data).toEqual(
      { foodId: 'pan', name: 'Pan corregido', grams: 60, kcalPer100: 300, proteinPer100: 9, measure: 'g' })
  })

  it('una porción corregida de 100 a 120 g sigue siendo 1 porción, de 120 g', () => {
    const now = option({ id: 'yog', name: 'Yogur de prueba', kcal: 60, unitName: 'porción/porciones', unitGrams: 120 })
    const { data } = itemData(yogurt, [now])
    expect(data).toMatchObject({ grams: 120, units: 1, unitName: 'porción/porciones' })
    expect(entryAmount(data!)).toMatchObject({ mode: 'units', text: '1', grams: 120 })
    const [noted] = toNoted([yogurt], MONDAY, 'lunch', [now])
    expect(noted).toMatchObject({ grams: 120, units: 1 })
  })

  it('si el alimento perdió la unidad, se conservan los gramos', () => {
    const { data } = itemData(yogurt, [option({ id: 'yog', kcal: 60 })])
    expect(data).toMatchObject({ grams: 100 })
    expect(data).not.toHaveProperty('units')
    expect(data).not.toHaveProperty('unitName')
  })

  it('si el alimento ya no existe, la copia', () => {
    expect(itemData(yogurt, []).data).toEqual({ foodId: 'yog', name: 'Yogur de prueba', grams: 100, kcalPer100: 60, units: 1,
      unitName: 'porción/porciones', measure: 'g' })
    expect(itemOption(yogurt)).toEqual({ id: 'yog', name: 'Yogur de prueba', kcal: 60, measure: 'g',
      unitName: 'porción/porciones', unitGrams: 100 })
  })

  it('armar un renglón desde lo que da la pantalla de cantidad', () => {
    const item = itemFrom({ foodId: 'pan', name: 'Pan', grams: 60, kcalPer100: 250, measure: 'g' })
    expect(item).toMatchObject({ foodId: 'pan', name: 'Pan', grams: 60 })
    expect(item.id).toBeTruthy()
  })
})

it('anotar: con cantidad va una anotación y sin cantidad una marca, en su orden', () => {
  expect(toNoted([tomato, bread], MONDAY, 'snack', [])).toEqual([
    { day: MONDAY, meal: 'snack', name: 'Tomate o pepino', itemId: 'i2' },
    { day: MONDAY, meal: 'snack', foodId: 'pan', name: 'Pan de prueba', grams: 60, kcalPer100: 250, measure: 'g' },
  ])
})

it('armar la dieta desde un día anotado: una opción por comida, en el orden en que se anotó y sin "Otras"', () => {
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

it('armar desde un día toma hasta 200', () => {
  const meals = fromNoted(Array.from({ length: 205 }, (_, i) => entry({ id: `e${i}` })), [])
  expect(countItems({ meals })).toBe(200)
})

it('renglones escritos: sin vacíos ni espacios, con saltos de Windows y cortados a 120', () => {
  const items = linesToItems('  Fruta  \r\n\r\n Leche vegetal\n   \n' + 'x'.repeat(130))
  expect(items.map((i) => i.name)).toEqual(['Fruta', 'Leche vegetal', 'x'.repeat(120)])
  expect(new Set(items.map((i) => i.id)).size).toBe(3)
  expect(Object.keys(items[0]).sort()).toEqual(['id', 'name'])
})

it('cortar no parte un emoji por la mitad', () => {
  const [item] = linesToItems('x'.repeat(119) + '🥑')
  expect(item.name).toBe('x'.repeat(119))
  expect(copyName('x'.repeat(71) + '🥑' + 'x'.repeat(5))).toBe('x'.repeat(71) + ' (copia)')
  expect(linesToItems('x'.repeat(118) + '🥑y')[0].name).toBe('x'.repeat(118) + '🥑')
})

it('hay dieta solo si algún tipo de día tiene alimentos', () => {
  expect(hasFood([])).toBe(false)
  expect(hasFood([day()])).toBe(false)
  expect(hasFood([day({ meals: { lunch: [{ id: 'o', items: [tomato] }] } })])).toBe(true)
})

it('un día de la semana pertenece a uno solo: marcarlo lo saca del otro', () => {
  const a = day({ id: 'a', weekdays: [1, 3] })
  const b = day({ id: 'b', weekdays: [] })
  const c = day({ id: 'c', weekdays: [5] })
  expect(toggleWeekday([a, b, c], 'b', 3).map((d) => [d.id, d.weekdays])).toEqual([['a', [1]], ['b', [3]]])
  expect(toggleWeekday([a, b, c], 'a', 3).map((d) => [d.id, d.weekdays])).toEqual([['a', [1]]])
})

it('nombres iniciales', () => {
  expect(newDayName([day()])).toBe('Día 2')
  // with one day type deleted, numbering by count would repeat one that already exists
  expect(newDayName([day({ name: 'Día 2' })])).toBe('Día 3')
  expect(newDayName([day({ name: 'Día 3' }), day({ name: 'Día 4' })])).toBe('Día 5')
  expect(copyName('Entreno')).toBe('Entreno (copia)')
  expect(copyName('x'.repeat(80))).toHaveLength(80)
  expect(copyName('x'.repeat(80)).endsWith(' (copia)')).toBe(true)
})
