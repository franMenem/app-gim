import { amountError, entryAmount, entryData, entryOption, setAmountText, originNote, startAmount, stepAmount, switchMode, unitsText } from './amount'
import type { FoodOption } from './search'
import { entry } from './testFixtures'

const bread: FoodOption = { id: 'pan', name: 'Pan', kcal: 270, protein: 9, measure: 'g', unitName: 'rodaja/rodajas', unitGrams: 30 }
const oil: FoodOption = { id: 'aceite', name: 'Aceite', kcal: 884, measure: 'ml' }

describe('amount', () => {
  it('starts at 1 unit, or at 100 g', () => {
    expect(startAmount(bread)).toEqual({ mode: 'units', text: '1', grams: 30, unitGrams: 30 })
    expect(startAmount(oil)).toEqual({ mode: 'grams', text: '100', grams: 100 })
  })

  it('starts with the last one: units with the current weight, or grams', () => {
    expect(startAmount(bread, { grams: 50, units: 2 })).toMatchObject({ mode: 'units', text: '2', grams: 60 })
    expect(startAmount(bread, { grams: 45 })).toMatchObject({ mode: 'grams', text: '45', grams: 45 })
    expect(startAmount(oil, { grams: 50, units: 2 })).toMatchObject({ mode: 'grams', text: '50', grams: 50 })
  })

  it('switching mode converts and keeps the exact grams', () => {
    const grams = startAmount(bread, { grams: 100 })
    const units = switchMode(grams, 'units')
    expect(units).toMatchObject({ mode: 'units', text: '3,33', grams: 100 })
    expect(switchMode(units, 'grams')).toMatchObject({ text: '100', grams: 100 })
  })

  it('what is typed wins', () => {
    expect(setAmountText(startAmount(bread), '1,5')).toMatchObject({ text: '1,5', grams: 45 })
    expect(setAmountText(startAmount(oil), '1.500')).toMatchObject({ grams: 1500 })
    expect(setAmountText(startAmount(oil), '').grams).toBeUndefined()
    expect(switchMode(setAmountText(startAmount(bread), 'x'), 'grams')).toMatchObject({ mode: 'grams', text: 'x' })
  })

  it('+ and − move by half a unit or 10 g, from what is shown and without going below 0', () => {
    expect(stepAmount(startAmount(bread), 1)).toMatchObject({ text: '1,5', grams: 45 })
    expect(stepAmount(startAmount(bread), -1)).toMatchObject({ text: '0,5', grams: 15 })
    expect(stepAmount(stepAmount(startAmount(bread), -1), -1)).toMatchObject({ text: '0', grams: 0 })
    expect(stepAmount(startAmount(oil), 1)).toMatchObject({ text: '110', grams: 110 })
    expect(stepAmount(setAmountText(startAmount(oil), '5'), -1)).toMatchObject({ text: '0', grams: 0 })
    expect(stepAmount(setAmountText(startAmount(oil), ''), 1)).toMatchObject({ text: '10', grams: 10 })
    const third = switchMode(startAmount(bread, { grams: 100 }), 'units')
    expect(stepAmount(third, 1)).toMatchObject({ text: '3,83' })
    expect(stepAmount(third, 1).grams).toBeCloseTo(3.83 * 30, 10)
  })

  it('more than 0 and up to 5,000 g, with the reason', () => {
    const at = (text: string, option = oil) => amountError(setAmountText(startAmount(option), text), option.measure)
    expect(at('5.000')).toBeUndefined()
    expect(at('0,1')).toBeUndefined()
    expect(at('0')).toBe('La cantidad tiene que ser mayor que 0.')
    expect(at('5.001')).toBe('El máximo es 5.000 ml.')
    expect(at('167', bread)).toBe('El máximo es 5.000 g.') // 167 slices of 30 g
    expect(at('')).toBe('Escribí una cantidad.')
    expect(at('dos')).toBe('Escribí un número.')
  })

  it('singular up to 1, plural above that', () => {
    expect(unitsText(0.5, 'unidad/unidades')).toBe('0,5 unidad')
    expect(unitsText(1, 'porción/porciones')).toBe('1 porción')
    expect(unitsText(1.5, 'unidad/unidades')).toBe('1,5 unidades')
    expect(unitsText(2, 'unidad/unidades')).toBe('2 unidades')
    expect(unitsText(1.001, 'unidad/unidades')).toBe('1 unidad')
  })

  it('the copy that gets logged: by units it carries units and unitName', () => {
    expect(entryData(bread, startAmount(bread))).toEqual({ foodId: 'pan', name: 'Pan', grams: 30, kcalPer100: 270,
      proteinPer100: 9, measure: 'g', units: 1, unitName: 'rodaja/rodajas' })
    expect(entryData(oil, startAmount(oil))).toStrictEqual({ foodId: 'aceite', name: 'Aceite', grams: 100, kcalPer100: 884,
      measure: 'ml' })
    expect(entryData(bread, switchMode(startAmount(bread), 'grams'))).not.toHaveProperty('units')
    expect(entryData(oil, setAmountText(startAmount(oil), '0'))).toBeUndefined()
  })

  it('a log entry is edited with its values and the unit weight it had', () => {
    const saved = entry({ foodId: 'pan', name: 'Pan de antes', grams: 50, kcalPer100: 250, units: 2, unitName: 'rodaja/rodajas' })
    const option = entryOption(saved)
    expect(option).toMatchObject({ id: 'pan', name: 'Pan de antes', kcal: 250, unitGrams: 25 })
    const amount = entryAmount(saved)
    expect(amount).toMatchObject({ mode: 'units', text: '2', grams: 50 })
    expect(stepAmount(amount, 1)).toMatchObject({ text: '2,5', grams: 62.5 })
    expect(switchMode(amount, 'grams')).toMatchObject({ text: '50', grams: 50 })
  })

  it('an entry logged by grams has only grams', () => {
    const saved = entry({ grams: 123.456 })
    expect(entryOption(saved).unitGrams).toBeUndefined()
    expect(entryAmount(saved)).toEqual({ mode: 'grams', text: '123,46', grams: 123.456 })
    expect(entryData(entryOption(saved), entryAmount(saved))?.grams).toBe(123.456)
  })
})

it('the origin note of the foods from the table; custom ones have none', () => {
  const base = 'Es un valor promedio: cambia según la receta y el tamaño. Si sabés el peso, usá gramos.'
  expect(originNote('direct', 'g')).toBe(base)
  expect(originNote('similar', 'g')).toBe(`${base} No hay datos de este alimento: usamos los de uno parecido.`)
  expect(originNote('recipe', 'g')).toBe(`${base} Calculado con una receta casera.`)
  expect(originNote('direct', 'ml')).toBe('Es un valor promedio: cambia según la receta y el tamaño. Si sabés cuánto es, usá mililitros.')
  expect(originNote(undefined, 'g')).toBeUndefined()
})
