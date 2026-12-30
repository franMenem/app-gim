import { describe, expect, test } from 'vitest'
import { checkReport } from './checks'
import { compareResult } from './compare'
import type { LabReport, LabResult, LabSample } from './types'
import { canonicalName, convertUnit, labCompare } from './units'

const convert = (name: string, value: number, from: string, to: string, sample: LabSample = 'sangre') =>
  convertUnit({ name, sample, value, from, to })
const value = (...args: Parameters<typeof convert>) => convert(...args)?.value

/** Calculados a mano con los factores del diseño. */
describe('cada factor, ida y vuelta', () => {
  test.each([
    ['Glucosa', 100, 'mg/dL', 5.551, 'mmol/L'],
    ['Colesterol total', 200, 'mg/dL', 5.172, 'mmol/L'],
    ['HDL', 50, 'mg/dL', 1.293, 'mmol/L'],
    ['LDL', 130, 'mg/dL', 3.3618, 'mmol/L'],
    ['Triglicéridos', 150, 'mg/dL', 1.6935, 'mmol/L'],
    ['Creatinina', 1.2, 'mg/dL', 106.08, 'µmol/L'],
    ['Urea', 40, 'mg/dL', 6.66, 'mmol/L'],
    ['Ácido úrico', 5, 'mg/dL', 297.4, 'µmol/L'],
    ['Hemoglobina', 14.8, 'g/dL', 148, 'g/L'],
    ['Leucocitos', 6500, '/mm³', 6.5, '10⁹/L'],
    ['Plaquetas', 250000, '/µL', 250, '10³/µL'],
    ['Ferritina', 22, 'ng/mL', 22, 'µg/L'],
    ['Hierro', 100, 'µg/dL', 17.91, 'µmol/L'],
    ['25-OH vitamina D', 28.04, 'ng/mL', 69.98784, 'nmol/L'],
    ['Vitamina B12', 400, 'pg/mL', 295.2, 'pmol/L'],
    ['TSH', 2.1, 'µUI/mL', 2.1, 'mUI/L'],
    ['HbA1c', 47.5, 'mmol/mol', 6.4973, '%'],
    // g/L y mg/L, que no son la unidad de siempre
    ['Glucosa', 1, 'g/L', 100, 'mg/dL'],
    ['Glucosa', 1, 'g/L', 5.551, 'mmol/L'],
    ['Urea', 0.4, 'g/L', 6.66, 'mmol/L'],
    ['Creatinina', 10, 'mg/L', 1, 'mg/dL'],
    ['Ácido úrico', 50, 'mg/L', 297.4, 'µmol/L'],
  ])('%s: %s %s son %s %s', (name, a, from, b, to) => {
    expect(value(name, a, from, to)).toBeCloseTo(b, 3)
    expect(value(name, b, to, from)).toBeCloseTo(a, 3)
  })

  test('HbA1c: 6,5 % son unos 47,5 mmol/mol, no 71', () => {
    const result = value('Hemoglobina glicosilada', 6.5, '%', 'mmol/mol')!
    expect(result).toBeCloseTo(47.5, 1)
    expect(result).not.toBeCloseTo(71, 0)
  })
})

