import { readPdfReport } from './read'
import * as t from './testPages'
import type { PdfPage, PdfReading, PdfText } from './types'

const today = '2026-12-31'
const read = (pages: PdfPage[]) => readPdfReport(pages, { today })

function reading(pages: PdfPage[]): PdfReading {
  const result = read(pages)
  if (!result.ok) throw new Error(`rechazado: ${result.reason}`)
  return result.reading
}
const rows = (pages: PdfPage[]) => reading(pages).rows
const reason = (pages: PdfPage[]) => {
  const result = read(pages)
  return result.ok ? 'ok' : result.reason
}

const one = () => t.row('Alfa', '12', 269, { unit: 'mg/dl', ref: '3 - 8' })
const base = [t.sector('QUIMICA CLINICA', 223), t.study('PANEL INVENTADO', 241)]
const withBody = (...items: PdfText[]) => t.pages([...base, ...one(), ...items])

describe('format', () => {
  test('reads date, row, unit, reference and study', () => {
    const found = reading(t.simple(one()))
    expect(found).toMatchObject({ day: '2020-03-01', read: 1, merged: [], needsSex: false })
    expect(found.rows).toEqual([
      { name: 'Alfa', sample: 'sangre', valueText: '12', unit: 'mg/dl', refLines: ['3 - 8'], study: 'PANEL INVENTADO', warnings: [] },
    ])
  })

  test('a missing unit and reference are not made up', () => {
    expect(rows(t.simple(t.row('Alfa', 'Negativo', 269)))).toEqual([
      { name: 'Alfa', sample: 'sangre', valueText: 'Negativo', refLines: [], study: 'PANEL INVENTADO', warnings: [] },
    ])
  })

  test('empty or whitespace-only texts are ignored', () => {
    expect(rows(withBody(t.text(' ', 100, 300), t.text('', 500, 100)))).toHaveLength(1)
  })

  test.each(['SECTOR/ESTUDIO', 'Resultado', 'Unidad', 'Valor de referencia'])('is rejected without the %s heading', (title) => {
    const page = t.simple(one())[0].filter((item) => item.str !== title)
    expect(reason([page])).toBe('columns')
  })

  test.each([['SECTOR/ESTUDIO', 53], ['Resultado', 251], ['Unidad', 331], ['Valor de referencia', 374]])('is rejected when the %s column is shifted', (title, x) => {
    const page = t.simple(one())[0].map((item) => (item.str === title ? { ...item, x: x as number } : item))
    expect(reason([page])).toBe('columns')
  })

  test('column headings at different heights are rejected', () => {
    const page = t.simple(one())[0].map((item) => (item.str === 'Unidad' ? { ...item, y: 206 } : item))
    expect(reason([page])).toBe('columns')
  })

  test('a column heading on only one of the pages is not enough', () => {
    const two = t.pages([...base, ...one()], [t.row('Beta', '1', 223)].flat())
    expect(reason([two[0], two[1].filter((item) => item.str !== 'Unidad')])).toBe('columns')
  })

  test.each([/^Fecha de Impresion/, /^Página Page/])('is rejected without %s', (pattern) => {
    expect(reason([t.simple(one())[0].filter((item) => !pattern.test(item.str))])).toBe('footer')
  })

  test('a missing, repeated or out-of-order page', () => {
    const second = t.row('Beta', '1', 223).flat()
    expect(reason([t.page([...base, ...one()], 1, 2)])).toBe('footer')
    expect(reason([t.page([...base, ...one()], 1, 2), t.page(second, 1, 2)])).toBe('footer')
    expect(reason([t.page(second, 2, 2), t.page([...base, ...one()], 1, 2)])).toBe('footer')
    expect(reason([t.page([...base, ...one()], 1, 2), t.page(second, 2, 3)])).toBe('footer')
  })

  test('a date that differs between pages', () => {
    expect(reason([t.page([...base, ...one()], 1, 2), t.page(t.row('Beta', '1', 223), 2, 2, '02/03/2020 08:00:00')])).toBe('date')
  })

  test.each(['31/02/2020 08:00:00', '01/01/2027 08:00:00', 'ayer'])('the date %s is not valid', (day) => {
    expect(reason([t.page([...base, ...one()], 1, 1, day)])).toBe('date')
  })

  test('is rejected without "FECHA/HORA"', () => {
    expect(reason([t.simple(one())[0].filter((item) => item.str !== 'FECHA/HORA:')])).toBe('date')
  })

  test('no text or no pages', () => {
    expect(reason([])).toBe('no-text')
    expect(reason([[]])).toBe('no-text')
  })

  test.each([
    ['un texto en ninguna columna', t.text('suelto', 100, 300)],
    ['un texto entre los títulos de columna', t.text('suelto', 100, 203)],
    ['un texto debajo del pie', t.text('suelto', 100, 835)],
    ['un texto a la altura del pie', t.text('suelto', 250.7, 828.4)],
    ['otro tamaño de letra', t.text('Grande', 28.3, 300, 12)],
    ['un título de estudio fuera de su columna', t.text('OTRO', 100, 300, 9)],
    ['una nota sin "Nota:"', t.text('seguimos', 32.6, 300)],
    ['un subtítulo con resultado', t.name('- PARTE', 300)],
  ])('rejects an extra item: %s', (_, item) => {
    const extra = item.str === '- PARTE' ? [item, t.value('1', 300)] : [item]
    expect(reason(withBody(...extra))).not.toBe('ok')
  })

  test('a stray text is rejected as such', () => {
    expect(reason(withBody(t.text('suelto', 100, 300)))).toBe('stray-text')
  })

  test('the reason carries no text from the PDF', () => {
    const result = read(withBody(t.text('SECRETO', 100, 300)))
    expect(JSON.stringify(result)).not.toContain('SECRETO')
    expect(result).toEqual({ ok: false, reason: 'stray-text', page: 1 })
  })

  test('is rejected with no rows', () => {
    expect(reason(t.pages([]))).toBe('row-count')
  })

  test('150 rows are accepted and 151 are not', () => {
    const many = (count: number) => t.simple(...Array.from({ length: count }, (_, i) => t.row(`Dato ${i}`, '1', 260 + i * 3.6)))
    // 3.6 points apart, no row shares a height with another
    expect(rows(many(150))).toHaveLength(150)
    expect(reason(many(151))).toBe('row-count')
  })

  test.each([
    ['el nombre', t.row('n'.repeat(121), '1', 269)],
    ['el valor', [t.name('Alfa', 269), t.text('v'.repeat(61), 250.7, 269, 8, 100), t.unit('g/L', 269)]],
    ['la unidad', [t.name('Alfa', 269), t.value('1', 269), t.text('u'.repeat(31), 332.1, 269, 8, 20)]],
    ['la referencia', t.row('Alfa', '1', 269, { ref: ['r'.repeat(150), 's'.repeat(150)] })],
  ])('%s over the app limit', (_, items) => {
    expect(reason(t.simple(items))).toBe('limit')
  })
})

