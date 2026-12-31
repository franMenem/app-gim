import { describe, expect, test } from 'vitest'
import { rowAmbiguity } from './ambiguity'

describe('rowAmbiguity: which number is asked about', () => {
  test('about the value, and it also applies to the reference', () => {
    const found = rowAmbiguity({ valueText: '6.500', refText: '4.000 - 10.000' })!
    expect(found).toMatchObject({ token: '6.500', both: true })
    expect(found.values).toEqual([6500, 6.5])
  })

  test('without the sign', () => expect(rowAmbiguity({ valueText: '< 6.500' })).toMatchObject({ token: '6.500', both: false }))

  test('about a limit, if the value is unambiguous', () => {
    const found = rowAmbiguity({ valueText: '90', refText: 'hasta 1.500' })!
    expect(found).toMatchObject({ token: '1.500', both: false })
    expect(found.values).toEqual([1500, 1.5])
  })
})