describe('escrituras aceptadas', () => {
  test.each([
    ['Glucosa', ['mg/dL', 'mg%', 'mg/100 mL', 'MG/DL', 'mg / dl'], 'mmol/L', 100, 5.551],
    ['Creatinina', ['mg/dL', 'mg%', 'mg/100 mL'], 'umol/L', 1, 88.4],
    ['Hemoglobina', ['g/dL', 'g%', 'g/100 mL'], 'g/L', 1, 10],
    ['Leucocitos', ['/mm³', '/mm3', '/µL', '/uL'], '10³/µL', 1000, 1],
    ['Plaquetas', ['10³/µL', '10^3/µL', '10e3/µL', 'x10³/mm³', 'mil/mm³', 'miles/mm³', 'K/µL', '10⁹/L', 'G/L', '10^9/L', '10e9/L', 'x10⁹/L', 'x10^3/µL', 'x10³/µL'], '/mm³', 1, 1000],
    ['Ferritina', ['ng/mL', 'µg/L', 'mcg/L', 'ug/L'], 'ng/mL', 1, 1],
    ['Hierro', ['µg/dL', 'µg%', 'mcg/dL'], 'µmol/L', 100, 17.91],
    ['TSH', ['µUI/mL', 'uIU/mL', 'µU/mL', 'uU/mL', 'mcU/mL', 'mUI/L', 'mU/L', 'mIU/L'], 'mUI/L', 1, 1],
    ['Vitamina B12', ['pg/mL', 'ng/L'], 'pmol/L', 100, 73.8],
    ['Glucosa', ['mmol/l'], 'mg/dL', 5.551, 100],
  ])('%s en %j', (name, units, to, from, expected) => {
    for (const unit of units) expect(value(name, from, unit, to), unit).toBeCloseTo(expected, 3)
  })
})

describe('nombres', () => {
  test.each([
    ['Glucosa', 'Glucemia', 'glucemia en ayunas', 'GLUCEMIA-EN-AYUNAS'],
    ['Colesterol total', 'Colesterolemia'],
    ['Colesterol HDL', 'HDL colesterol', 'C-HDL', 'HDL', 'c hdl'],
    ['Colesterol LDL', 'LDL colesterol', 'C-LDL', 'LDL'],
    ['Triglicéridos', 'Trigliceridemia', 'trigliceridos'],
    ['Urea', 'Uremia'],
    ['Creatinina', 'Creatininemia'],
    ['Ácido úrico', 'Uricemia', 'acido urico'],
    ['Leucocitos', 'Glóbulos blancos', 'Recuento de leucocitos', 'Recuento de glóbulos blancos'],
    ['Plaquetas', 'Recuento de plaquetas'],
    ['Ferritina', 'Ferritinemia'],
    ['Hierro', 'Hierro sérico', 'Ferremia', 'Sideremia'],
    ['25-hidroxivitamina D', '25-OH vitamina D', '25 OH Vitamina D', 'Vitamina D (25-OH)'],
    ['Vitamina B12', 'Cobalamina'],
    ['TSH', 'Tirotrofina', 'TSH ultrasensible'],
    ['HbA1c', 'Hemoglobina glicosilada', 'Hemoglobina glicada', 'Hemoglobina A1c'],
  ])('%s y sus equivalentes', (...names) => {
    const keys = new Set(names.map((name) => canonicalName(name, 'sangre')))
    expect([...keys]).toEqual([canonicalName(names[0], 'sangre')])
    expect(canonicalName(names[0], 'sangre')).not.toBe(names[0])
  })

  test('solo en sangre y con el nombre completo', () => {
    expect(canonicalName('Glucemia', 'orina')).toBe('Glucemia')
    expect(value('Glucosa', 100, 'mg/dL', 'mmol/L', 'orina')).toBeUndefined()
    expect(value('Glucosa', 100, 'mg/dL', 'mmol/L', 'otra')).toBeUndefined()
    for (const name of ['Colesterol', 'Vitamina D', 'TG', 'Hb', 'GB', 'BUN', 'Glucosa postprandial', 'Hemoglobina corpuscular media']) {
      expect(canonicalName(name, 'sangre'), name).toBe(name)
    }
  })
})

test.each([
  ['BUN', 'mg/dL', 'mmol/L'],
  ['Colesterol', 'mg/dL', 'mmol/L'],
  ['Vitamina D', 'ng/mL', 'nmol/L'],
  ['Insulina', 'µUI/mL', 'pmol/L'],
  ['Lipoproteína (a)', 'mg/dL', 'nmol/L'],
  ['Glucosa', 'G/L', 'mg/dL'],
  ['Glucosa', 'mg/dL', 'µmol/L'],
  ['Leucocitos', 'g/L', '/mm³'],
  ['Leucocitos', 'mill/mm³', '/mm³'],
  ['Leucocitos', '%', '/mm³'],
  ['TSH', 'UI/mL', 'mUI/L'],
  ['TSH', 'mUI/mL', 'mUI/L'],
  ['TSH', 'MUI/L', 'mUI/L'],
  ['Hemoglobina', '%', 'g/dL'],
  ['Glucosa', '', 'mg/dL'],
])('%s no convierte %s a %s', (name, from, to) => {
  expect(convert(name, 1, from, to)).toBeNull()
  expect(convert(name, 1, to, from)).toBeNull()
})