describe('columns and rows', () => {
  test('a long title that reaches the result column is still a name', () => {
    const long = [t.text('TITULO LARGO INVENTADO', 27.7, 241, 9, 300), ...t.row('RESULTADO', '5', 269)]
    expect(rows(t.pages([t.sector('QUIMICA CLINICA', 223), ...long]))[0].name).toBe('TITULO LARGO INVENTADO')
  })

  test('sector and study carry over to the following pages', () => {
    const two = t.pages([t.sector('ORINAS', 223), t.study('PANEL INVENTADO', 241), ...one()], t.row('Beta', '2', 223))
    expect(rows(two).map((r) => [r.name, r.study, r.sample])).toEqual([['Alfa', 'PANEL INVENTADO', 'orina'], ['Beta', 'PANEL INVENTADO', 'orina']])
  })

  test('the subtitle does not become part of the name', () => {
    expect(rows(t.simple([t.name('- SERIE INVENTADA', 256)], one())).map((r) => r.name)).toEqual(['Alfa'])
  })

  test('the result can be shifted up to 2 points from the name', () => {
    expect(rows(t.simple([t.name('Alfa', 269), t.value('1', 271)]))).toHaveLength(1)
    expect(reason(t.simple([t.name('Alfa', 269), t.value('1', 271.5)]))).not.toBe('ok')
  })

  test.each([
    ['un nombre sin resultado', [t.name('Beta', 300)]],
    ['dos resultados', [t.value('3', 270)]],
    ['dos nombres para un resultado', [t.name('Beta', 270.5)]],
    ['dos unidades', [t.unit('g/L', 270)]],
    ['una unidad sin renglón', [t.unit('g/L', 300)]],
  ])('%s is rejected', (_, items) => {
    expect(reason(withBody(...items))).toBe('row')
  })

  test('a row without a study or without a sector is rejected', () => {
    expect(reason(t.pages([t.sector('QUIMICA CLINICA', 223), ...one()]))).toBe('row')
    expect(reason(t.pages([t.study('PANEL INVENTADO', 241), ...one()]))).toBe('row')
    expect(reason(t.pages([...base, ...one(), t.sector('ORINAS', 300), ...t.row('Beta', '1', 320)]))).toBe('row')
  })

  test('a study without rows (a title split across two lines) is rejected', () => {
    expect(reason(t.pages([...base, t.study('SEGUNDA PARTE', 250), ...one()]))).toBe('row')
    expect(reason(withBody(t.study('OTRO', 300)))).toBe('row')
  })

  test.each([
    ['la unidad', t.text('x 10^3/ul 3 - 8', 332.1, 300, 8, 70)],
    ['el resultado', t.text('12 mg/dl 3 - 8', 250.7, 300, 8, 130)],
  ])('%s stuck to the reference is rejected', (_, glued) => {
    expect(reason(withBody(t.name('Beta', 300), ...(glued.x > 300 ? [t.value('1', 300)] : []), glued))).toBe('glued')
  })
})

