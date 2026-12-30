import { describe, expect, test } from 'vitest'
import { addPath, amountPath, barcodePath, customFoodPath, dayPath, entryPath, readDayMeal, readTarget, targetAddPath, targetAmountPath, targetCustomPath } from './foodPaths'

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
  expect(barcodePath(TODAY, 'dinner')).toBe('/comida/codigo?dia=2026-03-10&comida=cena')
})

test('lee dia y comida', () => {
  expect(read('dia=2026-03-09&comida=cena')).toEqual({ day: '2026-03-09', meal: 'dinner' })
  expect(read('dia=2026-03-10&comida=desayuno')).toEqual({ day: TODAY, meal: 'breakfast' })
})

test.each(['', 'comida=cena', 'dia=2026-03-09', 'dia=2026-03-11&comida=cena', 'dia=2026-02-30&comida=cena', 'dia=ayer&comida=cena',
  'dia=2026-03-09&comida=dinner', 'dia=2026-03-09&comida=postre'])('"%s" no vale', (query) => {
  expect(read(query)).toBeUndefined()
})

describe('destino en la dieta', () => {
  const target = { kind: 'diet', dietId: 'new', meal: 'lunch', optionId: 'new' } as const
  const read = (path: string) => {
    const [pathname, search] = path.split('?')
    return readTarget(pathname, new URLSearchParams(search), '2026-12-29')
  }

  test('las tres direcciones se leen como el mismo destino, sin día', () => {
    for (const path of [targetAddPath(target), targetAmountPath(target, 'arroz'), targetCustomPath(target), targetCustomPath(target, 'c1')]) {
      expect(path.startsWith('/comida/dieta/')).toBe(true)
      expect(path).not.toContain('dia=')
      expect(read(path)).toEqual(target)
    }
  })

  test('si falta algo no hay destino', () => {
    expect(read('/comida/dieta/agregar?dieta=a&comida=almuerzo')).toBeUndefined()
    expect(read('/comida/dieta/agregar?dieta=a&comida=brunch&opcion=new')).toBeUndefined()
  })

  test('fuera de la dieta sigue valiendo el día y la comida', () => {
    expect(read('/comida/agregar?dia=2026-12-29&comida=cena')).toEqual({ kind: 'entry', day: '2026-12-29', meal: 'dinner' })
  })
})