describe('decimales: los que sostiene el valor de origen', () => {
  const rounded = (name: string, text: string, from: string, to: string) => {
    const decimals = text.split('.')[1]?.length ?? 0
    const result = convertUnit({ name, sample: 'sangre', value: Number(text), decimals, from, to })!
    return result.value.toFixed(result.decimals)
  }
  test.each([
    ['25-OH vitamina D', '70', 'nmol/L', 'ng/mL', '28'],
    ['Glucosa', '100', 'mg/dL', 'mmol/L', '5.6'],
    ['Glucosa', '5.5', 'mmol/L', 'mg/dL', '99'],
    ['Creatinina', '88', 'µmol/L', 'mg/dL', '1.00'],
    ['Hemoglobina', '14.8', 'g/dL', 'g/L', '148'],
    ['Leucocitos', '6500', '/mm³', '10³/µL', '6.50'],
    ['Leucocitos', '6.5', '10³/µL', '/mm³', '6500'],
    ['HbA1c', '6.5', '%', 'mmol/mol', '48'],
    ['Ferritina', '12.34', 'ng/mL', 'µg/L', '12.34'],
  ])('%s %s %s en %s: %s', (name, text, from, to, expected) => {
    expect(rounded(name, text, from, to)).toBe(expected)
  })
})

describe('conectado a la comparación', () => {
  const row = (name: string, valueText: string, unit: string, extra: Partial<LabResult> = {}): LabResult =>
    ({ id: `${name}${unit}`, name, sample: 'sangre', valueText, unit, ...extra })
  const report = (day: string, results: LabResult[], lab = 'Norte'): LabReport =>
    ({ id: day, day, lab, source: 'manual', results, createdAt: day, updatedAt: day })

  test('convierte el anterior a la unidad actual y saca la diferencia con los decimales más gruesos', () => {
    const previous = report('2026-06-02', [row('Glucemia', '100', 'mg/dL')])
    const now = report('2026-12-14', [row('Glucosa', '5,55', 'mmol/L')])
    const found = compareResult(now, now.results[0], [previous], labCompare)!
    expect(found.converted).toMatchObject({ unit: 'mmol/L', decimals: 1 })
    expect(found.difference?.text).toBe('0,0')
  })

  test('con otro laboratorio convierte y no saca diferencia', () => {
    const previous = report('2026-08-20', [row('25-OH vitamina D', '70', 'nmol/L')], 'Sur')
    const now = report('2026-12-14', [row('Vitamina D (25-OH)', '25', 'ng/mL')])
    const found = compareResult(now, now.results[0], [previous], labCompare)!
    expect(found.converted?.value).toBeCloseTo(28.04, 2)
    expect(found.difference).toBeUndefined()
  })

  test('los controles usan los equivalentes y la conversión', () => {
    const previous = report('2026-06-02', [row('Glucemia', '100', 'mg/dL'), row('Ferritina', '41', 'ng/mL')])
    const draft = report('2026-12-14', [
      row('Glucosa', '105', 'mmol/L'),
      row('Ferritinemia', '40', ''),
      row('Uremia', '30', 'mg/dL'),
      row('Urea', '30', 'mg/dL'),
    ])
    const codes = checkReport(draft, { today: '2026-12-30', reports: [previous], compare: labCompare }).map((i) => i.code)
    expect(codes).toEqual(['cambio-grande', 'falta-unidad', 'renglon-repetido'])
  })
})