describe('a result that reaches the unit column', () => {
  const wide = (width: number) => [t.name('Beta', 300), t.text('Negativo para todo', 250.7, 300, 8, width)]

  test('is rejected without a separate unit', () => {
    expect(reason(withBody(...wide(80)))).toBe('glued')
  })

  test('is read with a separate unit of its own, or if it does not reach', () => {
    expect(rows(withBody(...wide(80), t.unit('g/L', 300)))).toHaveLength(2)
    expect(rows(withBody(...wide(78)))).toHaveLength(2)
  })
})

describe('references in the columns', () => {
  test('words at the same height are joined and each line is kept apart', () => {
    const found = rows(t.simple(t.row('Alfa', '1', 269, { ref: ['Hombres: hasta 41', 'Mujeres: hasta 31'] }), t.row('Beta', '2', 295, { ref: '1 - 2' })))
    expect(found.map((r) => r.refLines)).toEqual([['Hombres: hasta 41', 'Mujeres: hasta 31'], ['1 - 2']])
  })

  test('fragments are ordered from left to right', () => {
    const found = rows(t.simple([t.name('Alfa', 269), t.value('1', 269), ...t.refLine('3 - 8', 269).reverse()]))
    expect(found[0].refLines).toEqual(['3 - 8'])
  })

  test('is rejected before the first row', () => {
    expect(reason(t.simple(t.refLine('3 - 8', 255), one()))).toBe('row')
  })

  test('does not cross a title', () => {
    expect(reason(withBody(t.study('OTRO', 290), ...t.refLine('3 - 8', 305), ...t.row('Beta', '1', 320)))).toBe('row')
  })

  test('does not cross a note', () => {
    expect(reason(withBody(t.text('Nota: algo', 32.6, 290), ...t.refLine('3 - 8', 300)))).toBe('row')
  })

  test('does not cross a page change', () => {
    expect(reason(t.pages([...base, ...one()], t.refLine('3 - 8', 223)))).toBe('row')
  })
})

