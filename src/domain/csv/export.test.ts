import { readFileSync } from 'node:fs'
import { exportRoutineCsv } from './export'
import { parseRoutineCsv } from './parse'
import type { RoutineDraft, RoutineTree } from '../types'

const NOW = '2026-10-20T10:00:00.000Z'

function treeFromDraft(draft: RoutineDraft): RoutineTree {
  return {
    routine: { id: 'r1', createdAt: NOW, updatedAt: NOW, name: 'Prueba', formatVersion: 1, isActive: true },
    days: draft.days.map((day, d) => ({
      id: `d${d}`, createdAt: NOW, updatedAt: NOW, routineId: 'r1', position: d,
      name: day.name, title: day.title, notice: day.notice,
      items: day.items.map((item, i) => ({ ...item, id: `d${d}i${i}`, createdAt: NOW, updatedAt: NOW, dayId: `d${d}`, position: i })),
    })),
  }
}

const draft: RoutineDraft = {
  days: [
    {
      name: 'Lunes', title: 'Gym A', notice: 'Calentá bien, sin apuro',
      items: [
        {
          block: 'Fuerza', name: 'Back Squat', sets: 4, reps: '5', tempo: '3-1-1', targetLoad: 'Sem 1-2: 75 kg',
          restSeconds: 20, groupKey: 'A', notes: 'Bajá "controlado", pecho arriba',
          alternatives: [{ name: 'Prensa', note: 'si la rodilla molesta, o hay cola' }, { name: 'Sentadilla goblet' }],
        },
        {
          block: 'Fuerza', name: 'Box Jump', sets: 4, reps: '3', restSeconds: 180, groupKey: 'A',
          alternatives: [{ name: 'Sprint en bici 6 seg', note: 'si preferís algo sin impacto' }, { name: 'Kettlebell swing' }],
        },
        { block: 'Accesorios', name: 'Plancha', sets: 3, reps: '30 seg', restSeconds: 0, alternatives: [] },
      ],
    },
    {
      name: 'Martes',
      items: [{ block: 'Fuerza', name: 'Peso muerto', sets: 3, reps: '8-10', alternatives: [] }],
    },
  ],
}

test('exportar e importar devuelve la misma rutina', () => {
  const parsed = parseRoutineCsv(exportRoutineCsv(treeFromDraft(draft)))
  expect(parsed.ok && parsed.draft).toEqual(draft)
})

test('el archivo usa BOM, CRLF y encabezados en el orden del formato', () => {
  const text = exportRoutineCsv(treeFromDraft(draft))
  expect(text.startsWith('﻿')).toBe(true)
  const lines = text.slice(1).split('\r\n')
  expect(lines[0]).toBe('dia,titulo_dia,aviso_dia,bloque,ejercicio,series,reps,tempo,carga,descanso_seg,grupo,notas,alternativas')
  expect(text.slice(1)).not.toMatch(/(?<!\r)\n/)
})

test('titulo_dia y aviso_dia solo van en la primera fila de cada día', () => {
  const lines = exportRoutineCsv(treeFromDraft(draft)).slice(1).split('\r\n')
  expect(lines[1].startsWith('Lunes,Gym A,"Calentá bien, sin apuro",')).toBe(true)
  expect(lines[2].startsWith('Lunes,,,')).toBe(true)
  expect(lines[3].startsWith('Lunes,,,')).toBe(true)
})

test('exporta los ejercicios por posición aunque vengan desordenados', () => {
  const tree = treeFromDraft(draft)
  tree.days[0].items.reverse()
  const parsed = parseRoutineCsv(exportRoutineCsv(tree))
  expect(parsed.ok && parsed.draft.days[0].items.map((i) => i.name)).toEqual(['Back Squat', 'Box Jump', 'Plancha'])
})

test('el archivo de ejemplo es válido', () => {
  expect(parseRoutineCsv(readFileSync('src/assets/example-routine.csv', 'utf8')).ok).toBe(true)
})

test('el archivo de ejemplo tiene un par, ejercicios sueltos y uno de tiempo', () => {
  const parsed = parseRoutineCsv(readFileSync('src/assets/example-routine.csv', 'utf8'))
  if (!parsed.ok) throw new Error('inválido')
  const items = parsed.draft.days.flatMap((d) => d.items)
  expect(items.filter((i) => i.groupKey === 'A').map((i) => i.name)).toEqual(['Back Squat', 'Box Jump al cajón'])
  expect(items.filter((i) => !i.groupKey)).toHaveLength(3)
  expect(items.some((i) => /seg$/.test(i.reps))).toBe(true)
  expect(items.find((i) => i.name === 'Box Jump al cajón')?.alternatives[0].note).toBeTruthy()
})

test('una carga con un porcentaje por serie vuelve igual', () => {
  const listed: RoutineDraft = {
    days: [{ name: 'Lunes', items: [
      { block: 'Fuerza', name: 'Back Squat', sets: 3, reps: '5', targetLoad: '70/75/80%', alternatives: [] },
      { block: 'Fuerza', name: 'Press Banca', sets: 3, reps: '5', targetLoad: 'Sem 1-2: 72,5/75% · Sem 3-4: 75/80%', alternatives: [] },
    ] }],
  }
  const parsed = parseRoutineCsv(exportRoutineCsv(treeFromDraft(listed)))
  expect(parsed.ok && parsed.draft.days[0].items.map((i) => i.targetLoad))
    .toEqual(['70/75/80%', 'Sem 1-2: 72,5/75% · Sem 3-4: 75/80%'])
})
