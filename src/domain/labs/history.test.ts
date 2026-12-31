import { describe, expect, test } from 'vitest'
import { measurements } from './history'
import type { LabReport, LabResult } from './types'

const row = (name: string, valueText: string, extra: Partial<LabResult> = {}): LabResult =>
  ({ id: `${name} ${valueText}`, name, sample: 'sangre', valueText, ...extra })
const report = (day: string, results: LabResult[], lab?: string): LabReport =>
  ({ id: day, day, ...(lab ? { lab } : {}), source: 'manual', results, createdAt: day, updatedAt: day })
const ofFirst = (current: LabReport, ...others: LabReport[]) => measurements([...others, current], current.results[0])

describe('the measurements of a result', () => {
  test('all of them, from oldest to newest, with their equivalents and without other samples', () => {
    const current = report('2026-08-20', [row('Glucosa', '100', { unit: 'mg/dL' })])
    const found = ofFirst(
      current,
      report('2026-12-14', [row('Glucemia', '5,5', { unit: 'mmol/L' })]),
      report('2026-06-02', [row('Glucosa', '1', { sample: 'orina' }), row('Urea', '30')]),
      report('2026-01-10', [row('Glucemia en ayunas', '90', { unit: 'mg/dL' })]),
    )
    expect(found.map((m) => m.report.day)).toEqual(['2026-01-10', '2026-08-20', '2026-12-14'])
    expect(found[0].point).toEqual({ value: 90, decimals: 0 })
    expect(found[0].converted).toBeUndefined()
    // in the unit of the result that was opened, and marked as calculated
    expect(found[2].point!.value).toBeCloseTo(99.08, 2)
    expect(found[2].converted).toMatchObject({ unit: 'mg/dL', decimals: 0 })
  })

  test('no point: a sign, text, another unit that does not convert, and no unit', () => {
    const current = report('2026-12-14', [row('Ferritina', '22', { unit: 'ng/mL' })])
    const found = ofFirst(
      current,
      report('2026-01-01', [row('Ferritina', '<5', { unit: 'ng/mL' })]),
      report('2026-02-01', [row('Ferritina', 'trazas')]),
      report('2026-03-01', [row('Ferritina', '3', { unit: 'mg/dL' })]),
      report('2026-04-01', [row('Ferritina', '30')]),
    )
    expect(found.map((m) => !!m.point)).toEqual([false, false, false, false, true])
    expect(found.every((m) => !m.repeated)).toBe(true)
  })

  test('repeated in a report: the one with the same unit; if there is not exactly one, none', () => {
    const current = report('2026-12-14', [row('Glucosa', '100', { unit: 'mg/dL' }), row('Glucosa', '5,6', { unit: 'mmol/L' })])
    expect(ofFirst(current).map((m) => !!m.point)).toEqual([true, false])
    const twice = report('2026-12-14', [row('Glucosa', '100', { unit: 'mg/dL' }), row('Glucemia', '110', { unit: 'mg/dL' })])
    expect(ofFirst(twice).map((m) => [!!m.point, m.repeated])).toEqual([[false, true], [false, true]])
    // two in other units: one is not picked at random either
    const other = report('2026-06-02', [row('Glucosa', '5', { unit: 'mmol/L' }), row('Glucosa', '1', { unit: 'g/L' })])
    const found = ofFirst(report('2026-12-14', [row('Glucosa', '100', { unit: 'mg/dL' })]), other)
    expect(found.map((m) => !!m.point)).toEqual([false, false, true])
  })
})
