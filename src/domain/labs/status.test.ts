import { evaluate, groupOf, sortResults, STATUS_LABEL, summarize, warningKind } from './status'
import type { LabResult } from './types'

const row = (valueText: string, refText?: string, extra: Partial<LabResult> = {}): LabResult => ({
  id: valueText + (refText ?? ''), name: 'X', sample: 'sangre', valueText, refText, ...extra,
})

test.each([
  ['90', '70 a 110', 'within'], ['70', '70 a 110', 'within'], ['110', '70 a 110', 'within'],
  ['111', '70 a 110', 'above'], ['69,9', '70 a 110', 'below'],
  ['200', 'hasta 200', 'within'], ['201', 'hasta 200', 'above'],
  ['5', 'menor de 5', 'above'], ['4,9', 'menor de 5', 'within'],
  ['60', 'desde 60', 'within'], ['59', '≥ 60', 'below'], ['60', 'mayor de 60', 'below'], ['61', '> 60', 'within'],
  // with a sign
  ['<5', '0 a 10', 'within'], ['<5', 'hasta 10', 'within'], ['<5', 'hasta 5', 'within'], ['<5', 'menor de 5', 'within'],
  ['≤5', 'menor de 5', 'compare'], ['≤5', 'hasta 5', 'within'], ['<5', '3 a 10', 'compare'], ['<5', '5 a 10', 'below'],
  ['≤5', '5 a 10', 'compare'], ['<5', 'desde 60', 'below'], ['<0,01', '0,5 a 2', 'below'], ['<5', '0 a 5', 'within'],
  ['<5', '-10 a 10', 'compare'], ['<0', '0 a 10', 'compare'], ['≤0', '0 a 10', 'within'],
  ['>200', 'hasta 200', 'above'], ['≥200', 'hasta 200', 'compare'], ['≥201', 'hasta 200', 'above'],
  ['>200', 'menor de 200', 'above'], ['≥200', 'menor de 200', 'above'], ['>90', 'desde 60', 'within'],
  ['≥60', 'desde 60', 'within'], ['≥60', 'mayor de 60', 'compare'], ['>60', 'mayor de 60', 'within'],
  ['>60', '10 a 100', 'compare'], ['<200', 'desde 60', 'compare'],
  // text and number
  ['No detectable', 'hasta 0,5', 'compare'], ['5', 'Negativo', 'compare'], ['1/80', '1/80', 'compare'],
  ['Negativo', 'NEGATIVO', 'match'], ['No  detectable', 'nodetectable', 'match'], ['Ámbar', 'ambar', 'match'],
  ['Positivo', 'Negativo', 'compare'], ['Negativo', 'Negativo.', 'compare'],
  ['100', 'Óptimo: menor de 100 · Límite: 130 a 159', 'compare'], ['90', 'Hombres 70 a 110, mujeres 60 a 100', 'compare'],
  // no reference, inverted, ambiguous
  ['90', undefined, 'no-ref'], ['90', '  ', 'no-ref'], ['Negativo', undefined, 'no-ref'],
  ['90', '110 a 70', 'compare'], ['6.500', '4000 a 10000', 'compare'], ['5000', '4.000 - 10.000', 'compare'],
])('%j con %j: %s', (value, ref, expected) => expect(evaluate(row(value, ref))).toBe(expected))

test('usa la unidad del renglón', () => {
  expect(evaluate(row('90', '70 a 110 mg/dL', { unit: 'mg/dl' }))).toBe('within')
})

test('etiquetas y grupos', () => {
  expect(STATUS_LABEL).toEqual({
    within: 'Dentro del rango', above: '↑ Por encima', below: '↓ Por debajo', compare: 'Compará vos',
    match: 'Coincide con la referencia', 'no-ref': 'Sin referencia',
  })
  expect(['within', 'above', 'below', 'compare', 'match', 'no-ref'].map((s) => groupOf(s as never)))
    .toEqual(['within', 'outside', 'outside', 'compare', 'within', 'no-ref'])
})

const results = [
  row('90', '70 a 110', { id: 'dentro' }),
  row('90', undefined, { id: 'sinref' }),
  row('90', 'Negativo', { id: 'comparar' }),
  row('120', '70 a 110', { id: 'fuera', labMark: 'H', labAlert: false }),
  row('91', '70 a 110', { id: 'alerta', labMark: 'AVISADO', labAlert: true }),
  row('60', '70 a 110', { id: 'fuera2' }),
]

test('orden: alerta, fuera, comparar, sin referencia, dentro, sin alterar la lista', () => {
  expect(sortResults(results).map((r) => r.id)).toEqual(['alerta', 'fuera', 'fuera2', 'comparar', 'sinref', 'dentro'])
  expect(results[0].id).toBe('dentro')
})

test('conteos y aviso', () => {
  expect(summarize(results)).toEqual({ outside: 2, compare: 1, noRef: 1, within: 2, hasAlert: true })
  expect(summarize([])).toEqual({ outside: 0, compare: 0, noRef: 0, within: 0, hasAlert: false })
})

test('aviso de arriba de los resultados', () => {
  expect(warningKind(results)).toBe('alert')
  expect(warningKind([results[3]])).toBe('review')
  expect(warningKind([results[2]])).toBe('review')
  expect(warningKind([results[0], results[1]])).toBeNull()
})
