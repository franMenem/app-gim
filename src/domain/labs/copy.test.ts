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

test('mismo laboratorio: nombres, muestras, unidades y rangos; nunca valores ni marcas', () => {
  const { results, copied } = copyRows(source, 'laboratorio  NORTE', ids())
  expect(results).toStrictEqual([
    { id: 'n1', name: 'Glucosa', sample: 'sangre', valueText: '', unit: 'mg/dL', refText: '70 a 110' },
    { id: 'n2', name: 'Leucocitos', sample: 'orina', valueText: '' },
  ])
  expect(copied).toEqual({ n1: { unit: 'mg/dL', refText: '70 a 110' } })
})

test.each(['Laboratorio Sur', '', undefined])('otro laboratorio (%j): solo nombres y muestras', (lab) => {
  const { results, copied } = copyRows(source, lab, ids())
  expect(results[0]).toStrictEqual({ id: 'n1', name: 'Glucosa', sample: 'sangre', valueText: '' })
  expect(copied).toEqual({})
})

test('dos sin nombre de laboratorio no son el mismo', () => {
  expect(copyRows({ ...source, lab: undefined }, undefined, ids()).copied).toEqual({})
})

test('usa identificadores nuevos por defecto', () => {
  expect(copyRows(source, 'x').results[0].id).not.toBe('1')
})

test('al cambiar el laboratorio se vacía lo copiado, salvo lo que se corrigió a mano', () => {
  const { results, copied } = copyRows(source, 'Laboratorio Norte', ids())
  const filled: LabResult[] = [{ ...results[0], valueText: '95', refText: '60 a 100' }, results[1]]
  const { results: cleared, changed } = clearCopiedRanges(filled, copied)
  expect(cleared[0]).toStrictEqual({ id: 'n1', name: 'Glucosa', sample: 'sangre', valueText: '95', refText: '60 a 100' })
  expect(changed).toBe(1)
  expect(clearCopiedRanges(results, {}).changed).toBe(0)
})

test('ofrece primero los del laboratorio escrito, y recién cuando está escrito', () => {
  const other = { ...source, id: 'otro', lab: 'Sur', day: '2026-10-01' }
  const newer = { ...source, id: 'nuevo', day: '2026-09-01' }
  expect(reportsToCopyFrom([source, other, newer], 'laboratorio norte').map((r) => r.id)).toEqual(['nuevo', 'a', 'otro'])
  expect(reportsToCopyFrom([source], ' ')).toEqual([])
  expect(reportsToCopyFrom([source, newer], 'Norte', 'nuevo').map((r) => r.id)).toEqual(['a'])
})

test('al guardar se sacan los renglones sin valor, se cuentan, y lo vacío se omite', () => {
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

test('un renglón que quedó sin unidad cubre la copia, sin quitarle el lugar al que coincide justo', () => {
  const line = (unit?: string) => ({ id: unit ?? '-', name: 'Neutrófilos', sample: 'sangre' as const, valueText: '', ...(unit ? { unit } : {}) })
  expect(notListed([line('%')], [line()])).toEqual([])
  expect(notListed([line('%'), line('/mm³')], [line(), line('%')])).toEqual([])
  expect(notListed([line('%'), line('/mm³')], [line('/mm³')])).toEqual([line('%')])
})
