/** La lectura entera de un análisis: el formato, los nombres, los repetidos y los límites. */
import { LAB_LIMITS } from '../types'
import { readLayout, Rejection, type PrintedRow } from './layout'
import { mergeRepeated, nameRows } from './names'
import { dependsOnSex } from './references'
import type { PdfPage, PdfReadResult, PdfRow } from './types'

/** En este formato el punto es siempre decimal. Con coma o más de un punto no se toca, y la app pregunta. */
const decimalComma = (text: string) =>
  text.replace(/\d+(?:[.,]\d+)*/g, (number) => (/^\d+\.\d+$/.test(number) ? number.replace('.', ',') : number))

const values = (row: PrintedRow) => ({ valueText: decimalComma(row.value), refLines: row.refLines.map(decimalComma) })

const fits = ({ name, valueText, unit = '', refLines }: PdfRow) =>
  name !== '' && name.length <= LAB_LIMITS.name && valueText.length <= LAB_LIMITS.valueText
  && unit.length <= LAB_LIMITS.unit && refLines.join(' · ').length <= LAB_LIMITS.refText

export function readPdfReport(pages: PdfPage[], { today }: { today: string }): PdfReadResult {
  try {
    const { day, rows: printed, sampleDays } = readLayout(pages, today)
    if (printed.length === 0 || printed.length > LAB_LIMITS.results) throw new Rejection('row-count')
    const { rows, merged } = mergeRepeated(nameRows(printed, sampleDays, day, values))
    if (!rows.every(fits)) throw new Rejection('limit')
    const needsSex = rows.some((row) => dependsOnSex(row.refLines, row.unit))
    return { ok: true, reading: { day, read: printed.length, merged, needsSex, rows } }
  } catch (error) {
    if (!(error instanceof Rejection)) throw error
    const { reason, page } = error
    return page === undefined ? { ok: false, reason } : { ok: false, reason, page }
  }
}
