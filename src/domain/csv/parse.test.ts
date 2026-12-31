import { CSV_COLUMNS } from './columns'
import { parseRoutineCsv } from './parse'
import type { RoutineDraft } from '../types'

const HEADER = CSV_COLUMNS.map((c) => c.name)

function quote(value: string, sep: string): string {
  return /["\r\n]/.test(value) || value.includes(sep) ? `"${value.replace(/"/g, '""')}"` : value
}

function csv(rows: string[][], opts: { sep?: string; eol?: string; bom?: boolean } = {}): string {
  const { sep = ',', eol = '\n', bom = false } = opts
  return (bom ? '﻿' : '') + rows.map((r) => r.map((v) => quote(v, sep)).join(sep)).join(eol) + eol
}

function row(values: Partial<Record<string, string>>): string[] {
  return HEADER.map((name) => values[name] ?? '')
}

function ok(text: string) {
  const result = parseRoutineCsv(text)
  if (!result.ok) throw new Error('Se esperaba un archivo válido: ' + JSON.stringify(result.errors))
  return result
}

function fail(text: string) {
  const result = parseRoutineCsv(text)
  if (result.ok) throw new Error('Se esperaban errores')
  return result
}

const base = { dia: 'Lunes', bloque: 'Fuerza', series: '3', reps: '5' }

test('groups days and blocks by order of appearance and takes title and notice from the first non-empty one', () => {
  const text = csv([
    HEADER,
    row({ ...base, ejercicio: 'Sentadilla' }),
    row({ ...base, ejercicio: 'Press banca', titulo_dia: 'Gym A', aviso_dia: 'Calentá bien' }),
    row({ ...base, bloque: 'Accesorios', ejercicio: 'Remo' }),
    row({ ...base, dia: 'Martes', ejercicio: 'Peso muerto', titulo_dia: 'Gym B' }),
  ])
  const { draft } = ok(text)
  expect(draft.days.map((d) => d.name)).toEqual(['Lunes', 'Martes'])
  expect(draft.days[0].title).toBe('Gym A')
  expect(draft.days[0].notice).toBe('Calentá bien')
  expect(draft.days[1].title).toBe('Gym B')
  expect(draft.days[1].notice).toBeUndefined()
  expect(draft.days[0].items.map((i) => [i.block, i.name])).toEqual([
    ['Fuerza', 'Sentadilla'], ['Fuerza', 'Press banca'], ['Accesorios', 'Remo'],
  ])
  expect(draft.days[0].items[0]).toEqual({
    block: 'Fuerza', name: 'Sentadilla', sets: 3, reps: '5', alternatives: [],
  })
})

test('reads every optional field of an exercise', () => {
  const { draft } = ok(csv([
    HEADER,
    row({ ...base, ejercicio: 'Back Squat', tempo: '3-1-1', carga: 'Sem 1-2: 75 kg', descanso_seg: '180', grupo: 'A', notas: 'Bajá controlado' }),
  ]))
  expect(draft.days[0].items[0]).toEqual({
    block: 'Fuerza', name: 'Back Squat', sets: 3, reps: '5', tempo: '3-1-1', targetLoad: 'Sem 1-2: 75 kg',
    restSeconds: 180, groupKey: 'A', notes: 'Bajá controlado', alternatives: [],
  })
})

test('splits alternatives on | and their note on ::', () => {
  const { draft } = ok(csv([
    HEADER,
    row({ ...base, ejercicio: 'Box jump', alternativas: 'Sprint en bici 6 seg :: si preferís algo sin impacto | Kettlebell swing' }),
  ]))
  expect(draft.days[0].items[0].alternatives).toEqual([
    { name: 'Sprint en bici 6 seg', note: 'si preferís algo sin impacto' }, { name: 'Kettlebell swing' }])
})

test('accepts a BOM, CRLF and ; as the separator', () => {
  const rows = [
    HEADER,
    row({ ...base, ejercicio: 'Sentadilla', titulo_dia: 'Gym A', notas: 'una, dos', alternativas: 'Prensa :: si duele la rodilla' }),
    row({ ...base, dia: 'Martes', ejercicio: 'Peso muerto', descanso_seg: '120' }),
  ]
  const reference = ok(csv(rows)).draft
  expect(ok(csv(rows, { bom: true, eol: '\r\n' })).draft).toEqual(reference)
  expect(ok(csv(rows, { sep: ';' })).draft).toEqual(reference)
  expect(ok(csv(rows, { sep: ';', bom: true, eol: '\r\n' })).draft).toEqual(reference)
})

test('keeps commas inside quotes in notes', () => {
  const { draft } = ok(csv([
    HEADER,
    row({ ...base, ejercicio: 'Remo', notas: 'Espalda recta, codos pegados, "sin balanceo"' }),
  ]))
  expect(draft.days[0].items[0].notes).toBe('Espalda recta, codos pegados, "sin balanceo"')
})

const SHORT_HEADER = 'dia,bloque,ejercicio,series,reps,notas'

test('two quotes in a row inside a quoted cell are a single one', () => {
  const { draft } = ok(`${SHORT_HEADER}\nLunes,Fuerza,Remo,3,5,"Bajá ""controlado"", sin apuro"\n`)
  expect(draft.days[0].items[0].notes).toBe('Bajá "controlado", sin apuro')
})

test.each([['\n'], ['\r\n']])('a %j line break inside a cell does not split the row', (eol) => {
  const text = [SHORT_HEADER, `Lunes,Fuerza,Remo,3,5,"Primera línea${eol}segunda línea"`, 'Lunes,Fuerza,Plancha,x,5,', ''].join(eol)
  expect(fail(text).errors).toEqual([expect.objectContaining({ row: 3, column: 'series' })])
  const { draft } = ok(text.replace(',x,', ',3,'))
  expect(draft.days[0].items.map((i) => i.name)).toEqual(['Remo', 'Plancha'])
  expect(draft.days[0].items[0].notes).toBe(`Primera línea${eol}segunda línea`)
})

test.each([
  ['en la última celda', 'Lunes,Fuerza,Remo,3,5,"sin cerrar\n'],
  ['con filas después', 'Lunes,Fuerza,"Remo,3,5,\nLunes,Fuerza,Plancha,3,5,\n'],
])('an unclosed quote %s rejects the file', (_, rows) => {
  expect(fail(`${SHORT_HEADER}\n${rows}`).errors).toEqual([{ message: 'El archivo tiene comillas sin cerrar.' }])
})

test('trims spaces and treats empty as absent', () => {
  const { draft } = ok(csv([
    HEADER,
    row({ ...base, dia: '  Lunes ', ejercicio: ' Sentadilla ', tempo: '   ' }),
  ]))
  expect(draft.days[0].name).toBe('Lunes')
  expect(draft.days[0].items[0].name).toBe('Sentadilla')
  expect(draft.days[0].items[0]).not.toHaveProperty('tempo')
})

test('column order and header capitalization do not matter', () => {
  const text = 'Ejercicio,DIA,Bloque,Reps,Series\nSentadilla,Lunes,Fuerza,5,3\n'
  expect(ok(text).draft).toEqual<RoutineDraft>({
    days: [{ name: 'Lunes', items: [{ block: 'Fuerza', name: 'Sentadilla', sets: 3, reps: '5', alternatives: [] }] }],
  })
})

test('a required column is missing from the header', () => {
  const header = HEADER.filter((h) => h !== 'series')
  const result = fail(csv([header, header.map(() => 'x')]))
  expect(result).toEqual({ ok: false, errors: [{ message: 'Al archivo le falta la columna "series".' }] })
})

test('reports every missing required column', () => {
  const result = fail('dia,ejercicio\nLunes,Sentadilla\n')
  expect(result.errors.map((e) => e.message)).toEqual([
    'Al archivo le falta la columna "bloque".',
    'Al archivo le falta la columna "series".',
    'Al archivo le falta la columna "reps".',
  ])
})

test('reports every error by row and returns no draft', () => {
  const rows = [HEADER]
  for (let i = 0; i < 30; i++) rows.push(row({ ...base, ejercicio: `Ejercicio ${i + 1}` }))
  rows[13] = row({ ...base, ejercicio: 'Remo', series: 'cuatro' })   // row 14
  rows[30] = row({ ...base, ejercicio: '' })                          // row 31
  const result = fail(csv(rows))
  expect(result).not.toHaveProperty('draft')
  expect(result.errors).toContainEqual({ row: 14, column: 'series', message: 'Fila 14 · series tiene que ser un número entero mayor que 0 y dice "cuatro".' })
  expect(result.errors).toContainEqual({ row: 31, column: 'ejercicio', message: 'Fila 31 · falta ejercicio.' })
  expect(result.errors).toHaveLength(2)
})

test.each([['0'], ['-2'], ['2.5'], ['']])('sets "%s" is an error', (series) => {
  const result = fail(csv([HEADER, row({ ...base, ejercicio: 'Remo', series })]))
  expect(result.errors).toHaveLength(1)
  expect(result.errors[0]).toMatchObject({ row: 2, column: 'series' })
})

test('an empty descanso_seg means no timer; negative or non-numeric is an error', () => {
  const valid = ok(csv([
    HEADER,
    row({ ...base, ejercicio: 'A' }),
    row({ ...base, ejercicio: 'B', descanso_seg: '0' }),
    row({ ...base, ejercicio: 'C', descanso_seg: '90' }),
  ])).draft.days[0].items
  expect(valid[0].restSeconds).toBeUndefined()
  expect(valid[1].restSeconds).toBe(0)
  expect(valid[2].restSeconds).toBe(90)

  const result = fail(csv([
    HEADER,
    row({ ...base, ejercicio: 'A', descanso_seg: '-30' }),
    row({ ...base, ejercicio: 'B', descanso_seg: 'dos minutos' }),
  ]))
  expect(result.errors).toEqual([
    { row: 2, column: 'descanso_seg', message: 'Fila 2 · descanso_seg tiene que ser un número entero de 0 o más y dice "-30".' },
    { row: 3, column: 'descanso_seg', message: 'Fila 3 · descanso_seg tiene que ser un número entero de 0 o más y dice "dos minutos".' },
  ])
})

test('bloque, reps or dia is missing in a row', () => {
  const result = fail(csv([
    HEADER,
    row({ ...base, ejercicio: 'A', bloque: '' }),
    row({ ...base, ejercicio: 'B', reps: '' }),
    row({ ...base, ejercicio: 'C', dia: '' }),
  ]))
  expect(result.errors.map((e) => e.message)).toEqual([
    'Fila 2 · falta bloque.', 'Fila 3 · falta reps.', 'Fila 4 · falta dia.',
  ])
})

test('a group repeated in non-consecutive rows of the same day is an error', () => {
  const result = fail(csv([
    HEADER,
    row({ ...base, ejercicio: 'Sentadilla', grupo: 'A' }),
    row({ ...base, ejercicio: 'Salto', grupo: 'A' }),
    row({ ...base, ejercicio: 'Remo' }),
    row({ ...base, ejercicio: 'Banca', grupo: 'B' }),
    row({ ...base, ejercicio: 'Otro salto', grupo: 'A' }),
  ]))
  expect(result.errors).toContainEqual({ row: 6, column: 'grupo', message: 'Fila 6 · el grupo "A" tiene que ir en filas seguidas.' })
  expect(result.errors).toHaveLength(1)
})

test('the same group on different days is not an error', () => {
  const { draft } = ok(csv([
    HEADER,
    row({ ...base, ejercicio: 'Sentadilla', grupo: 'A' }),
    row({ ...base, ejercicio: 'Salto', grupo: 'A' }),
    row({ ...base, dia: 'Martes', ejercicio: 'Peso muerto', grupo: 'A' }),
    row({ ...base, dia: 'Martes', ejercicio: 'Dominadas', grupo: 'A' }),
  ]))
  expect(draft.days.map((d) => d.items.map((i) => i.groupKey))).toEqual([['A', 'A'], ['A', 'A']])
})

test('unknown columns are ignored with a warning', () => {
  const header = [...HEADER, 'musculo']
  const result = ok(csv([header, [...row({ ...base, ejercicio: 'Sentadilla' }), 'piernas']]))
  expect(result.warnings).toEqual(['Se ignoró la columna "musculo".'])
  expect(result.draft.days[0].items[0]).not.toHaveProperty('musculo')
})

test('a valid file without unknown columns has no warnings', () => {
  expect(ok(csv([HEADER, row({ ...base, ejercicio: 'Sentadilla' })])).warnings).toEqual([])
})

test('an empty or header-only file', () => {
  for (const text of ['', '\n\n', csv([HEADER]), csv([HEADER, row({})])]) {
    expect(fail(text).errors).toEqual([{ message: 'El archivo no tiene ejercicios.' }])
  }
})

test('blank rows do not shift the spreadsheet row numbering', () => {
  const text = csv([HEADER, row({ ...base, ejercicio: 'A' }), HEADER.map(() => ''), row({ ...base, ejercicio: 'B', series: 'x' })])
  expect(fail(text).errors).toEqual([
    expect.objectContaining({ row: 4, column: 'series' }),
  ])
})

describe('percentage warnings', () => {
  const warningsFor = (values: Partial<Record<string, string>>) => ok(csv([HEADER, row({ ...base, ejercicio: 'Sentadilla', ...values })])).warnings

  test.each(['bajar 10%', 'RPE 8 (75%)', '130%', 'Sem 1-2: 70% · Sem 3-4: 75% y bajar', 'Sem 1-4: 70% · Sem 4-6: 80%'])('warns that it did not understand "%s"', (carga) => {
    expect(warningsFor({ carga })).toEqual([`Fila 2 · No entendí el porcentaje de "${carga}". Se muestra como texto.`])
  })

  test.each(['75%', '70-75%', 'Sem 1-2: 70% · Sem 3-4: 75%', 'Sem 1-2: 70% · Sem 3: 70 kg', '75 kg', '2', '0', ''])('does not warn for "%s"', (carga) => {
    expect(warningsFor({ carga })).toEqual([])
  })

  test('a list that matches the sets does not warn', () => {
    expect(warningsFor({ series: '3', carga: '70/75/80%' })).toEqual([])
  })

  test.each([
    ['4', 'Hay 3 porcentajes y 4 series: las que sobran usan 80%.'],
    ['2', 'Hay 3 porcentajes y 2 series: los de más no se usan.'],
  ])('with %s sets, warns that they do not match', (series, warning) => {
    expect(warningsFor({ series, carga: '70/75/80%' })).toEqual([`Fila 2 · ${warning}`])
  })

  test('a low value in a list warns without blocking', () => {
    expect(warningsFor({ series: '2', carga: '5/75%' })).toEqual(['Fila 2 · ¿5 % de tu RM? Revisá la carga'])
    expect(warningsFor({ series: '3', carga: '5/75%' })).toEqual([
      'Fila 2 · Hay 2 porcentajes y 3 series: las que sobran usan 75%.', 'Fila 2 · ¿5 % de tu RM? Revisá la carga',
    ])
  })

  test('a percentage written in reps', () => {
    expect(warningsFor({ reps: '5 al 75%' })).toEqual(['Fila 2 · El porcentaje va en la columna carga.'])
  })

  test.each([['0.75', '75'], ['0,725', '72,5'], ['1', '100'], ['1.2', '120']])('a bare number such as "%s" looks like a percentage', (carga, percent) => {
    expect(warningsFor({ carga })).toEqual([`Fila 2 · "${carga}" parece un porcentaje: escribilo como ${percent}%.`])
  })
})
