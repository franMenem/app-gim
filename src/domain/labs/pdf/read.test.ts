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

describe('formato', () => {
  test('lee fecha, renglón, unidad, referencia y estudio', () => {
    const found = reading(t.simple(one()))
    expect(found).toMatchObject({ day: '2020-03-01', read: 1, merged: [], needsSex: false })
    expect(found.rows).toEqual([
      { name: 'Alfa', sample: 'sangre', valueText: '12', unit: 'mg/dl', refLines: ['3 - 8'], study: 'PANEL INVENTADO', warnings: [] },
    ])
  })

  test('sin unidad ni referencia no se inventan', () => {
    expect(rows(t.simple(t.row('Alfa', 'Negativo', 269)))).toEqual([
      { name: 'Alfa', sample: 'sangre', valueText: 'Negativo', refLines: [], study: 'PANEL INVENTADO', warnings: [] },
    ])
  })

  test('los textos vacíos o de espacios se ignoran', () => {
    expect(rows(withBody(t.text(' ', 100, 300), t.text('', 500, 100)))).toHaveLength(1)
  })

  test.each(['SECTOR/ESTUDIO', 'Resultado', 'Unidad', 'Valor de referencia'])('sin el título %s se rechaza', (title) => {
    const page = t.simple(one())[0].filter((item) => item.str !== title)
    expect(reason([page])).toBe('columns')
  })

  test.each([['SECTOR/ESTUDIO', 53], ['Resultado', 251], ['Unidad', 331], ['Valor de referencia', 374]])('la columna %s corrida se rechaza', (title, x) => {
    const page = t.simple(one())[0].map((item) => (item.str === title ? { ...item, x: x as number } : item))
    expect(reason([page])).toBe('columns')
  })

  test('títulos de columna a distinta altura se rechazan', () => {
    const page = t.simple(one())[0].map((item) => (item.str === 'Unidad' ? { ...item, y: 206 } : item))
    expect(reason([page])).toBe('columns')
  })

  test('un título de columna en una sola de las páginas no alcanza', () => {
    const two = t.pages([...base, ...one()], [t.row('Beta', '1', 223)].flat())
    expect(reason([two[0], two[1].filter((item) => item.str !== 'Unidad')])).toBe('columns')
  })

  test.each([/^Fecha de Impresion/, /^Página Page/])('sin %s se rechaza', (pattern) => {
    expect(reason([t.simple(one())[0].filter((item) => !pattern.test(item.str))])).toBe('footer')
  })

  test('página faltante, repetida o desordenada', () => {
    const second = t.row('Beta', '1', 223).flat()
    expect(reason([t.page([...base, ...one()], 1, 2)])).toBe('footer')
    expect(reason([t.page([...base, ...one()], 1, 2), t.page(second, 1, 2)])).toBe('footer')
    expect(reason([t.page(second, 2, 2), t.page([...base, ...one()], 1, 2)])).toBe('footer')
    expect(reason([t.page([...base, ...one()], 1, 2), t.page(second, 2, 3)])).toBe('footer')
  })

  test('fecha distinta entre páginas', () => {
    expect(reason([t.page([...base, ...one()], 1, 2), t.page(t.row('Beta', '1', 223), 2, 2, '02/03/2020 08:00:00')])).toBe('date')
  })

  test.each(['31/02/2020 08:00:00', '01/01/2027 08:00:00', 'ayer'])('la fecha %s no vale', (day) => {
    expect(reason([t.page([...base, ...one()], 1, 1, day)])).toBe('date')
  })

  test('sin FECHA/HORA se rechaza', () => {
    expect(reason([t.simple(one())[0].filter((item) => item.str !== 'FECHA/HORA:')])).toBe('date')
  })

  test('sin texto o sin páginas', () => {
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
  ])('sobra %s', (_, item) => {
    const extra = item.str === '- PARTE' ? [item, t.value('1', 300)] : [item]
    expect(reason(withBody(...extra))).not.toBe('ok')
  })

  test('un texto que sobra se rechaza como tal', () => {
    expect(reason(withBody(t.text('suelto', 100, 300)))).toBe('stray-text')
  })

  test('el motivo no lleva texto del PDF', () => {
    const result = read(withBody(t.text('SECRETO', 100, 300)))
    expect(JSON.stringify(result)).not.toContain('SECRETO')
    expect(result).toEqual({ ok: false, reason: 'stray-text', page: 1 })
  })

  test('sin renglones se rechaza', () => {
    expect(reason(t.pages([]))).toBe('row-count')
  })

  test('150 renglones entran y 151 no', () => {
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
  ])('%s pasa el límite de la app', (_, items) => {
    expect(reason(t.simple(items))).toBe('limit')
  })
})

