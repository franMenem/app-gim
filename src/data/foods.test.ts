import { foodOptions, searchFoods } from '../domain/food/search'
import { FOODS } from './foods'

describe('food table', () => {
  it('respects the limits', () => {
    expect(FOODS.length).toBeGreaterThan(0)
    for (const food of FOODS) {
      expect(food.kcal, food.id).toBeGreaterThanOrEqual(0)
      expect(food.kcal, food.id).toBeLessThanOrEqual(902)
      expect(food.protein, food.id).toBeGreaterThanOrEqual(0)
      expect(food.protein, food.id).toBeLessThanOrEqual(100)
    }
  })

  it('does not repeat ids or names', () => {
    expect(new Set(FOODS.map((f) => f.id)).size).toBe(FOODS.length)
    expect(new Set(FOODS.map((f) => f.name.toLowerCase())).size).toBe(FOODS.length)
  })

  it('fish are found with "pescado" and seafood is not', () => {
    const found = searchFoods('pescado', foodOptions(FOODS, []), [], '2026-12-29').map((f) => f.id)
    expect(found.sort()).toEqual(['atun-aceite', 'atun-natural', 'caballa', 'lenguado', 'merluza-cocida',
      'merluza-frita', 'milanesa-merluza', 'salmon', 'sardinas'])
  })

  it('the isotonic drink is logged by the bottle', () => {
    expect(FOODS.find((f) => f.id === 'isotonica')).toMatchObject({ unitName: 'botella/botellas', unitGrams: 500 })
  })

  it('the unit has singular, plural and weight, or nothing', () => {
    for (const food of FOODS) {
      if (food.unitName === undefined && food.unitGrams === undefined) continue
      expect(food.unitName, food.id).toMatch(/^[^/]+\/[^/]+$/)
      expect(food.unitGrams, food.id).toBeGreaterThan(0)
    }
  })
})
