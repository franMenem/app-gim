/**
 * El formato: de los textos de cada página a los renglones, como están impresos. Cada texto tiene que quedar en un
 * renglón, en un título o en una exclusión conocida; si sobra uno, se rechaza todo.
 */
import { isCalendarDay } from '../../reminders'
import { normalizeText } from '../numbers'
import type { PdfPage, PdfRejectReason, PdfText } from './types'

export class Rejection extends Error {
  constructor(readonly reason: PdfRejectReason, readonly page?: number) {
    super(reason)
  }
}

export interface PrintedStudy {
  name: string
  sector: string
}

export interface PrintedRow {
  name: string
  value: string
  unit?: string
  refLines: string[]
  secondLine?: string
  study: PrintedStudy
  page: number
  y: number
}

export interface Printed {
  day: string
  rows: PrintedRow[]
  /** Las fechas de muestra que el laboratorio indica para un estudio. */
  sampleDays: Map<PrintedStudy, string>
}

/** Dónde empieza un texto de cada columna. */
const COLUMNS = {
  modified: [20, 22], sector: [23, 26], name: [27, 31], note: [32, 34], result: [245, 257], unit: [330, 335],
  ref: [366, Infinity],
} as const
type Column = keyof typeof COLUMNS

const within = (item: PdfText, column: Column) => item.x >= COLUMNS[column][0] && item.x <= COLUMNS[column][1]
/** A la misma altura, con la tolerancia que se pida. */
const level = (a: { y: number }, b: { y: number }, tolerance = 2) => Math.abs(a.y - b.y) <= tolerance
const isTitleSize = (item: PdfText) => Math.abs(item.size - 9) <= 0.4
const isRowSize = (item: PdfText) => Math.abs(item.size - 8) <= 0.5

const TITLES = [['SECTOR/ESTUDIO', 48], ['Resultado', 246], ['Unidad', 326], ['Valor de referencia', 369]] as const
const PRINTED_AT = /^Fecha de Impresion:/
const PAGE_NUMBER = /^Página Page (\d+) de (\d+)$/
const STAMP = /(\d{2})\/(\d{2})\/(\d{4})( \d{2}:\d{2}(?::\d{2})?)?/

/** "DD/MM/AAAA" a "AAAA-MM-DD", o nada si no es una fecha que exista. */
function dayOf(match: RegExpExecArray | null): string | undefined {
  const day = match && `${match[3]}-${match[2]}-${match[1]}`
  return day && isCalendarDay(day) ? day : undefined
}

interface Frame {
  body: PdfText[]
  /** El texto que acompaña a `FECHA/HORA`, entero. */
  stamp: string
}

/** Los títulos de columna, el pie y la fecha; devuelve lo que queda entre los títulos y el pie. */
function frame(items: PdfText[], index: number, total: number): Frame {
  const page = index + 1
  const titles = TITLES.map(([title, x]) => {
    const found = items.filter((item) => item.str === title)
    if (found.length !== 1 || Math.abs(found[0].x - x) > 4) throw new Rejection('columns', page)
    return found[0]
  })
  const top = Math.min(...titles.map((item) => item.y))
  const bottom = Math.max(...titles.map((item) => item.y))
  if (bottom - top > 2) throw new Rejection('columns', page)

  const printedAt = items.filter((item) => PRINTED_AT.test(item.str))
  const numbers = items.filter((item) => PAGE_NUMBER.test(item.str))
  if (printedAt.length !== 1 || numbers.length !== 1) throw new Rejection('footer', page)
  const [, n, of] = PAGE_NUMBER.exec(numbers[0].str)!
  if (Number(n) !== page || Number(of) !== total) throw new Rejection('footer', page)
  const foot = Math.min(printedAt[0].y, numbers[0].y)

  const label = items.filter((item) => item.str.startsWith('FECHA/HORA') && item.y < top - 2)
  if (label.length !== 1) throw new Rejection('date', page)
  const stamps = items.filter((item) => level(item, label[0]) && item.x >= label[0].x && STAMP.test(item.str))
  if (stamps.length !== 1) throw new Rejection('date', page)

  const body: PdfText[] = []
  for (const item of items) {
    if (item.y < top - 2 || titles.includes(item) || item === printedAt[0] || item === numbers[0]) continue
    // entre los títulos de columna, a la altura del pie o más abajo no va nada más
    if (item.y <= bottom + 2 || item.y >= foot - 2) throw new Rejection('stray-text', page)
    body.push(item)
  }
  return { body: body.sort((a, b) => a.y - b.y || a.x - b.x), stamp: STAMP.exec(stamps[0].str)![0] }
}

