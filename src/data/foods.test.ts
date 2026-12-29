import { foodOptions, searchFoods } from '../domain/food/search'
import { FOODS } from './foods'

describe('tabla de alimentos', () => {
  it('respeta los límites', () => {
    expect(FOODS.length).toBeGreaterThan(0)
    for (const food of FOODS) {
      expect(food.kcal, food.id).toBeGreaterThanOrEqual(0)
      expect(food.kcal, food.id).toBeLessThanOrEqual(902)
      expect(food.protein, food.id).toBeGreaterThanOrEqual(0)
      expect(food.protein, food.id).toBeLessThanOrEqual(100)
    }
  })

  it('no repite ids ni nombres', () => {
    expect(new Set(FOODS.map((f) => f.id)).size).toBe(FOODS.length)
    expect(new Set(FOODS.map((f) => f.name.toLowerCase())).size).toBe(FOODS.length)
  })

  it('los pescados se encuentran con "pescado" y los mariscos no', () => {
    const found = searchFoods('pescado', foodOptions(FOODS, []), [], '2026-12-29').map((f) => f.id)
    expect(found.sort()).toEqual(['atun-aceite', 'atun-natural', 'caballa', 'lenguado', 'merluza-cocida',
      'merluza-frita', 'milanesa-merluza', 'salmon', 'sardinas'])
  })

  it('la bebida isotónica se anota por botella', () => {
    expect(FOODS.find((f) => f.id === 'isotonica')).toMatchObject({ unitName: 'botella/botellas', unitGrams: 500 })
  })

  it('la unidad lleva singular, plural y peso, o nada', () => {
    for (const food of FOODS) {
      if (food.unitName === undefined && food.unitGrams === undefined) continue
      expect(food.unitName, food.id).toMatch(/^[^/]+\/[^/]+$/)
      expect(food.unitGrams, food.id).toBeGreaterThan(0)
    }
  })
})
