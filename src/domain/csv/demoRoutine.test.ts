import { readFileSync } from 'node:fs'
import { parseRoutineCsv } from './parse'

function loadRoutine() {
  const r = parseRoutineCsv(readFileSync('data/rutina-demo.csv', 'utf8'))
  if (!r.ok) throw new Error('La rutina de demostración no se importa: ' + JSON.stringify(r.errors))
  return r
}

test('the demo routine imports without errors and keeps its 102 exercises', () => {
  const r = parseRoutineCsv(readFileSync('data/rutina-demo.csv', 'utf8'))
  expect(r.ok).toBe(true)
  expect(r.ok && r.draft.days.map(d => d.name)).toEqual(['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'])
  expect(r.ok && r.draft.days.flatMap(d => d.items)).toHaveLength(102)
  expect(r.ok && r.draft.days.flatMap(d => d.items).every(i => i.alternatives.length >= 1)).toBe(true)
})

test('no alternative suggests "cruces de polea", "press francés" or "tríceps en polea"', () => {
  const names = loadRoutine().draft.days.flatMap(d => d.items).flatMap(i => i.alternatives.map(a => a.name.toLowerCase()))
  expect(names.length).toBeGreaterThan(102)
  for (const name of names) {
    expect(name).not.toMatch(/cruce/)
    expect(name).not.toMatch(/franc[eé]s/)
    expect(name).not.toMatch(/polea.*tr[ií]ceps|tr[ií]ceps.*polea/)
  }
})
