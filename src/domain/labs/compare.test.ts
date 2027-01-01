import { labCompare } from './units'
import { questions } from './questions'
import { compareResult, findPrevious } from './compare'
import type { LabReport, LabResult } from './types'

const res = (valueText: string, extra: Partial<LabResult> = {}): LabResult => ({
  id: 'r' + valueText, name: 'Glucosa', sample: 'sangre', valueText, unit: 'mg/dL', refText: '70 a 110', ...extra,
})
const report = (id: string, day: string, results: LabResult[], extra: Partial<LabReport> = {}): LabReport => ({
  id, day, lab: 'Laboratorio Norte', source: 'manual', results,
  createdAt: `${day}T10:00:00.000Z`, updatedAt: `${day}T10:00:00.000Z`, ...extra,
})
const compare = (now: LabReport, ...others: LabReport[]) => compareResult(now, now.results[0], [now, ...others])

const old = (value: string, extra: Partial<LabResult> = {}, rep: Partial<LabReport> = {}) =>
  report('a', '2026-06-02', [res(value, extra)], rep)
const now = (value: string, extra: Partial<LabResult> = {}, rep: Partial<LabReport> = {}) =>
  report('b', '2026-12-14', [res(value, extra)], rep)

test('with no previous one it is null', () => {
  expect(compare(now('90'))).toBeNull()
  expect(compare(now('90'), report('a', '2027-01-01', [res('80')]))).toBeNull()
  expect(compare(now('90'), old('80', { sample: 'orina' }))).toBeNull()
  expect(compare(now('90'), old('80', { name: 'Urea' }))).toBeNull()
})

test('same lab and unit: difference, day and change of group', () => {
  expect(compare(now('212', { refText: 'hasta 200' }), old('195', { refText: 'hasta 200' }))).toMatchObject({
    reportId: 'a', day: '2026-06-02', sameLab: true, mayDiffer: false,
    difference: { value: 17, decimals: 0, text: '+17' }, status: 'within', previousGroup: 'within',
  })
  expect(compare(now('90'), old('80'))?.previousGroup).toBeUndefined()
})

test.each([
  ['195,3', '195,1', 0.2, '+0,2'], ['0,3', '0,1', 0.2, '+0,2'], ['1,10', '1,3', -0.2, '−0,20'],
  ['100', '100,0', 0, '0,0'], ['22', '41', -19, '−19'], ['12500', '11000', 1500, '+1.500'], ['-2,5', '1', -3.5, '−3,5'],
])('difference %s minus %s', (a, b, value, text) => {
  expect(compare(now(a), old(b))?.difference).toMatchObject({ value, text })
})

test('the name and the lab ignore case, accents and spaces', () => {
  const result = compare(
    now('90', { name: 'Ácido úrico' }, { lab: 'LABORATORIO  NORTE' }),
    old('80', { name: 'acidourico' }, { lab: 'laboratorionorte' }),
  )
  expect(result).toMatchObject({ sameLab: true, difference: { value: 10 } })
})

test.each([
  ['Laboratorio Sur', 'Laboratorio Norte'], [undefined, 'Laboratorio Norte'], ['Laboratorio Norte', ''],
  [undefined, undefined], ['  ', '  '],
])('labs %j and %j: both are shown, with no difference', (a, b) => {
  const result = compare(now('120', {}, { lab: a }), old('90', {}, { lab: b }))
  expect(result).toMatchObject({ sameLab: false, mayDiffer: true })
  expect(result?.difference).toBeUndefined()
  expect(result?.previousGroup).toBeUndefined()
  expect(result?.result.refText).toBe('70 a 110')
})

test.each([
  ['mg/dl', 'mg/dL', true], ['µg/dL', 'mcg/dl', true], ['/mm3', '/mm³', true], ['IU/L', 'UI/L', true],
  [undefined, undefined, true], ['', undefined, true],
  ['G/L', 'g/L', false], ['MUI/L', 'mUI/L', false], ['mmol/L', 'mg/dL', false], [undefined, 'mg/dL', false], ['mg/dL', undefined, false],
])('units %j and %j: there is a difference %s', (a, b, has) => {
  expect(compare(now('90', { unit: a }), old('80', { unit: b }))?.difference !== undefined).toBe(has)
})

test.each([['<5', '4'], ['4', '<5'], ['Negativo', '4'], ['4', 'Negativo'], ['6.500', '6000'], ['6000', '6.500']])(
  'with a sign, text or ambiguity (%s and %s) there is no difference', (a, b) => {
    const result = compare(now(a), old(b))
    expect(result).not.toBeNull()
    expect(result?.difference).toBeUndefined()
  })

test('the previous one is the closest earlier one that has it', () => {
  const reports = [
    report('viejo', '2025-01-01', [res('70')]),
    report('cercano', '2026-06-01', [res('80')]),
    report('sin', '2026-09-01', [res('1', { name: 'Urea' })]),
    report('vacio', '2026-10-01', [res('')]),
    report('futuro', '2027-01-01', [res('99')]),
  ]
  expect(compare(now('90'), ...reports)?.reportId).toBe('cercano')
})

