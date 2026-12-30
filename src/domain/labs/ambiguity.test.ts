import { describe, expect, test } from 'vitest'
import { rowAmbiguity } from './ambiguity'

describe('rowAmbiguity: por qué número se pregunta', () => {
  test('por el valor, y vale también para la referencia', () => {
    const found = rowAmbiguity({ valueText: '6.500', refText: '4.000 - 10.000' })!
    expect(found).toMatchObject({ token: '6.500', both: true })
    expect(found.values).toEqual([6500, 6.5])
  })

  test('sin signo', () => expect(rowAmbiguity({ valueText: '< 6.500' })).toMatchObject({ token: '6.500', both: false }))

  test('por un límite, si el valor no tiene dudas', () => {
    const found = rowAmbiguity({ valueText: '90', refText: 'hasta 1.500' })!
    expect(found).toMatchObject({ token: '1.500', both: false })
    expect(found.values).toEqual([1500, 1.5])
  })
})