describe('columnas y renglones', () => {
  test('un título largo que llega a la columna del resultado sigue siendo nombre', () => {
    const long = [t.text('TITULO LARGO INVENTADO', 27.7, 241, 9, 300), ...t.row('RESULTADO', '5', 269)]
    expect(rows(t.pages([t.sector('QUIMICA CLINICA', 223), ...long]))[0].name).toBe('TITULO LARGO INVENTADO')
  })

  test('el sector y el estudio siguen en las páginas siguientes', () => {
    const two = t.pages([t.sector('ORINAS', 223), t.study('PANEL INVENTADO', 241), ...one()], t.row('Beta', '2', 223))
    expect(rows(two).map((r) => [r.name, r.study, r.sample])).toEqual([['Alfa', 'PANEL INVENTADO', 'orina'], ['Beta', 'PANEL INVENTADO', 'orina']])
  })

  test('el subtítulo no entra en el nombre', () => {
    expect(rows(t.simple([t.name('- SERIE INVENTADA', 256)], one())).map((r) => r.name)).toEqual(['Alfa'])
  })

  test('el resultado puede estar hasta 2 puntos corrido del nombre', () => {
    expect(rows(t.simple([t.name('Alfa', 269), t.value('1', 271)]))).toHaveLength(1)
    expect(reason(t.simple([t.name('Alfa', 269), t.value('1', 271.5)]))).not.toBe('ok')
  })

  test.each([
    ['un nombre sin resultado', [t.name('Beta', 300)]],
    ['dos resultados', [t.value('3', 270)]],
    ['dos nombres para un resultado', [t.name('Beta', 270.5)]],
    ['dos unidades', [t.unit('g/L', 270)]],
    ['una unidad sin renglón', [t.unit('g/L', 300)]],
  ])('%s se rechaza', (_, items) => {
    expect(reason(withBody(...items))).toBe('row')
  })

  test('un renglón sin estudio o sin sector se rechaza', () => {
    expect(reason(t.pages([t.sector('QUIMICA CLINICA', 223), ...one()]))).toBe('row')
    expect(reason(t.pages([t.study('PANEL INVENTADO', 241), ...one()]))).toBe('row')
    expect(reason(t.pages([...base, ...one(), t.sector('ORINAS', 300), ...t.row('Beta', '1', 320)]))).toBe('row')
  })

  test('un estudio sin renglones (un título partido en dos líneas) se rechaza', () => {
    expect(reason(t.pages([...base, t.study('SEGUNDA PARTE', 250), ...one()]))).toBe('row')
    expect(reason(withBody(t.study('OTRO', 300)))).toBe('row')
  })

  test.each([
    ['la unidad', t.text('x 10^3/ul 3 - 8', 332.1, 300, 8, 70)],
    ['el resultado', t.text('12 mg/dl 3 - 8', 250.7, 300, 8, 130)],
  ])('%s pegada a la referencia se rechaza', (_, glued) => {
    expect(reason(withBody(t.name('Beta', 300), ...(glued.x > 300 ? [t.value('1', 300)] : []), glued))).toBe('glued')
  })
})