test('same draw day: the date it was entered decides', () => {
  const first = report('a', '2026-12-14', [res('80')], { createdAt: '2026-12-15T08:00:00.000Z' })
  const second = report('c', '2026-12-14', [res('85')], { createdAt: '2026-12-15T09:00:00.000Z' })
  const current = report('b', '2026-12-14', [res('90')], { createdAt: '2026-12-15T10:00:00.000Z' })
  expect(compare(current, second, first)?.reportId).toBe('c')
  expect(compare(second, current, first)?.reportId).toBe('a')
  expect(compare(first, current, second)).toBeNull()
})

test('an entry without an entry date yet goes after the ones from the same day', () => {
  expect(findPrevious({ day: '2026-06-02' }, res('90'), [res('90')], [old('80')])?.report.id).toBe('a')
})

describe('repeated results', () => {
  const pct = res('60', { id: 'pct', name: 'Neutrófilos', unit: '%' })
  const abs = res('4000', { id: 'abs', name: 'Neutrófilos', unit: '/mm³' })
  const current = report('b', '2026-12-14', [pct, abs])

  test('looks for the one with the same unit', () => {
    const previous = report('a', '2026-06-02', [{ ...abs, valueText: '3000' }, { ...pct, valueText: '55' }])
    expect(compareResult(current, pct, [previous])?.result.valueText).toBe('55')
    expect(compareResult(current, abs, [previous])?.difference?.value).toBe(1000)
  })

  test('if there is not exactly one, it neither compares nor goes further back', () => {
    const older = report('viejo', '2025-01-01', [pct])
    const twice = report('a', '2026-06-02', [pct, { ...pct, id: 'pct2' }])
    expect(compareResult(current, pct, [older, twice])).toBeNull()
    const onlyAbs = report('a', '2026-06-02', [abs])
    expect(compareResult(current, pct, [older, onlyAbs])).toBeNull()
  })

  test('repeated with the same unit in the current one: not compared', () => {
    const doubled = report('b', '2026-12-14', [pct, { ...pct, id: 'pct2' }])
    expect(compareResult(doubled, pct, [report('a', '2026-06-02', [pct])])).toBeNull()
  })

  test('repeated only in the previous one, with a matching unit', () => {
    const single = report('b', '2026-12-14', [pct])
    expect(compareResult(single, pct, [report('a', '2026-06-02', [abs, pct])])?.result.id).toBe('pct')
  })
})

describe('extension points', () => {
  test('equivalent names and conversion plug in without changing the rules', () => {
    const result = compareResult(now('100'), res('100'), [old('5', { name: 'Glucemia', unit: 'mmol/L' })], {
      nameKey: (name) => (name === 'Glucemia' ? 'Glucosa' : name),
      convert: ({ from, to }) => (from === 'mmol/L' && to === 'mg/dL' ? { value: 90, decimals: 0 } : null),
    })
    expect(result).toMatchObject({ converted: { value: 90, decimals: 0, unit: 'mg/dL' }, difference: { value: 10 } })
  })
})

test('with units that do not convert it does not say which group it was in before', () => {
  const at = (day: string, results: Array<[string, string, string, string]>) => ({
    id: day, day, lab: 'Norte', source: 'manual' as const, createdAt: day, updatedAt: day,
    results: results.map(([name, valueText, unit, refText]) => ({ id: name, name, sample: 'sangre' as const, valueText, unit, refText })),
  })
  const previous = at('2026-06-02', [['Neutrófilos', '4100', '/mm³', '1500 a 4000'], ['Serología', 'Positivo', '', 'Negativo'], ['PCR', '<1', 'mg/L', 'hasta 5']])
  const current = at('2026-12-14', [['Neutrófilos', '55', '%', '40 a 70'], ['Serología', 'Negativo', '', 'Negativo'], ['PCR', '9', 'mg/L', 'hasta 5']])
  const found = current.results.map((result) => compareResult(current, result, [previous])!.previousGroup)
  expect(found).toEqual([undefined, 'compare', 'within'])
  expect(questions(current, [previous]).filter((q) => q.includes('antes estaba'))).toEqual(['PCR antes estaba dentro del rango. ¿Importa el cambio?'])
})

test.each([
  ['<100', 'mg/dL', 'hasta 110', '8', 'mmol/L', '3,9 a 6,1', 'within'],
  ['No se detectó', 'mg/dL', '70 a 110', '8', 'mmol/L', '3,9 a 6,1', 'compare'],
  ['<4000', '/mm³', '1500 a 7000', '75', '%', '40 a 70', undefined],
])('previous %s %s: the previous group counts if the unit is convertible', (value, unit, ref, now, nowUnit, nowRef, group) => {
  const at = (day: string, name: string, valueText: string, u: string, refText: string) => ({
    id: day, day, lab: 'Norte', source: 'manual' as const, createdAt: day, updatedAt: day,
    results: [{ id: 'r', name, sample: 'sangre' as const, valueText, unit: u, refText }],
  })
  const name = unit === '/mm³' ? 'Neutrófilos' : 'Glucosa'
  const current = at('2026-12-14', name, now, nowUnit, nowRef)
  expect(compareResult(current, current.results[0], [at('2026-06-02', name, value, unit, ref)], labCompare)!.previousGroup).toBe(group)
})
