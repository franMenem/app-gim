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

test('un renglón bien cargado no dispara nada', () => {
  expect(check([res('1', '90')], [previous(res('p', '95'))])).toEqual([])
})

test.each([
  ['1100', '70 a 110', true], ['1099', '70 a 110', false], ['7', '70 a 110', true], ['7,1', '70 a 110', false],
  ['0', '70 a 110', true], ['>2000', 'hasta 200', true], ['<1', '70 a 110', true], ['<2000', 'hasta 200', false],
  ['>1', '70 a 110', false], ['100', '0 a 5', true], ['0', '0 a 5', false], ['50', 'Negativo', false],
])('valor %s con %s lejos del rango: %s', (value, refText, warns) => {
  expect(codes(res('1', value, { refText })).includes('valor-lejos-del-rango')).toBe(warns)
})

test.each([
  ['1000', '100', true], ['10', '100', true], ['999', '100', false], ['11', '100', false],
  ['1,1', '0,11', true], ['0', '100', false], ['100', '0', false],
])('%s contra el anterior %s: %s', (value, before, warns) => {
  const found = codes(res('1', value, { refText: undefined }), [previous(res('p', before))])
  expect(found.includes('cambio-grande')).toBe(warns)
})

test('el cambio grande exige la misma unidad', () => {
  expect(codes(res('1', '90'), [previous(res('p', '5', { unit: 'mmol/L' }))])).toEqual([])
})

test('falta la unidad que tenía el anterior', () => {
  expect(codes(res('1', '90', { unit: undefined }), [previous(res('p', '95'))])).toContain('falta-unidad')
  expect(codes(res('1', '90', { unit: undefined }), [previous(res('p', '95', { unit: undefined }))])).toEqual([])
  expect(codes(res('1', '90', { unit: undefined }))).toEqual([])
})

test.each([
  ['90', '70 a 110', true], ['90', undefined, true], ['150', '70 a 110', false], ['90', 'Hombres 70 a 110', false],
])('marca del laboratorio con %s y %j: %s', (value, refText, warns) => {
  expect(codes(res('1', value, { refText, labMark: 'H', labAlert: false })).includes('marca-revisar')).toBe(warns)
})

test('marca sobre un valor que coincide con la referencia también avisa', () => {
  expect(codes(res('1', 'Negativo', { refText: 'negativo', labMark: '*', labAlert: false }))).toContain('marca-revisar')
})

test('renglones repetidos: mismo nombre, muestra y unidad', () => {
  const issues = check([res('1', '90'), res('2', '91', { name: ' GLUCOSA', unit: 'mg/dl' })])
  expect(issues).toEqual([{ code: 'renglon-repetido', level: 'warn', rowId: '2' }])
  expect(check([res('1', '90'), res('2', '91', { sample: 'orina' })])).toEqual([])
  expect(check([res('1', '90'), res('2', '5', { unit: 'mmol/L', refText: undefined })])).toEqual([])
})

test.each([
  ['numero-ambiguo', res('1', '6.500', { refText: undefined })],
  ['numero-ambiguo', res('1', '90', { refText: 'hasta 1.000' })],
  ['falta-alerta', res('1', '150', { labMark: 'H' })],
  ['limites-invertidos', res('1', '90', { refText: '110 a 70' })],
  ['sin-nombre', res('1', '90', { name: '  ' })],
])('bloquea %s', (code, row) => {
  const issues = check([row])
  expect(issues).toContainEqual({ code, level: 'block', rowId: '1' })
  expect(hasBlocking(issues)).toBe(true)
})

test('un renglón sin valor no se controla', () => {
  expect(check([res('1', '  ', { name: '', refText: '110 a 70', labMark: 'H' }), res('2', '')])).toEqual([])
})

test('fecha futura o sin fecha bloquea, sin renglón; hoy no', () => {
  expect(check([], [], '2026-12-31')).toEqual([{ code: 'fecha-futura', level: 'block' }])
  expect(check([], [], '')).toEqual([{ code: 'falta-fecha', level: 'block' }])
  expect(check([], [], '2026-12-30')).toEqual([])
})

test('avisar no bloquea', () => {
  expect(hasBlocking(check([res('1', '1100')]))).toBe(false)
})

test('al editar no se compara consigo mismo ni con lo posterior', () => {
  const self = previous(res('p', '5000'))
  const issues = checkReport(
    { id: 'a', day: self.day, createdAt: self.createdAt, results: [res('1', '90')] },
    { today: '2026-12-30', reports: [self] },
  )
  expect(issues).toEqual([])
})
