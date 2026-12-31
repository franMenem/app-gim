import { readFileSync } from 'node:fs'
import { parseRoutineCsv } from './parse'

function cargarRutina() {
  const r = parseRoutineCsv(readFileSync('data/rutina-demo.csv', 'utf8'))
  if (!r.ok) throw new Error('La rutina de demostración no se importa: ' + JSON.stringify(r.errors))
  return r
}

test('la rutina de demostración se importa sin errores y conserva sus 102 ejercicios', () => {
  const r = parseRoutineCsv(readFileSync('data/rutina-demo.csv', 'utf8'))
  expect(r.ok).toBe(true)
  expect(r.ok && r.draft.days.map(d => d.name)).toEqual(['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'])
  expect(r.ok && r.draft.days.flatMap(d => d.items)).toHaveLength(102)
  expect(r.ok && r.draft.days.flatMap(d => d.items).every(i => i.alternatives.length >= 1)).toBe(true)
})

test('ninguna alternativa propone cruces de polea, press francés ni tríceps en polea', () => {
  const nombres = cargarRutina().draft.days.flatMap(d => d.items).flatMap(i => i.alternatives.map(a => a.name.toLowerCase()))
  expect(nombres.length).toBeGreaterThan(102)
  for (const nombre of nombres) {
    expect(nombre).not.toMatch(/cruce/)
    expect(nombre).not.toMatch(/franc[eé]s/)
    expect(nombre).not.toMatch(/polea.*tr[ií]ceps|tr[ií]ceps.*polea/)
  }
})
