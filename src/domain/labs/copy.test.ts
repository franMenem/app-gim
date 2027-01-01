import { clearCopiedRanges, copyRows, prepareResults, reportsToCopyFrom, notListed } from './copy'
import type { LabReport, LabResult } from './types'

const source: LabReport = {
  id: 'a', day: '2026-06-02', lab: 'Laboratorio Norte', source: 'manual',
  createdAt: '2026-06-02T10:00:00.000Z', updatedAt: '2026-06-02T10:00:00.000Z',
  results: [
    { id: '1', name: 'Glucosa', sample: 'sangre', valueText: '90', unit: 'mg/dL', refText: '70 a 110', labMark: 'H', labAlert: false },
    { id: '2', name: 'Leucocitos', sample: 'orina', valueText: '3' },
  ],
}
const ids = () => { let n = 0; return () => `n${++n}` }

test('same lab: names, samples, units and ranges; never values or flags', () => {
  const { results, copied } = copyRows(source, 'laboratorio  NORTE', ids())
  expect(results).toStrictEqual([
    { id: 'n1', name: 'Glucosa', sample: 'sangre', valueText: '', unit: 'mg/dL', refText: '70 a 110' },
    { id: 'n2', name: 'Leucocitos', sample: 'orina', valueText: '' },
  ])
  expect(copied).toEqual({ n1: { unit: 'mg/dL', refText: '70 a 110' } })
})

test.each(['Laboratorio Sur', '', undefined])('another lab (%j): only names and samples', (lab) => {
  const { results, copied } = copyRows(source, lab, ids())
  expect(results[0]).toStrictEqual({ id: 'n1', name: 'Glucosa', sample: 'sangre', valueText: '' })
  expect(copied).toEqual({})
})

test('two without a lab name are not the same lab', () => {
  expect(copyRows({ ...source, lab: undefined }, undefined, ids()).copied).toEqual({})
})

test('uses new ids by default', () => {
  expect(copyRows(source, 'x').results[0].id).not.toBe('1')
})

test('changing the lab empties what was copied, except what was corrected by hand', () => {
  const { results, copied } = copyRows(source, 'Laboratorio Norte', ids())
  const filled: LabResult[] = [{ ...results[0], valueText: '95', refText: '60 a 100' }, results[1]]
  const { results: cleared, changed } = clearCopiedRanges(filled, copied)
  expect(cleared[0]).toStrictEqual({ id: 'n1', name: 'Glucosa', sample: 'sangre', valueText: '95', refText: '60 a 100' })
  expect(changed).toBe(1)
  expect(clearCopiedRanges(results, {}).changed).toBe(0)
})

test("offers the typed lab's reports first, and only once it is typed", () => {
  const other = { ...source, id: 'otro', lab: 'Sur', day: '2026-10-01' }
  const newer = { ...source, id: 'nuevo', day: '2026-09-01' }
  expect(reportsToCopyFrom([source, other, newer], 'laboratorio norte').map((r) => r.id)).toEqual(['nuevo', 'a', 'otro'])
  expect(reportsToCopyFrom([source], ' ')).toEqual([])
  expect(reportsToCopyFrom([source, newer], 'Norte', 'nuevo').map((r) => r.id)).toEqual(['a'])
})

test('on saving, rows without a value are dropped and counted, and empty fields are omitted', () => {
  const { results, emptyCount } = prepareResults([
    { id: '1', name: ' Glucosa ', sample: 'sangre', valueText: ' 90 ', unit: '', refText: '  ', labMark: ' ', labAlert: true },
    { id: '2', name: 'Urea', sample: 'sangre', valueText: ' ' },
    { id: '3', name: '  ', sample: 'sangre', valueText: '' },
    { id: '4', name: 'TSH', sample: 'sangre', valueText: '2', labMark: 'H', labAlert: false },
  ])
  expect(results).toStrictEqual([
    { id: '1', name: 'Glucosa', sample: 'sangre', valueText: '90' },
    { id: '4', name: 'TSH', sample: 'sangre', valueText: '2', labMark: 'H', labAlert: false },
  ])
  expect(emptyCount).toBe(1)
})

test('a row left without a unit covers the copy, without taking the place of the exact match', () => {
  const line = (unit?: string) => ({ id: unit ?? '-', name: 'Neutrófilos', sample: 'sangre' as const, valueText: '', ...(unit ? { unit } : {}) })
  expect(notListed([line('%')], [line()])).toEqual([])
  expect(notListed([line('%'), line('/mm³')], [line(), line('%')])).toEqual([])
  expect(notListed([line('%'), line('/mm³')], [line('/mm³')])).toEqual([line('%')])
})
