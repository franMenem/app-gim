import { draftFromPdf } from './draft'
import { readPdfReport } from './read'
import * as t from './testPages'

function reading(...rows: ReturnType<typeof t.row>[]) {
  const result = readPdfReport(t.simple(...rows), { today: '2026-12-31' })
  if (!result.ok) throw new Error(result.reason)
  return result.reading
}

const bySex = () => t.row('Alfa', '1', 269, { unit: 'U/L', ref: ['Hombres: hasta 41', 'Mujeres: hasta 31'] })

test('arma el borrador de la app, con los campos de más', () => {
  const draft = draftFromPdf(reading(bySex(), t.row('Beta', '2.5', 295, { ref: '2 - 9' })), 'hombres')
  expect(draft).toEqual({
    day: '2020-03-01', source: 'pdf', sex: 'hombres', pdf: { read: 2, loaded: 2, merged: [] },
    results: [
      { id: expect.any(String), name: 'Alfa', sample: 'sangre', valueText: '1', unit: 'U/L', refText: 'hasta 41', refFrom: 'Hombres', study: 'PANEL INVENTADO' },
      { id: expect.any(String), name: 'Beta', sample: 'sangre', valueText: '2,5', refText: '2 - 9', study: 'PANEL INVENTADO' },
    ],
  })
  expect(draft.results[0].id).not.toBe(draft.results[1].id)
})

test('avisa si hay que preguntar el sexo', () => {
  expect(reading(bySex()).needsSex).toBe(true)
  expect(reading(t.row('Alfa', '1', 269, { ref: '1 - 2' })).needsSex).toBe(false)
  // separa por sexo, pero con ninguna elección se puede comparar
  expect(reading(t.row('Alfa', '1', 269, { ref: ['Hombres: poco', 'Mujeres: mucho'] })).needsSex).toBe(false)
})

test('sin preguntar no queda sexo, y "ninguno" deja el texto completo', () => {
  expect('sex' in draftFromPdf(reading(t.row('Alfa', '1', 269)), 'ninguno')).toBe(false)
  expect(draftFromPdf(reading(bySex()), 'ninguno').results[0]).toMatchObject({ refText: 'Hombres: hasta 41 · Mujeres: hasta 31' })
})

test('los avisos y las opciones viajan con el renglón', () => {
  const draft = draftFromPdf(reading(t.row('Alfa', '1', 269, { ref: ['Matinal: 1 - 2', 'Vespertino: 3 - 4'] })), 'ninguno')
  expect(draft.results[0]).toMatchObject({ refOptions: [{ refText: '1 - 2', from: 'Matinal' }, { refText: '3 - 4', from: 'Vespertino' }] })
  expect('warnings' in draft.results[0]).toBe(false)
  const warned = draftFromPdf(reading(t.row('Alfa', '1', 269), [t.value('Matinal', 282)]), 'ninguno')
  expect(warned.results[0].warnings).toEqual([{ kind: 'second-line', text: 'Matinal' }])
})
