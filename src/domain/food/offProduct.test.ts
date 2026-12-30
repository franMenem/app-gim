import { fallbackName, offOption, offPageUrl, parseOffProduct, type OffProduct } from './offProduct'

// Datos inventados.
const CODE = '7790000000010'
type Raw = Record<string, unknown>
const raw = (nutriments: Raw = {}, rest: Raw = {}) => ({ nutriments: { 'energy-kcal_100g': 450, ...nutriments }, ...rest })

function ok(input: unknown): OffProduct {
  const parsed = parseOffProduct(CODE, input)
  if (parsed.kind !== 'ok') throw new Error('sin calorías')
  return parsed.product
}
const energy = (nutriments: Raw) => parseOffProduct(CODE, { nutriments })

describe('calorías', () => {
  it('usa las kcal', () => expect(ok(raw()).kcal).toBe(450))

  it('con solo kJ, convierte', () => expect(ok({ nutriments: { 'energy-kj_100g': 418.4 } }).kcal).toBeCloseTo(100))

  it('un número como texto se convierte; lo que no es número se ignora', () => {
    expect(ok({ nutriments: { 'energy-kcal_100g': '450' } }).kcal).toBe(450)
    expect(energy({ 'energy-kcal_100g': 'abc' }).kind).toBe('noKcal')
    expect(ok({ nutriments: { 'energy-kcal_100g': 'abc', 'energy-kj_100g': '418.4' } }).kcal).toBeCloseTo(100)
  })

  test.each<[string, Raw]>([
    ['sin energía', {}],
    ['vacía', { 'energy-kcal_100g': '' }],
    ['negativa', { 'energy-kcal_100g': -1 }],
    ['más que el aceite', { 'energy-kcal_100g': 902.1 }],
  ])('%s es "sin calorías"', (_, nutriments) => expect(energy(nutriments).kind).toBe('noKcal'))

  test.each([902, 0])('%s es válido', (kcal) => expect(ok(raw({ 'energy-kcal_100g': kcal })).kcal).toBe(kcal))
})

describe('proteína', () => {
  test.each([-1, 101])('%s se ignora', (protein) => expect(ok(raw({ proteins_100g: protein }))).not.toHaveProperty('protein'))

  it('100 es válida', () => expect(ok(raw({ proteins_100g: 100 })).protein).toBe(100))
})

describe('valores que no cierran', () => {
  test.each([
    [120, 251, true],
    [500, 1882.8, true],
    [490, 1882.8, false],
    [10, 58.6, false],
  ])('%s kcal contra %s kJ: %s', (kcal, kj, doubtful) =>
    expect(ok(raw({ 'energy-kcal_100g': kcal, 'energy-kj_100g': kj })).doubtful).toBe(doubtful))

  const macros = (kcal: number, protein: number, carbs: number, fat?: number, rest: Raw = {}) =>
    ok(raw({ 'energy-kcal_100g': kcal, proteins_100g: protein, carbohydrates_100g: carbs, ...(fat !== undefined && { fat_100g: fat }) },
      rest)).doubtful
  const LIQUID = { nutrition_data_per: '100ml' }

  it('las kcal contra los macros, con más del 25 % de diferencia', () => {
    expect(macros(330, 10, 60, 20)).toBe(true)
    expect(macros(360, 10, 60, 20)).toBe(false)
  })

  it('una diferencia chica en kcal no avisa', () => expect(macros(30, 1, 3, 0)).toBe(false))

  it('en líquidos el alcohol suma calorías: solo avisa si hay menos que las de los macros', () => {
    expect(macros(43, 0.5, 3.6, 0)).toBe(true)
    expect(macros(43, 0.5, 3.6, 0, LIQUID)).toBe(false)
    expect(macros(20, 0.5, 12, 0, LIQUID)).toBe(true)
  })

  it('si falta un macro no se compara', () => expect(macros(330, 10, 60)).toBe(false))
})

describe('porción', () => {
  test.each([[30, 30], ['30', 30], [2000, 2000]])('%j es una porción', (quantity, grams) =>
    expect(ok(raw({}, { serving_quantity: quantity })).portionGrams).toBe(grams))

  test.each([0, -5, 2001])('con %s no hay porción', (quantity) =>
    expect(ok(raw({}, { serving_quantity: quantity }))).not.toHaveProperty('portionGrams'))
})

describe('medida', () => {
  test.each<Raw>([{ serving_quantity_unit: 'ml' }, { product_quantity_unit: 'ml' }, { nutrition_data_per: '100ml' }])(
    '%o es líquido', (rest) => expect(ok(raw({}, rest)).measure).toBe('ml'))

  it('sin nada, gramos', () => expect(ok(raw()).measure).toBe('g'))
})

describe('nombre', () => {
  const name = (rest: Raw) => ok(raw({}, rest)).name

  it('en castellano, con la primera marca', () =>
    expect(name({ product_name_es: 'Galletitas de ejemplo', product_name: 'Example', brands: 'Marca,Otra' }))
      .toBe('Galletitas de ejemplo · Marca'))

  test.each([undefined, '', '  '])('con el castellano %j usa el otro', (es) =>
    expect(name({ product_name_es: es, product_name: 'Galletitas' })).toBe('Galletitas'))

  it('con solo la marca no hay nombre', () => expect(name({ brands: 'Marca' })).toBeUndefined())

  it('corta en 80 sin partir un carácter', () => expect(name({ product_name: 'a'.repeat(79) + '🍪' })).toHaveLength(79))

  it('sin nulos ni mitades sueltas, y el salto de línea es un espacio', () =>
    expect(name({ product_name: 'Pan\u0000\ud800\nlactal' })).toBe('Pan lactal'))

  it('viaja también cuando faltan las calorías', () =>
    expect(parseOffProduct(CODE, { product_name: 'Galletitas' })).toEqual({ kind: 'noKcal', name: 'Galletitas' }))
})

test.each([null, 'x', {}])('una respuesta rota (%j) es "sin calorías"', (input) =>
  expect(parseOffProduct(CODE, input)).toEqual({ kind: 'noKcal' }))

describe('como alimento para anotar', () => {
  it('lleva los valores y la porción', () => {
    const product = ok(raw({ proteins_100g: 7 }, { product_name: 'Galletitas', serving_quantity: 30 }))
    expect(offOption(product)).toEqual({ id: `off:${CODE}`, name: 'Galletitas', kcal: 450, protein: 7, measure: 'g',
      unitName: 'porción/porciones', unitGrams: 30 })
  })

  it('sin nombre se llama por su código', () => {
    expect(offOption(ok(raw())).name).toBe(`Producto ${CODE}`)
    expect(fallbackName(CODE)).toBe(`Producto ${CODE}`)
  })

  it('tiene su página en Open Food Facts', () =>
    expect(offPageUrl(CODE)).toBe(`https://world.openfoodfacts.org/product/${CODE}`))
})