describe('second line of the result', () => {
  test('with no digits, no unit and close by, it is a warning on the row', () => {
    const found = rows(withBody(t.value('Matinal', 282.5)))
    expect(found[0]).toMatchObject({ valueText: '12', warnings: [{ kind: 'second-line', text: 'Matinal' }] })
  })

  test.each([
    ['con dígitos', [t.value('Fase 2', 282)]],
    ['con unidad', [t.value('Matinal', 282), t.unit('%', 282)]],
    ['a 16 puntos', [t.value('Matinal', 285)]],
    ['dos veces', [t.value('Matinal', 278), t.value('Otra', 284)]],
    ['después de un título', [t.study('OTRO', 276), t.value('Matinal', 282), ...t.row('Beta', '1', 300)]],
  ])('%s is rejected', (_, items) => {
    expect(reason(withBody(...items))).toBe('row')
  })

  test('is rejected with no row above on the same page', () => {
    expect(reason(t.pages([...base, ...one()], [t.value('Matinal', 223)]))).toBe('row')
  })
})

describe('exclusions', () => {
  test('the method with its text, and with the label attached', () => {
    expect(rows(t.simple(t.method(256), one(), [t.text('Metodo:Calculado', 28.3, 281)], t.method(290), t.row('Beta', '1', 303)))).toHaveLength(2)
  })

  test('the method does not swallow a reference line 3 points away', () => {
    const found = rows(t.simple(t.row('Alfa', '1', 269, { ref: ['Niños: hasta 5', 'Adultos: hasta 9'] }), t.method(281)))
    expect(found[0].refLines).toEqual(['Niños: hasta 5', 'Adultos: hasta 9'])
  })

  test('the method text does not swallow a result at its height', () => {
    expect(reason(t.simple(t.method(256), [t.value('99', 256)], one()))).toBe('row')
  })

  test('"DIFERENCIAL" with its text in the result column', () => {
    expect(rows(t.simple([t.name('DIFERENCIAL:', 256), t.value('Automatizado', 256)], one()))).toHaveLength(1)
  })

  test('the note and its following lines in its column', () => {
    const note = [t.text('Nota: texto largo', 32.6, 290, 8, 400), t.text('Otra línea < 0,30', 32.6, 299)]
    expect(rows(withBody(...note, ...t.row('Beta', '1', 320)))).toHaveLength(2)
  })

  test('the note ends at a text in another column: it never swallows a row', () => {
    const found = withBody(t.text('Nota: algo', 32.6, 290), ...t.row('Beta', '1', 300), t.text('suelta', 32.6, 310))
    expect(reason(found)).toBe('stray-text')
  })

  test('a note split across two pages rejects the file', () => {
    expect(reason(t.pages([...base, ...one(), t.text('Nota: algo', 32.6, 800)], [t.text('sigue', 32.6, 223)]))).toBe('stray-text')
  })

  const signature = () => [t.text('Firma Inventada', 258.2, 814.6), t.text('Director Inventado', 251.2, 823.8)]

  test('the signature at the end of the last page', () => {
    expect(rows(withBody(...signature()))).toHaveLength(1)
  })

  test('a signature on another page is not a signature', () => {
    expect(reason(t.pages([...base, ...one(), ...signature()], t.row('Beta', '1', 223)))).not.toBe('ok')
  })

  test.each([t.name('Beta', 814.6), t.unit('g/L', 814.6), t.text('1', 367.9, 814.6)])('with %o at its height it is not a signature', (item) => {
    expect(reason(withBody(...signature(), item))).not.toBe('ok')
  })

  test('a license number in the signature is still a signature', () => {
    expect(rows(withBody(...signature(), t.text('Bioquímica Inventada MN: 1234', 251.2, 821)))).toHaveLength(1)
  })

  test.each(['12', '3-4/Campo', 'Fase 2', '< 10'])('at the very bottom, «%s» in the result column is not a signature', (lost) => {
    expect(reason(withBody(...signature(), t.value(lost, 805)))).toBe('row')
  })

  test('at the very bottom, the sample from another date is still read', () => {
    expect(rows(withBody(modified(805), ...signature()))[0].warnings).toEqual([{ kind: 'sample-date', day: '2020-03-15' }])
  })

  test('at the very bottom, anything else in the sample column is rejected', () => {
    expect(reason(withBody(t.text('suelto', 20.6, 805)))).toBe('stray-text')
  })

  const modified = (y: number, date = '15/03/2020') =>
    t.text(`RESULTADO MODIFICADO "OTRO NOMBRE". FECHA MUESTRA: TUBO 7 ${date}`, 20.6, y)

  test('the sample from another date warns on the rows of the study above, even across pages', () => {
    const found = rows(t.pages(
      [...base, ...one(), t.study('SEGUNDO', 290), ...t.row('Beta', '1', 310), ...t.row('Gama', '2', 325)],
      [modified(223)],
    ))
    expect(found.map((r) => r.warnings)).toEqual([[], [{ kind: 'sample-date', day: '2020-03-15' }], [{ kind: 'sample-date', day: '2020-03-15' }]])
  })

  test('with the same date as the report it does not warn', () => {
    expect(rows(withBody(modified(290, '01/03/2020')))[0].warnings).toEqual([])
  })

  test.each([modified(290, 'sin fecha'), modified(290, '31/02/2020')])('is rejected without a valid date', (item) => {
    expect(reason(withBody(item))).toBe('stray-text')
  })

  test('is rejected with no study above', () => {
    expect(reason(t.pages([t.sector('HEMATOLOGIA', 223), modified(232), t.study('PANEL', 241), ...one()]))).toBe('stray-text')
  })
})

