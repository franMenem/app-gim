import { fallbackName, offOption, offPageUrl, parseOffProduct, type OffProduct } from './offProduct'

// Made-up data.
const CODE = '7790000000010'
type Raw = Record<string, unknown>
const raw = (nutriments: Raw = {}, rest: Raw = {}) => ({ nutriments: { 'energy-kcal_100g': 450, ...nutriments }, ...rest })

function ok(input: unknown): OffProduct {
  const parsed = parseOffProduct(CODE, input)
  if (parsed.kind !== 'ok') throw new Error('sin calorías')
  return parsed.product
}
const energy = (nutriments: Raw) => parseOffProduct(CODE, { nutriments })

describe('calories', () => {
  it('uses the kcal', () => expect(ok(raw()).kcal).toBe(450))

  it('with only kJ, converts', () => expect(ok({ nutriments: { 'energy-kj_100g': 418.4 } }).kcal).toBeCloseTo(100))

  it('a number as text is converted; what is not a number is ignored', () => {
    expect(ok({ nutriments: { 'energy-kcal_100g': '450' } }).kcal).toBe(450)
    expect(energy({ 'energy-kcal_100g': 'abc' }).kind).toBe('noKcal')
    expect(ok({ nutriments: { 'energy-kcal_100g': 'abc', 'energy-kj_100g': '418.4' } }).kcal).toBeCloseTo(100)
  })

  test.each<[string, Raw]>([
    ['sin energía', {}],
    ['vacía', { 'energy-kcal_100g': '' }],
    ['negativa', { 'energy-kcal_100g': -1 }],
    ['más que el aceite', { 'energy-kcal_100g': 902.1 }],
  ])('%s is "sin calorías"', (_, nutriments) => expect(energy(nutriments).kind).toBe('noKcal'))

  test.each([902, 0])('%s is valid', (kcal) => expect(ok(raw({ 'energy-kcal_100g': kcal })).kcal).toBe(kcal))
})

describe('protein', () => {
  test.each([-1, 101])('%s is ignored', (protein) => expect(ok(raw({ proteins_100g: protein }))).not.toHaveProperty('protein'))

  it('100 is valid', () => expect(ok(raw({ proteins_100g: 100 })).protein).toBe(100))
})

describe('values that do not add up', () => {
  test.each([
    [120, 251, true],
    [500, 1882.8, true],
    [490, 1882.8, false],
    [10, 58.6, false],
  ])('%s kcal against %s kJ: %s', (kcal, kj, doubtful) =>
    expect(ok(raw({ 'energy-kcal_100g': kcal, 'energy-kj_100g': kj })).doubtful).toBe(doubtful))

  const macros = (kcal: number, protein: number, carbs: number, fat?: number, rest: Raw = {}) =>
    ok(raw({ 'energy-kcal_100g': kcal, proteins_100g: protein, carbohydrates_100g: carbs, ...(fat !== undefined && { fat_100g: fat }) },
      rest)).doubtful
  const LIQUID = { nutrition_data_per: '100ml' }

  it('the kcal against the macros, when they differ by more than 25%', () => {
    expect(macros(330, 10, 60, 20)).toBe(true)
    expect(macros(360, 10, 60, 20)).toBe(false)
  })

  it('a small difference in kcal does not warn', () => expect(macros(30, 1, 3, 0)).toBe(false))

  it('in liquids alcohol adds calories: warns only if there are fewer than the macros give', () => {
    expect(macros(43, 0.5, 3.6, 0)).toBe(true)
    expect(macros(43, 0.5, 3.6, 0, LIQUID)).toBe(false)
    expect(macros(20, 0.5, 12, 0, LIQUID)).toBe(true)
  })

  it('if a macro is missing they are not compared', () => expect(macros(330, 10, 60)).toBe(false))
})

describe('portion', () => {
  test.each([[30, 30], ['30', 30], [2000, 2000]])('%j is a portion', (quantity, grams) =>
    expect(ok(raw({}, { serving_quantity: quantity })).portionGrams).toBe(grams))

  test.each([0, -5, 2001])('with %s there is no portion', (quantity) =>
    expect(ok(raw({}, { serving_quantity: quantity }))).not.toHaveProperty('portionGrams'))
})

describe('measure', () => {
  test.each<Raw>([{ serving_quantity_unit: 'ml' }, { product_quantity_unit: 'ml' }, { nutrition_data_per: '100ml' }])(
    '%o is a liquid', (rest) => expect(ok(raw({}, rest)).measure).toBe('ml'))

  it('with nothing, grams', () => expect(ok(raw()).measure).toBe('g'))
})

describe('name', () => {
  const name = (rest: Raw) => ok(raw({}, rest)).name

  it('in Spanish, with the first brand', () =>
    expect(name({ product_name_es: 'Galletitas de ejemplo', product_name: 'Example', brands: 'Marca,Otra' }))
      .toBe('Galletitas de ejemplo · Marca'))

  test.each([undefined, '', '  '])('with the Spanish name %j uses the other one', (es) =>
    expect(name({ product_name_es: es, product_name: 'Galletitas' })).toBe('Galletitas'))

  it('with only the brand there is no name', () => expect(name({ brands: 'Marca' })).toBeUndefined())

  it('cuts at 80 without splitting a character', () => expect(name({ product_name: 'a'.repeat(79) + '🍪' })).toHaveLength(79))

  it('no null characters or lone surrogates, and a line break is a space', () =>
    expect(name({ product_name: 'Pan\u0000\ud800\nlactal' })).toBe('Pan lactal'))

  it('is also passed on when the calories are missing', () =>
    expect(parseOffProduct(CODE, { product_name: 'Galletitas' })).toEqual({ kind: 'noKcal', name: 'Galletitas' }))
})

test.each([null, 'x', {}])('a broken response (%j) is "sin calorías"', (input) =>
  expect(parseOffProduct(CODE, input)).toEqual({ kind: 'noKcal' }))

describe('as a food to log', () => {
  it('carries the values and the portion', () => {
    const product = ok(raw({ proteins_100g: 7 }, { product_name: 'Galletitas', serving_quantity: 30 }))
    expect(offOption(product)).toEqual({ id: `off:${CODE}`, name: 'Galletitas', kcal: 450, protein: 7, measure: 'g',
      unitName: 'porción/porciones', unitGrams: 30 })
  })

  it('without a name it is called by its code', () => {
    expect(offOption(ok(raw())).name).toBe(`Producto ${CODE}`)
    expect(fallbackName(CODE)).toBe(`Producto ${CODE}`)
  })

  it('has its page on Open Food Facts', () =>
    expect(offPageUrl(CODE)).toBe(`https://world.openfoodfacts.org/product/${CODE}`))
})
