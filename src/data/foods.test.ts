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

  it('la unidad lleva singular, plural y peso, o nada', () => {
    for (const food of FOODS) {
      if (food.unitName === undefined && food.unitGrams === undefined) continue
      expect(food.unitName, food.id).toMatch(/^[^/]+\/[^/]+$/)
      expect(food.unitGrams, food.id).toBeGreaterThan(0)
    }
  })
})