describe('resultado que llega a la columna de la unidad', () => {
  const wide = (width: number) => [t.name('Beta', 300), t.text('Negativo para todo', 250.7, 300, 8, width)]

  test('sin unidad aparte se rechaza', () => {
    expect(reason(withBody(...wide(80)))).toBe('glued')
  })

  test('con su unidad aparte, o sin llegar, se lee', () => {
    expect(rows(withBody(...wide(80), t.unit('g/L', 300)))).toHaveLength(2)
    expect(rows(withBody(...wide(78)))).toHaveLength(2)
  })
})

describe('referencias en las columnas', () => {
  test('las palabras de una altura se unen y cada línea se conserva aparte', () => {
    const found = rows(t.simple(t.row('Alfa', '1', 269, { ref: ['Hombres: hasta 41', 'Mujeres: hasta 31'] }), t.row('Beta', '2', 295, { ref: '1 - 2' })))
    expect(found.map((r) => r.refLines)).toEqual([['Hombres: hasta 41', 'Mujeres: hasta 31'], ['1 - 2']])
  })

  test('los fragmentos se ordenan de izquierda a derecha', () => {
    const found = rows(t.simple([t.name('Alfa', 269), t.value('1', 269), ...t.refLine('3 - 8', 269).reverse()]))
    expect(found[0].refLines).toEqual(['3 - 8'])
  })

  test('antes del primer renglón se rechaza', () => {
    expect(reason(t.simple(t.refLine('3 - 8', 255), one()))).toBe('row')
  })

  test('no cruza un título', () => {
    expect(reason(withBody(t.study('OTRO', 290), ...t.refLine('3 - 8', 305), ...t.row('Beta', '1', 320)))).toBe('row')
  })

  test('no cruza una nota', () => {
    expect(reason(withBody(t.text('Nota: algo', 32.6, 290), ...t.refLine('3 - 8', 300)))).toBe('row')
  })

  test('no cruza un cambio de página', () => {
    expect(reason(t.pages([...base, ...one()], t.refLine('3 - 8', 223)))).toBe('row')
  })
})

describe('segunda línea del resultado', () => {
  test('sin dígitos, sin unidad y cerca, es un aviso del renglón', () => {
    const found = rows(withBody(t.value('Matinal', 282.5)))
    expect(found[0]).toMatchObject({ valueText: '12', warnings: [{ kind: 'second-line', text: 'Matinal' }] })
  })

  test.each([
    ['con dígitos', [t.value('Fase 2', 282)]],
    ['con unidad', [t.value('Matinal', 282), t.unit('%', 282)]],
    ['a 16 puntos', [t.value('Matinal', 285)]],
    ['dos veces', [t.value('Matinal', 278), t.value('Otra', 284)]],
    ['después de un título', [t.study('OTRO', 276), t.value('Matinal', 282), ...t.row('Beta', '1', 300)]],
  ])('%s se rechaza', (_, items) => {
    expect(reason(withBody(...items))).toBe('row')
  })

  test('sin renglón arriba en la misma página se rechaza', () => {
    expect(reason(t.pages([...base, ...one()], [t.value('Matinal', 223)]))).toBe('row')
  })
})

