import { eanId, offCode, offId, readBarcode } from './barcode'

const product = (code: string) => ({ kind: 'product', code })

describe('código de barras', () => {
  test.each([
    ['7790000000010', '7790000000010'],
    [' 779 0000000010 ', '7790000000010'],
    ['012345678905', '0012345678905'], // UPC-A: se completa con un 0
    ['0012345678905', '0012345678905'],
    ['96385074', '96385074'],
  ])('una sola forma: %j', (input, code) => expect(readBarcode(input)).toEqual(product(code)))

  test.each(['2000000000015', '20000004', '212345678909', '0212345678909'])(
    'código del comercio: %s', (input) => expect(readBarcode(input)).toEqual({ kind: 'store' }))

  test.each(['7790000000011', '779000000001', '', '77900000000a0', '1234567', '77900000000105'])(
    'no válido: %j', (input) => expect(readBarcode(input)).toEqual({ kind: 'invalid' }))

  it('ids de alimento', () => {
    expect(eanId('96385074')).toBe('ean:96385074')
    expect(offId('96385074')).toBe('off:96385074')
    expect(offCode('off:96385074')).toBe('96385074')
    expect(offCode('arroz')).toBeUndefined()
    expect(offCode('ean:96385074')).toBeUndefined()
  })
})
