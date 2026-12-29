import type { FoodEntry } from '../types'
import { entry } from './testFixtures'
import { byMeal, dayTotals, entryKcal } from './totals'

describe('totales', () => {
  it('las kcal de una anotación se redondean a entero', () => {
    expect(entryKcal(entry({ grams: 150, kcalPer100: 131 }))).toBe(197) // 196,5
    expect(entryKcal(entry({ grams: 30, kcalPer100: 440 }))).toBe(132)
    expect(entryKcal(entry({ grams: 1, kcalPer100: 40 }))).toBe(0)
  })

  it('el total suma los enteros ya redondeados', () => {
    const half = entry({ grams: 10, kcalPer100: 104 }) // 10,4 cada una: 31,2 sin redondear
    expect(dayTotals([half, half, half]).kcal).toBe(30)
    expect(dayTotals([])).toEqual({ kcal: 0 })
  })

  it('las proteínas se suman sin redondear y se redondea el total', () => {
    const e = entry({ grams: 10, proteinPer100: 14 }) // 1,4 cada una
    expect(dayTotals([e, e, e]).protein).toEqual({ grams: 4, atLeast: false })
  })

  it('con datos incompletos es "al menos"; sin ninguno no hay línea', () => {
    expect(dayTotals([entry({ proteinPer100: 74 }), entry()]).protein).toEqual({ grams: 74, atLeast: true })
    expect(dayTotals([entry(), entry()]).protein).toBeUndefined()
    expect(dayTotals([entry({ proteinPer100: 0 })]).protein).toEqual({ grams: 0, atLeast: false })
  })

  it('byMeal trae las cuatro comidas en orden, aunque estén vacías', () => {
    const meals = byMeal([entry({ meal: 'dinner' })])
    expect(meals.map((m) => m.label)).toEqual(['Desayuno', 'Almuerzo', 'Merienda', 'Cena'])
    expect(meals.map((m) => m.entries.length)).toEqual([0, 0, 0, 1])
  })

  it('byMeal deja "Otras" al final solo si hay, por orden de anotado', () => {
    const late = entry({ id: 'b', createdAt: '2026-12-28T12:00:00.000Z' })
    const early = entry({ id: 'a', createdAt: '2026-12-28T11:00:00.000Z' })
    const unknown = entry({ id: 'x', meal: 'brunch' as FoodEntry['meal'] })
    const meals = byMeal([late, unknown, early])
    expect(meals.map((m) => m.label)).toEqual(['Desayuno', 'Almuerzo', 'Merienda', 'Cena', 'Otras'])
    expect(meals[1].entries.map((e) => e.id)).toEqual(['a', 'b'])
    expect(meals[4].entries).toEqual([unknown])
  })
})

it('con anotaciones sin calorías las proteínas son "al menos"', () => {
  const data = [{ grams: 100, kcalPer100: 100, proteinPer100: 10 }]
  expect(dayTotals(data, 1).protein).toEqual({ grams: 10, atLeast: true })
  expect(dayTotals(data, 0).protein).toEqual({ grams: 10, atLeast: false })
})
