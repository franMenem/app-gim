import { describe, expect, test } from 'vitest'
import { questions, questionsText } from './questions'
import type { LabReport, LabResult } from './types'

const row = (name: string, valueText: string, extra: Partial<LabResult> = {}): LabResult =>
  ({ id: name, name, sample: 'sangre', valueText, ...extra })
const report = (day: string, results: LabResult[], lab = 'Norte'): LabReport =>
  ({ id: day, day, lab, source: 'manual', results, createdAt: day, updatedAt: day })

const ALWAYS = [
  '¿Hace falta repetir algo? ¿Cuándo?',
  '¿Algo que tomo o que hice antes de la extracción pudo influir?',
]

test('las plantillas, según lo marcado y el cambio en el mismo laboratorio', () => {
  const previous = report('2026-06-02', [
    row('Colesterol total', '195', { refText: 'hasta 200' }),
    row('glucemia', '120', { refText: '70 a 110' }),
  ])
  const current = report('2026-12-14', [
    row('Glucosa', '90', { refText: '70 a 110' }),
    row('Colesterol LDL', '128', { unit: 'mg/dL', refText: 'según riesgo' }),
    row('Colesterol total', '212', { refText: 'hasta 200' }),
    row('Proteínas', '1', { sample: 'orina', refText: 'mayor de 5' }),
    row('Sodio', '140'),
  ])
  expect(questions(current, [previous, current])).toEqual([
    '¿Qué significa en mi caso que Colesterol total esté por encima del rango de este laboratorio?',
    'Colesterol total antes estaba dentro del rango. ¿Importa el cambio?',
    '¿Qué significa en mi caso que Proteínas (orina) esté por debajo del rango de este laboratorio?',
    '¿Cómo leo Colesterol LDL 128 mg/dL con la referencia de este laboratorio?',
    'Glucosa antes estaba fuera del rango. ¿Importa el cambio?',
    ...ALWAYS,
  ])
})

describe('casos', () => {
  test('con otro laboratorio no hay pregunta del cambio, y sin nada marcado quedan las dos de siempre', () => {
    const previous = report('2026-06-02', [row('glucosa', '90', { refText: '70 a 110' })], 'Sur')
    const current = report('2026-12-14', [row('glucosa', '200', { refText: '70 a 110' })])
    expect(questions(current, [previous])).toEqual([
      '¿Qué significa en mi caso que glucosa esté por encima del rango de este laboratorio?',
      ...ALWAYS,
    ])
    expect(questions(report('2026-12-14', [row('Sodio', '140')]), [])).toEqual(ALWAYS)
  })

  test('lo que se copia: las elegidas y la propia, sin la que quedó vacía', () => {
    expect(questionsText(['¿A?', '¿B?'], '  ¿Mía?\ncon dos líneas ')).toBe('- ¿A?\n- ¿B?\n- ¿Mía?\ncon dos líneas')
    expect(questionsText([], '   ')).toBe('')
  })
})
