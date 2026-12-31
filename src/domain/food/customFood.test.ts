import type { CustomFood } from '../types'
import { customDraft, per100, validateCustomFood, type CustomDraft } from './customFood'
import { custom } from './testFixtures'

const draft = (over: Partial<CustomDraft> = {}): CustomDraft =>
  ({ name: 'Barrita', basis: 'portion', portion: '30', kcal: '132', protein: '', measure: 'g', ...over })
const errorOf = (over: Partial<CustomDraft>) => {
  const result = validateCustomFood(draft(over))
  return result.ok ? undefined : [result.field, result.error]
}
const KJ = 'Es más que el aceite puro. Fijate de copiar las kcal y no los kJ.'

describe('custom food', () => {
  it('the per 100 g values are computed on use, without rounding', () => {
    expect(per100(custom())).toEqual({ kcal: 440 })
    expect(per100(custom({ portionGrams: 40 }))).toEqual({ kcal: 330 })
    expect(per100(custom({ kcal: 100, portionGrams: 30, protein: 10 }))).toEqual({ kcal: 100 * 100 / 30, protein: 10 * 100 / 30 })
    expect(per100(custom({ basis: 'hundred', portionGrams: 40 }))).toEqual({ kcal: 132 })
  })

  it('with an unknown basis or a missing portion it cannot be used', () => {
    expect(per100(custom({ basis: 'cup' as CustomFood['basis'] }))).toBeUndefined()
    expect(per100(custom({ portionGrams: undefined }))).toBeUndefined()
    expect(per100(custom({ basis: 'hundred', portionGrams: undefined }))).toBeDefined()
  })

  it('saves what the label says, as typed', () => {
    expect(validateCustomFood(draft({ name: '  Barrita ', protein: '7,5' }))).toEqual({ ok: true,
      food: { name: 'Barrita', basis: 'portion', kcal: 132, protein: 7.5, portionGrams: 30, measure: 'g' } })
    expect(validateCustomFood(draft({ basis: 'hundred', portion: '', kcal: '0', measure: 'ml' }))).toStrictEqual({ ok: true,
      food: { name: 'Barrita', basis: 'hundred', kcal: 0, measure: 'ml' } })
  })

  it('editing shows the same values', () => {
    expect(customDraft(custom({ kcal: 1.125, protein: 0.5, portionGrams: 1500 }))).toEqual({
      name: 'Barrita', basis: 'portion', portion: '1.500', kcal: '1,125', protein: '0,5', measure: 'g' })
    expect(customDraft(custom({ basis: 'hundred', portionGrams: undefined }))).toMatchObject({ portion: '', protein: '' })
  })

  it('name is required, up to 80 characters', () => {
    expect(errorOf({ name: '  ' })).toEqual(['name', 'Escribí un nombre.'])
    expect(errorOf({ name: 'a'.repeat(80) })).toBeUndefined()
    expect(errorOf({ name: 'a'.repeat(81) })).toEqual(['name', 'El nombre puede tener hasta 80 caracteres.'])
  })

  it('portion size is required per portion, optional per 100, more than 0 and up to 2,000', () => {
    const bad = ['portion', 'La porción tiene que ser mayor que 0 y de hasta 2.000.']
    expect(errorOf({ portion: '' })).toEqual(['portion', 'Escribí el tamaño de la porción.'])
    expect(errorOf({ portion: '0' })).toEqual(bad)
    expect(errorOf({ portion: '2.000' })).toBeUndefined()
    expect(errorOf({ portion: '2.001' })).toEqual(bad)
    expect(errorOf({ basis: 'hundred', portion: '' })).toBeUndefined()
    expect(errorOf({ basis: 'hundred', portion: 'x' })).toEqual(bad)
  })

  it('calories are required, up to 902 per 100', () => {
    expect(errorOf({ kcal: '' })).toEqual(['kcal', 'Escribí las calorías.'])
    expect(errorOf({ kcal: 'x' })).toEqual(['kcal', 'Escribí un número.'])
    expect(errorOf({ basis: 'hundred', kcal: '902' })).toBeUndefined()
    expect(errorOf({ basis: 'hundred', kcal: '903' })).toEqual(['kcal', KJ])
    expect(errorOf({ portion: '30', kcal: '270,6' })).toBeUndefined() // exactly 902
    expect(errorOf({ portion: '30', kcal: '271' })).toEqual(['kcal', KJ])
    expect(errorOf({ portion: '200', kcal: '1.500' })).toBeUndefined() // 750 per 100
  })

  it('protein is optional, up to 100 per 100', () => {
    const over = ['protein', 'No puede haber más de 100 g de proteína cada 100 g.']
    expect(errorOf({ basis: 'hundred', protein: '100' })).toBeUndefined()
    expect(errorOf({ basis: 'hundred', protein: '100,1' })).toEqual(over)
    expect(errorOf({ protein: '31' })).toEqual(over)
    expect(errorOf({ protein: 'x' })).toEqual(['protein', 'Escribí un número.'])
  })
})