/** Lo único con números que puede traer la firma: la matrícula, al final ("… MN: 1234"). */
const LICENSE = /^[\p{L} .]+ (?:\p{Lu}\.?){1,3} ?: ?\d{3,7}$/u

/**
 * La firma de la última página: abajo de todo y sin nada de un renglón a su altura. Lo que puede ser la muestra de
 * otra fecha o un resultado con números no es firma.
 */
function withoutSignature(body: PdfText[]): PdfText[] {
  return body.filter((item) => item.y < 800 || within(item, 'modified')
    || (within(item, 'result') && /\d/.test(item.str) && !LICENSE.test(item.str))
    || body.some((other) => level(item, other) && (within(other, 'name') || within(other, 'unit') || within(other, 'ref'))))
}

/** Saca el método, el diferencial y las notas. */
function withoutExclusions(body: PdfText[]): { rest: PdfText[]; notes: PdfText[] } {
  const skip = new Set<PdfText>()
  for (const label of body) {
    if (!within(label, 'name') || !isRowSize(label)) continue
    const method = /^M[eé]todo:/.test(label.str)
    const differential = label.str.startsWith('DIFERENCIAL:')
    if (!method && !differential) continue
    skip.add(label)
    for (const item of body) {
      if (!level(item, label, 1) || item.x <= COLUMNS.name[1]) continue
      if (item.x < COLUMNS.result[0] || (differential && within(item, 'result'))) skip.add(item)
    }
  }
  const notes: PdfText[] = []
  let inNote = false
  for (const item of body) {
    inNote = within(item, 'note') && (inNote || item.str.startsWith('Nota:'))
    if (inNote) notes.push(item)
  }
  return { rest: body.filter((item) => !skip.has(item) && !notes.includes(item)), notes }
}

const MODIFIED = /^RESULTADO MODIFICADO ".*"\. FECHA MUESTRA: .*?(\d{2})\/(\d{2})\/(\d{4})/

/** El nombre de un estudio o de un renglón, sin los ":" y "*" del final. */
export const bare = (text: string) => text.replace(/[\s:*]+$/, '')