describe('exclusiones', () => {
  test('el método con su texto, y el rótulo pegado', () => {
    expect(rows(t.simple(t.method(256), one(), [t.text('Metodo:Calculado', 28.3, 281)], t.method(290), t.row('Beta', '1', 303)))).toHaveLength(2)
  })

  test('el método no se lleva una línea de referencia a 3 puntos', () => {
    const found = rows(t.simple(t.row('Alfa', '1', 269, { ref: ['Niños: hasta 5', 'Adultos: hasta 9'] }), t.method(281)))
    expect(found[0].refLines).toEqual(['Niños: hasta 5', 'Adultos: hasta 9'])
  })

  test('el texto del método no se lleva un resultado de su altura', () => {
    expect(reason(t.simple(t.method(256), [t.value('99', 256)], one()))).toBe('row')
  })

  test('DIFERENCIAL con su texto en la columna del resultado', () => {
    expect(rows(t.simple([t.name('DIFERENCIAL:', 256), t.value('Automatizado', 256)], one()))).toHaveLength(1)
  })

  test('la nota y sus líneas siguientes en su columna', () => {
    const note = [t.text('Nota: texto largo', 32.6, 290, 8, 400), t.text('Otra línea < 0,30', 32.6, 299)]
    expect(rows(withBody(...note, ...t.row('Beta', '1', 320)))).toHaveLength(2)
  })

  test('la nota termina en un texto de otra columna: nunca se lleva un renglón', () => {
    const found = withBody(t.text('Nota: algo', 32.6, 290), ...t.row('Beta', '1', 300), t.text('suelta', 32.6, 310))
    expect(reason(found)).toBe('stray-text')
  })

  test('una nota cortada entre dos páginas rechaza el archivo', () => {
    expect(reason(t.pages([...base, ...one(), t.text('Nota: algo', 32.6, 800)], [t.text('sigue', 32.6, 223)]))).toBe('stray-text')
  })

  const signature = () => [t.text('Firma Inventada', 258.2, 814.6), t.text('Director Inventado', 251.2, 823.8)]

  test('la firma al final de la última página', () => {
    expect(rows(withBody(...signature()))).toHaveLength(1)
  })

  test('la firma en otra página no es firma', () => {
    expect(reason(t.pages([...base, ...one(), ...signature()], t.row('Beta', '1', 223)))).not.toBe('ok')
  })

  test.each([t.name('Beta', 814.6), t.unit('g/L', 814.6), t.text('1', 367.9, 814.6)])('con %o a su altura no es firma', (item) => {
    expect(reason(withBody(...signature(), item))).not.toBe('ok')
  })

  test('una matrícula en la firma sigue siendo firma', () => {
    expect(rows(withBody(...signature(), t.text('Bioquímica Inventada MN: 1234', 251.2, 821)))).toHaveLength(1)
  })

  test.each(['12', '3-4/Campo', 'Fase 2', '< 10'])('abajo de todo, «%s» en la columna del resultado no es firma', (lost) => {
    expect(reason(withBody(...signature(), t.value(lost, 805)))).toBe('row')
  })

  test('abajo de todo, la muestra de otra fecha se sigue leyendo', () => {
    expect(rows(withBody(modified(805), ...signature()))[0].warnings).toEqual([{ kind: 'sample-date', day: '2020-03-15' }])
  })

  test('abajo de todo, otra cosa en la columna de la muestra se rechaza', () => {
    expect(reason(withBody(t.text('suelto', 20.6, 805)))).toBe('stray-text')
  })

  const modified = (y: number, date = '15/03/2020') =>
    t.text(`RESULTADO MODIFICADO "OTRO NOMBRE". FECHA MUESTRA: TUBO 7 ${date}`, 20.6, y)

  test('la muestra de otra fecha avisa en los renglones del estudio de arriba, aunque cambie de página', () => {
    const found = rows(t.pages(
      [...base, ...one(), t.study('SEGUNDO', 290), ...t.row('Beta', '1', 310), ...t.row('Gama', '2', 325)],
      [modified(223)],
    ))
    expect(found.map((r) => r.warnings)).toEqual([[], [{ kind: 'sample-date', day: '2020-03-15' }], [{ kind: 'sample-date', day: '2020-03-15' }]])
  })

  test('con la misma fecha del informe no avisa', () => {
    expect(rows(withBody(modified(290, '01/03/2020')))[0].warnings).toEqual([])
  })

  test.each([modified(290, 'sin fecha'), modified(290, '31/02/2020')])('sin una fecha válida se rechaza', (item) => {
    expect(reason(withBody(item))).toBe('stray-text')
  })

  test('sin estudio arriba se rechaza', () => {
    expect(reason(t.pages([t.sector('HEMATOLOGIA', 223), modified(232), t.study('PANEL', 241), ...one()]))).toBe('stray-text')
  })
})