describe('names', () => {
  const names = (...body: PdfText[][]) => rows(t.pages(body.flat())).map((r) => r.name)
  const head = [t.sector('QUIMICA CLINICA', 223)]

  test('removes the trailing ":" and "*" and nothing else', () => {
    expect(names(head, [t.study('PANEL INVENTADO *', 241)], t.row('Linfocitos %:', '1', 269), t.row('Linfocitos:', '2', 285)))
      .toEqual(['Linfocitos %', 'Linfocitos'])
  })

  test('"RESULTADO" takes the study name and the others carry it in front', () => {
    expect(names(head, [t.study('MARCADOR INVENTADO *', 241)], t.row('RESULTADO:', '1', 269), t.row('ÍNDICE:', '2', 285)))
      .toEqual(['MARCADOR INVENTADO', 'MARCADOR INVENTADO · ÍNDICE'])
  })

  test.each([
    ['GLUCOSA EN SANGRE', 'RESULTADO', 'Glucosa'],
    ['UREA EN SANGRE', 'RESULTADO', 'Urea'],
    ['CREATININA EN SANGRE', 'CREATININA EN SUERO:', 'Creatinina'],
    ['COLESTEROL TOTAL', 'RESULTADO', 'Colesterol total'],
    ['HEPATOGRAMA', 'COLESTEROL TOTAL', 'Colesterol total'],
    ['HEPATOGRAMA', 'ALBUMINA', 'Albúmina'],
    ['PROTEINOGRAMA EN SUERO', 'ALBÚMINA', 'Albúmina (proteinograma)'],
    ['HIERRO (FERREMIA)', 'RESULTADO', 'Hierro'],
    ['TRIGLICERIDOS', 'RESULTADO', 'Triglicéridos'],
    ['HEMOGRAMA CON RECUENTO DE PLAQUETAS', 'RECUENTO DE PLAQUETAS:', 'Plaquetas'],
    ['HEMOGRAMA CON RECUENTO DE PLAQUETAS', 'Recuento de Leucocitos:', 'Leucocitos'],
  ])('the lookup table: %s / %s', (title, label, expected) => {
    expect(names(head, [t.study(title, 241)], t.row(label, '1', 269))).toEqual([expected])
  })

  test('the lookup table is by exact study and row', () => {
    expect(names(head, [t.study('OTRO PANEL', 241)], t.row('COLESTEROL TOTAL', '1', 269))).toEqual(['COLESTEROL TOTAL'])
  })

  test('the value and the reference turn the point into a comma; ambiguous values and texts stay', () => {
    const found = rows(t.simple(
      t.row('Alfa', '1.015', 269, { ref: '1.010 - 1.030' }), t.row('Beta', '1,234.5', 285, { ref: 'hasta 1.234.567' }),
      t.row('Gama', '< 10', 301), t.row('Delta', '3-4/Campo', 317),
    ))
    expect(found.map((r) => [r.valueText, r.refLines])).toEqual([
      ['1,015', ['1,010 - 1,030']], ['1,234.5', ['hasta 1.234.567']], ['< 10', []], ['3-4/Campo', []],
    ])
  })
})

