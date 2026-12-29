import { expect, test } from 'vitest'
import { addPath, amountPath, customFoodPath, dayPath, entryPath, readDayMeal } from './foodPaths'

const TODAY = '2026-03-10'
const read = (query: string) => readDayMeal(new URLSearchParams(query), TODAY)

test('el día lleva dia solo si no es hoy; las demás, siempre dia y comida', () => {
  expect(dayPath(TODAY, TODAY)).toBe('/comida')
  expect(dayPath('2026-03-09', TODAY)).toBe('/comida?dia=2026-03-09')
  expect(addPath(TODAY, 'breakfast')).toBe('/comida/agregar?dia=2026-03-10&comida=desayuno')
  expect(addPath(TODAY, 'lunch')).toBe('/comida/agregar?dia=2026-03-10&comida=almuerzo')
  expect(amountPath(TODAY, 'snack', 'pan francés')).toBe('/comida/cantidad?dia=2026-03-10&comida=merienda&alimento=pan+franc%C3%A9s')
  expect(customFoodPath(TODAY, 'dinner')).toBe('/comida/alimento?dia=2026-03-10&comida=cena')
  expect(customFoodPath(TODAY, 'dinner', 'x1')).toBe('/comida/alimento/x1?dia=2026-03-10&comida=cena')
  expect(entryPath('x1')).toBe('/comida/anotado/x1')
})

test('lee dia y comida', () => {
  expect(read('dia=2026-03-09&comida=cena')).toEqual({ day: '2026-03-09', meal: 'dinner' })
  expect(read('dia=2026-03-10&comida=desayuno')).toEqual({ day: TODAY, meal: 'breakfast' })
})

test.each(['', 'comida=cena', 'dia=2026-03-09', 'dia=2026-03-11&comida=cena', 'dia=2026-02-30&comida=cena', 'dia=ayer&comida=cena',
  'dia=2026-03-09&comida=dinner', 'dia=2026-03-09&comida=postre'])('"%s" no vale', (query) => {
  expect(read(query)).toBeUndefined()
})