describe('nombres', () => {
  const names = (...body: PdfText[][]) => rows(t.pages(body.flat())).map((r) => r.name)
  const head = [t.sector('QUIMICA CLINICA', 223)]

  test('se quitan los ":" y "*" del final y nada más', () => {
    expect(names(head, [t.study('PANEL INVENTADO *', 241)], t.row('Linfocitos %:', '1', 269), t.row('Linfocitos:', '2', 285)))
      .toEqual(['Linfocitos %', 'Linfocitos'])
  })

  test('RESULTADO toma el nombre del estudio y los demás lo llevan adelante', () => {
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
  ])('la tabla: %s / %s', (title, label, expected) => {
    expect(names(head, [t.study(title, 241)], t.row(label, '1', 269))).toEqual([expected])
  })

  test('la tabla es por estudio y renglón exactos', () => {
    expect(names(head, [t.study('OTRO PANEL', 241)], t.row('COLESTEROL TOTAL', '1', 269))).toEqual(['COLESTEROL TOTAL'])
  })

  test('el valor y la referencia cambian el punto por coma; lo ambiguo y los textos quedan', () => {
    const found = rows(t.simple(
      t.row('Alfa', '1.015', 269, { ref: '1.010 - 1.030' }), t.row('Beta', '1,234.5', 285, { ref: 'hasta 1.234.567' }),
      t.row('Gama', '< 10', 301), t.row('Delta', '3-4/Campo', 317),
    ))
    expect(found.map((r) => [r.valueText, r.refLines])).toEqual([
      ['1,015', ['1,010 - 1,030']], ['1,234.5', ['hasta 1.234.567']], ['< 10', []], ['3-4/Campo', []],
    ])
  })
})