describe('repeated results', () => {
  const repeated = expect.objectContaining({ kind: 'repeated' })
  const two = (second: Parameters<typeof t.row>, secondStudy = 'OTRO PANEL') => reading(t.pages([
    ...base, ...t.row('Proteínas totales', '1', 269, { unit: 'g/L', ref: '1 - 2' }), t.study(secondStudy, 290), ...t.row(...second),
  ]))

  test('same value, unit, reference and warnings: one is kept and it is counted', () => {
    const found = two(['PROTEINAS TOTALES', '1', 310, { unit: 'g/L', ref: '1 - 2' }])
    expect(found).toMatchObject({ read: 2, merged: ['PROTEINAS TOTALES'] })
    expect(found.rows.map((r) => [r.name, r.warnings])).toEqual([['Proteínas totales', []]])
  })

  test.each([
    ['el valor', ['Proteínas totales', '2', 310, { unit: 'g/L', ref: '1 - 2' }]],
    ['la unidad', ['Proteínas totales', '1', 310, { unit: 'gr/L', ref: '1 - 2' }]],
    ['la referencia', ['Proteínas totales', '1', 310, { unit: 'g/L', ref: '2 - 9' }]],
  ] as [string, Parameters<typeof t.row>][])('if %s differs, the second carries the study and both are flagged for review', (_, second) => {
    const found = two(second)
    expect(found.merged).toEqual([])
    expect(found.rows.map((r) => [r.name, r.warnings])).toEqual([
      ['Proteínas totales', [repeated]], ['Proteínas totales (OTRO PANEL)', [repeated]],
    ])
  })

  const inTwo = (label: string, first: string, second: string) => reading(t.pages([
    t.sector('QUIMICA CLINICA', 223), t.study('PANEL UNO', 241), ...t.row(label, first, 269),
    t.study('PANEL DOS', 290), ...t.row(label, second, 310),
  ]))

  test.each([['iguales', '1', { same: true }], ['distintos', '2', {}]] as const)(
    'a generic name in two studies, with data %s: not merged and both carry the study', (_, second, extra) => {
      const found = inTwo('Gama', '1', second)
      expect(found.merged).toEqual([])
      const warning = { kind: 'repeated', of: 'gama|sangre', ...extra }
      expect(found.rows.map((r) => [r.name, r.warnings])).toEqual([['Gama (PANEL UNO)', [warning]], ['Gama (PANEL DOS)', [warning]]])
    })

  test.each(['PROTEINAS TOTALES', 'Bilirrubina total', 'Fosfatasa alcalina'])('%s in two studies is the same result', (label) => {
    expect(inTwo(label, '1', '1')).toMatchObject({ merged: [label], rows: [{ name: label, warnings: [] }] })
  })

  test('a generic name repeated within a study is merged, even if it is also in another', () => {
    const found = reading(t.pages([
      ...base, ...t.row('Gama', '1', 269), ...t.row('Gama', '1', 285), t.study('OTRO', 300), ...t.row('Gama', '1', 320),
    ]))
    expect(found.merged).toEqual(['Gama'])
    expect(found.rows.map((r) => r.name)).toEqual(['Gama (PANEL INVENTADO)', 'Gama (OTRO)'])
  })

  test('if the warnings differ they are not merged either', () => {
    const found = reading(t.pages([
      ...base, ...t.row('Proteínas totales', '1', 269), t.study('OTRO PANEL', 290), ...t.row('Proteínas totales', '1', 310), t.value('Matinal', 322),
    ]))
    expect(found.rows).toHaveLength(2)
  })

  test('two from the same study: the second keeps the printed name', () => {
    const found = reading(t.pages([
      t.sector('QUIMICA CLINICA', 223), t.study('GLUCOSA EN SANGRE', 241), ...t.row('RESULTADO', '1', 269), ...t.row('Glucosa', '2', 285),
    ]))
    // the second is called "<study> · <row>" because the study has a "RESULTADO": they do not clash
    expect(found.rows.map((r) => r.name)).toEqual(['Glucosa', 'GLUCOSA EN SANGRE · Glucosa'])
    const same = reading(t.simple(t.row('Alfa', '1', 269), t.row('Alfa:', '2', 285)))
    expect(same.rows.map((r) => [r.name, r.warnings])).toEqual([['Alfa', [repeated]], ['Alfa', [repeated]]])
  })

  test('a third one equal to any of those kept is merged', () => {
    const found = reading(t.pages([
      ...base, ...t.row('Proteínas totales', '1', 269), t.study('OTRO', 290), ...t.row('Proteínas totales', '2', 310),
      t.study('TERCERO', 330), ...t.row('Proteínas totales', '2', 350),
    ]))
    expect(found.rows.map((r) => r.name)).toEqual(['Proteínas totales', 'Proteínas totales (OTRO)'])
    expect(found.merged).toEqual(['Proteínas totales'])
  })

  test('with another sample it is not repeated', () => {
    const found = reading(t.pages([...base, ...t.row('Alfa', '1', 269), t.sector('ORINAS', 290), t.study('TIRA', 300), ...t.row('Alfa', '2', 320)]))
    expect(found.rows.map((r) => [r.name, r.warnings])).toEqual([['Alfa', []], ['Alfa', []]])
  })

  test('the two units of one study stay as two results', () => {
    const found = reading(t.pages([
      ...base, ...t.row('HbA1c %', '5', 269, { unit: '%' }), ...t.row('HbA1c', '31', 285, { unit: 'mmol/mol' }),
    ]))
    expect(found.rows.map((r) => r.name)).toEqual(['HbA1c %', 'HbA1c'])
  })
})

describe('sample', () => {
  const sampled = (sectorName: string, title = 'PANEL') =>
    rows(t.pages([t.sector(sectorName, 223), t.study(title, 241), ...one()]))[0]

  test.each(['HEMATOLOGIA', 'QUIMICA CLINICA', 'INMUNOLOGIA', 'COAGULACION', 'PROTEINAS', 'VITAMINAS', 'MARCADORES'])('%s is blood', (s) => {
    expect(sampled(s)).toMatchObject({ sample: 'sangre', warnings: [] })
  })

  test('"ORINAS" is urine', () => {
    expect(sampled('ORINAS', 'ANALISIS DE ORINA')).toMatchObject({ sample: 'orina', warnings: [] })
  })

  test('a sector not on the list is "otra", and is flagged for review', () => {
    expect(sampled('SECTOR NUEVO')).toMatchObject({ sample: 'otra', warnings: [{ kind: 'sample-unknown' }] })
  })

  test('a urine study in another sector is urine, and is flagged for review', () => {
    expect(sampled('QUIMICA CLINICA', 'ALGO EN ORINA')).toMatchObject({ sample: 'orina', warnings: [{ kind: 'sample-unknown' }] })
  })
})