/** Los renglones de una página. `state` sigue de una página a la otra. */
function readBody(
  body: PdfText[], page: number, printed: Printed,
  state: { sector?: string; study?: PrintedStudy; studyRows: number },
): void {
  const fail = (reason: PdfRejectReason) => new Rejection(reason, page)
  const { rest, notes } = withoutExclusions(body)

  /** Lo que corta un renglón: la referencia y la segunda línea no lo cruzan. */
  const barriers: number[] = notes.map((item) => item.y)
  const names: { item: PdfText; study?: PrintedStudy }[] = []
  const results: PdfText[] = []
  const units: PdfText[] = []
  const refs: PdfText[] = []
  const closeStudy = () => {
    if (state.study && state.studyRows === 0) throw fail('row')
  }

  for (const item of rest) {
    if (within(item, 'modified') && item.str.startsWith('RESULTADO MODIFICADO')) {
      const day = dayOf(MODIFIED.exec(item.str) as RegExpExecArray | null)
      if (!day || !state.study) throw fail('stray-text')
      printed.sampleDays.set(state.study, day)
      barriers.push(item.y)
    } else if (isTitleSize(item) && within(item, 'sector')) {
      closeStudy()
      state.sector = bare(item.str)
      state.study = undefined
      barriers.push(item.y)
    } else if (isTitleSize(item) && within(item, 'name')) {
      closeStudy()
      state.study = state.sector === undefined ? undefined : { name: bare(item.str), sector: state.sector }
      state.studyRows = 0
      if (!state.study) throw fail('row')
      barriers.push(item.y)
    } else if (!isRowSize(item)) {
      throw fail('stray-text')
    } else if (within(item, 'name')) {
      if (item.str.startsWith('- ')) barriers.push(item.y)
      else {
        names.push({ item, study: state.study })
        state.studyRows++
      }
    } else if (within(item, 'result') || within(item, 'unit')) {
      // lo que llega hasta la referencia trae dos columnas en un texto, y no se corta por espacios
      if (item.x + item.width > COLUMNS.ref[0]) throw fail('glued')
      ;(within(item, 'result') ? results : units).push(item)
    } else if (within(item, 'ref')) refs.push(item)
    else throw fail('stray-text')
  }

  const used = new Set<PdfText>()
  const take = (from: PdfText[], name: PdfText) => {
    const found = from.filter((item) => level(item, name))
    if (found.length > 1 || (found[0] && used.has(found[0]))) throw fail('row')
    if (found[0]) used.add(found[0])
    return found[0]
  }
  const rows: PrintedRow[] = names.map(({ item, study }) => {
    const result = take(results, item)
    if (!result || !study) throw fail('row')
    const unit = take(units, item)?.str
    // sin unidad aparte, un resultado que llega a esa columna puede traerla pegada
    if (unit === undefined && result.x + result.width >= COLUMNS.unit[0]) throw fail('glued')
    return { name: item.str, value: result.str, ...(unit === undefined ? {} : { unit }), refLines: [], study, page, y: item.y }
  })
  if (units.some((item) => !used.has(item))) throw fail('row')

  /** El último renglón que está a esa altura o más arriba, sin nada que corte en el medio. */
  const rowAbove = (y: number, tolerance: number) => {
    const row = [...rows].reverse().find((candidate) => candidate.y <= y + tolerance)
    if (!row || barriers.some((barrier) => barrier > row.y && barrier <= y + 1)) throw fail('row')
    return row
  }

  for (const item of results.filter((result) => !used.has(result))) {
    const row = rowAbove(item.y, 0)
    const alone = !rest.some((other) => level(other, item) && (within(other, 'name') || within(other, 'sector')))
    if (!alone || item.y - row.y >= 16 || /\d/.test(item.str) || units.some((unit) => level(unit, item))
      || row.secondLine !== undefined) throw fail('row')
    row.secondLine = item.str
  }

  const lines: PdfText[][] = []
  for (const item of refs) {
    const line = lines[lines.length - 1]
    if (line && level(item, line[0])) line.push(item)
    else lines.push([item])
  }
  for (const line of lines) {
    rowAbove(line[0].y, 2).refLines.push(line.sort((a, b) => a.x - b.x).map((item) => item.str).join(' '))
  }
  printed.rows.push(...rows)
}

export function readLayout(pages: PdfPage[], today: string): Printed {
  const clean = pages.map((page) => page
    .map((item) => ({ ...item, str: normalizeText(item.str).trim() }))
    .filter((item) => item.str !== ''))
  if (clean.every((page) => page.length === 0)) throw new Rejection('no-text')

  const frames = clean.map((page, index) => frame(page, index, clean.length))
  const stamp = frames[0].stamp
  const day = dayOf(STAMP.exec(stamp))
  if (!day || day > today) throw new Rejection('date', 1)
  const other = frames.findIndex((found) => found.stamp !== stamp)
  if (other >= 0) throw new Rejection('date', other + 1)

  const printed: Printed = { day, rows: [], sampleDays: new Map() }
  const state: { sector?: string; study?: PrintedStudy; studyRows: number } = { studyRows: 0 }
  frames.forEach(({ body }, index) => {
    readBody(index === frames.length - 1 ? withoutSignature(body) : body, index + 1, printed, state)
  })
  if (state.study && state.studyRows === 0) throw new Rejection('row', frames.length)
  return printed
}