describe('repetidos', () => {
  const repeated = expect.objectContaining({ kind: 'repeated' })
  const two = (second: Parameters<typeof t.row>, secondStudy = 'OTRO PANEL') => reading(t.pages([
    ...base, ...t.row('Proteínas totales', '1', 269, { unit: 'g/L', ref: '1 - 2' }), t.study(secondStudy, 290), ...t.row(...second),
  ]))

  test('mismo valor, unidad, referencia y avisos: queda uno y se cuenta', () => {
    const found = two(['PROTEINAS TOTALES', '1', 310, { unit: 'g/L', ref: '1 - 2' }])
    expect(found).toMatchObject({ read: 2, merged: ['PROTEINAS TOTALES'] })
    expect(found.rows.map((r) => [r.name, r.warnings])).toEqual([['Proteínas totales', []]])
  })

  test.each([
    ['el valor', ['Proteínas totales', '2', 310, { unit: 'g/L', ref: '1 - 2' }]],
    ['la unidad', ['Proteínas totales', '1', 310, { unit: 'gr/L', ref: '1 - 2' }]],
    ['la referencia', ['Proteínas totales', '1', 310, { unit: 'g/L', ref: '2 - 9' }]],
  ] as [string, Parameters<typeof t.row>][])('si cambia %s, el segundo lleva el estudio y los dos van a mirar', (_, second) => {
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
    'un nombre genérico en dos estudios, con datos %s: no se junta y los dos llevan el estudio', (_, second, extra) => {
      const found = inTwo('Gama', '1', second)
      expect(found.merged).toEqual([])
      const warning = { kind: 'repeated', of: 'gama|sangre', ...extra }
      expect(found.rows.map((r) => [r.name, r.warnings])).toEqual([['Gama (PANEL UNO)', [warning]], ['Gama (PANEL DOS)', [warning]]])
    })

  test.each(['PROTEINAS TOTALES', 'Bilirrubina total', 'Fosfatasa alcalina'])('%s en dos estudios es el mismo resultado', (label) => {
    expect(inTwo(label, '1', '1')).toMatchObject({ merged: [label], rows: [{ name: label, warnings: [] }] })
  })

  test('un nombre genérico repetido dentro de un estudio se junta, aunque también esté en otro', () => {
    const found = reading(t.pages([
      ...base, ...t.row('Gama', '1', 269), ...t.row('Gama', '1', 285), t.study('OTRO', 300), ...t.row('Gama', '1', 320),
    ]))
    expect(found.merged).toEqual(['Gama'])
    expect(found.rows.map((r) => r.name)).toEqual(['Gama (PANEL INVENTADO)', 'Gama (OTRO)'])
  })

  test('si cambian los avisos tampoco se juntan', () => {
    const found = reading(t.pages([
      ...base, ...t.row('Proteínas totales', '1', 269), t.study('OTRO PANEL', 290), ...t.row('Proteínas totales', '1', 310), t.value('Matinal', 322),
    ]))
    expect(found.rows).toHaveLength(2)
  })

  test('dos del mismo estudio: el segundo conserva el nombre impreso', () => {
    const found = reading(t.pages([
      t.sector('QUIMICA CLINICA', 223), t.study('GLUCOSA EN SANGRE', 241), ...t.row('RESULTADO', '1', 269), ...t.row('Glucosa', '2', 285),
    ]))
    // the second is called "<study> · <row>" because the study has a "RESULTADO": they do not clash
    expect(found.rows.map((r) => r.name)).toEqual(['Glucosa', 'GLUCOSA EN SANGRE · Glucosa'])
    const same = reading(t.simple(t.row('Alfa', '1', 269), t.row('Alfa:', '2', 285)))
    expect(same.rows.map((r) => [r.name, r.warnings])).toEqual([['Alfa', [repeated]], ['Alfa', [repeated]]])
  })

  test('un tercero igual a cualquiera de los que quedaron se junta', () => {
    const found = reading(t.pages([
      ...base, ...t.row('Proteínas totales', '1', 269), t.study('OTRO', 290), ...t.row('Proteínas totales', '2', 310),
      t.study('TERCERO', 330), ...t.row('Proteínas totales', '2', 350),
    ]))
    expect(found.rows.map((r) => r.name)).toEqual(['Proteínas totales', 'Proteínas totales (OTRO)'])
    expect(found.merged).toEqual(['Proteínas totales'])
  })

  test('con otra muestra no es repetido', () => {
    const found = reading(t.pages([...base, ...t.row('Alfa', '1', 269), t.sector('ORINAS', 290), t.study('TIRA', 300), ...t.row('Alfa', '2', 320)]))
    expect(found.rows.map((r) => [r.name, r.warnings])).toEqual([['Alfa', []], ['Alfa', []]])
  })

  test('las dos unidades de un mismo estudio quedan como dos resultados', () => {
    const found = reading(t.pages([
      ...base, ...t.row('HbA1c %', '5', 269, { unit: '%' }), ...t.row('HbA1c', '31', 285, { unit: 'mmol/mol' }),
    ]))
    expect(found.rows.map((r) => r.name)).toEqual(['HbA1c %', 'HbA1c'])
  })
})

describe('muestra', () => {
  const sampled = (sectorName: string, title = 'PANEL') =>
    rows(t.pages([t.sector(sectorName, 223), t.study(title, 241), ...one()]))[0]

  test.each(['HEMATOLOGIA', 'QUIMICA CLINICA', 'INMUNOLOGIA', 'COAGULACION', 'PROTEINAS', 'VITAMINAS', 'MARCADORES'])('%s es sangre', (s) => {
    expect(sampled(s)).toMatchObject({ sample: 'sangre', warnings: [] })
  })

  test('ORINAS es orina', () => {
    expect(sampled('ORINAS', 'ANALISIS DE ORINA')).toMatchObject({ sample: 'orina', warnings: [] })
  })

  test('un sector que no está en la lista es otra, y va a mirar', () => {
    expect(sampled('SECTOR NUEVO')).toMatchObject({ sample: 'otra', warnings: [{ kind: 'sample-unknown' }] })
  })

  test('un estudio de orina en otro sector es orina, y va a mirar', () => {
    expect(sampled('QUIMICA CLINICA', 'ALGO EN ORINA')).toMatchObject({ sample: 'orina', warnings: [{ kind: 'sample-unknown' }] })
  })
})
