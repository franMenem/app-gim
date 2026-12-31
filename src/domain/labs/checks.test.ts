import { checkReport, hasBlocking } from './checks'
import type { LabReport, LabResult } from './types'

const res = (id: string, valueText: string, extra: Partial<LabResult> = {}): LabResult => ({
  id, name: 'Glucosa', sample: 'sangre', valueText, unit: 'mg/dL', refText: '70 a 110', ...extra,
})
const previous = (...results: LabResult[]): LabReport => ({
  id: 'a', day: '2026-06-02', lab: 'Norte', source: 'manual', results,
  createdAt: '2026-06-02T10:00:00.000Z', updatedAt: '2026-06-02T10:00:00.000Z',
})
const check = (results: LabResult[], reports: LabReport[] = [], day = '2026-12-14') =>
  checkReport({ day, results }, { today: '2026-12-30', reports })
const codes = (r: LabResult, reports: LabReport[] = []) => check([r], reports).map((i) => i.code)

test('a correctly entered row raises nothing', () => {
  expect(check([res('1', '90')], [previous(res('p', '95'))])).toEqual([])
})

test.each([
  ['1100', '70 a 110', true], ['1099', '70 a 110', false], ['7', '70 a 110', true], ['7,1', '70 a 110', false],
  ['0', '70 a 110', true], ['>2000', 'hasta 200', true], ['<1', '70 a 110', true], ['<2000', 'hasta 200', false],
  ['>1', '70 a 110', false], ['100', '0 a 5', true], ['0', '0 a 5', false], ['50', 'Negativo', false],
])('value %s with %s far from the range: %s', (value, refText, warns) => {
  expect(codes(res('1', value, { refText })).includes('far-from-range')).toBe(warns)
})

test.each([
  ['1000', '100', true], ['10', '100', true], ['999', '100', false], ['11', '100', false],
  ['1,1', '0,11', true], ['0', '100', false], ['100', '0', false],
])('%s against the previous %s: %s', (value, before, warns) => {
  const found = codes(res('1', value, { refText: undefined }), [previous(res('p', before))])
  expect(found.includes('big-change')).toBe(warns)
})

test('the big change requires the same unit', () => {
  expect(codes(res('1', '90'), [previous(res('p', '5', { unit: 'mmol/L' }))])).toEqual([])
})

test('the unit the previous one had is missing', () => {
  expect(codes(res('1', '90', { unit: undefined }), [previous(res('p', '95'))])).toContain('missing-unit')
  expect(codes(res('1', '90', { unit: undefined }), [previous(res('p', '95', { unit: undefined }))])).toEqual([])
  expect(codes(res('1', '90', { unit: undefined }))).toEqual([])
})

test.each([
  ['90', '70 a 110', true], ['90', undefined, true], ['150', '70 a 110', false], ['90', 'Hombres 70 a 110', false],
])('lab flag with %s and %j: %s', (value, refText, warns) => {
  expect(codes(res('1', value, { refText, labMark: 'H', labAlert: false })).includes('review-lab-mark')).toBe(warns)
})

test('a flag on a value that matches the reference also warns', () => {
  expect(codes(res('1', 'Negativo', { refText: 'negativo', labMark: '*', labAlert: false }))).toContain('review-lab-mark')
})

test('repeated rows: same name, sample and unit', () => {
  const issues = check([res('1', '90'), res('2', '91', { name: ' GLUCOSA', unit: 'mg/dl' })])
  expect(issues).toEqual([{ code: 'duplicate-row', level: 'warn', rowId: '2' }])
  expect(check([res('1', '90'), res('2', '91', { sample: 'orina' })])).toEqual([])
  expect(check([res('1', '90'), res('2', '5', { unit: 'mmol/L', refText: undefined })])).toEqual([])
})

test.each([
  ['ambiguous-number', res('1', '6.500', { refText: undefined })],
  ['ambiguous-number', res('1', '90', { refText: 'hasta 1.000' })],
  ['missing-alert', res('1', '150', { labMark: 'H' })],
  ['inverted-limits', res('1', '90', { refText: '110 a 70' })],
  ['missing-name', res('1', '90', { name: '  ' })],
])('blocks %s', (code, row) => {
  const issues = check([row])
  expect(issues).toContainEqual({ code, level: 'block', rowId: '1' })
  expect(hasBlocking(issues)).toBe(true)
})

test('a row without a value is not checked', () => {
  expect(check([res('1', '  ', { name: '', refText: '110 a 70', labMark: 'H' }), res('2', '')])).toEqual([])
})

test('a future or missing date blocks, with no row; today does not', () => {
  expect(check([], [], '2026-12-31')).toEqual([{ code: 'future-date', level: 'block' }])
  expect(check([], [], '')).toEqual([{ code: 'missing-date', level: 'block' }])
  expect(check([], [], '2026-12-30')).toEqual([])
})

test('warning does not block', () => {
  expect(hasBlocking(check([res('1', '1100')]))).toBe(false)
})

test('when editing it is not compared with itself or with later ones', () => {
  const self = previous(res('p', '5000'))
  const issues = checkReport(
    { id: 'a', day: self.day, createdAt: self.createdAt, results: [res('1', '90')] },
    { today: '2026-12-30', reports: [self] },
  )
  expect(issues).toEqual([])
})
