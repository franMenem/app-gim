import { newId } from '../../lib/id'
import { textKey, unitKey } from './keys'
import type { LabReport, LabResult } from './types'

/** Lo que se copió del rango de cada renglón, para vaciarlo si cambia el laboratorio. */
export type CopiedRanges = Record<string, { unit?: string; refText?: string }>

const sameLab = (a: string | undefined, b: string | undefined) => textKey(a) !== '' && textKey(a) === textKey(b)

/**
 * "Usar los mismos renglones": nombres y muestras, nunca valores ni marcas. Unidades y referencias
 * solo si el laboratorio es el mismo.
 */
export function copyRows(
  source: LabReport,
  lab: string | undefined,
  makeId: () => string = newId,
): { results: LabResult[]; copied: CopiedRanges } {
  const withRanges = sameLab(source.lab, lab)
  const copied: CopiedRanges = {}
  const results = source.results.map(({ name, sample, unit, refText }) => {
    const id = makeId()
    const ranges = withRanges ? { ...(unit ? { unit } : {}), ...(refText ? { refText } : {}) } : {}
    if (Object.keys(ranges).length > 0) copied[id] = ranges
    return { id, name, sample, valueText: '', ...ranges }
  })
  return { results, copied }
}

/**
 * Los que todavía no están en la lista con el mismo nombre, muestra y unidad copiada. Cada renglón que ya está cubre uno
 * solo: un informe puede traer el mismo nombre en % y en /mm³. Sin unidad, copiada o en la lista (se vació al cambiar de
 * laboratorio), cubre cualquiera, después de las que coinciden justo.
 */
export function notListed(copies: LabResult[], listed: Array<Partial<LabResult>>): LabResult[] {
  const free = [...listed]
  const missing = new Set(copies)
  for (const exact of [true, false]) {
    for (const copy of missing) {
      const at = free.findIndex((row) => textKey(row.name) === textKey(copy.name) && (row.sample ?? 'sangre') === copy.sample &&
        (exact ? unitKey(row.unit) === unitKey(copy.unit) : !unitKey(row.unit) || !unitKey(copy.unit)))
      if (at < 0) continue
      free.splice(at, 1)
      missing.delete(copy)
    }
  }
  return [...missing]
}

/** Si un renglón copiado sigue como se copió: sin valor, sin marca y sin nada cambiado por la persona. */
export function isAsCopied(row: Partial<LabResult>, original: LabResult): boolean {
  const same = (key: 'name' | 'unit' | 'refText') => (row[key] ?? '') === (original[key] ?? '')
  return !row.valueText?.trim() && !row.labMark?.trim() && (row.sample ?? 'sangre') === original.sample &&
    same('name') && same('unit') && same('refText')
}

/** Al cambiar el laboratorio. Lo que se corrigió a mano queda; `changed` sirve para avisar. */
export function clearCopiedRanges(
  rows: LabResult[],
  copied: CopiedRanges,
): { results: LabResult[]; changed: number } {
  let changed = 0
  const results = rows.map((row) => {
    const original = copied[row.id]
    if (!original) return row
    const next = { ...row }
    if (original.unit !== undefined && next.unit === original.unit) delete next.unit
    if (original.refText !== undefined && next.refText === original.refText) delete next.refText
    if (next.unit !== row.unit || next.refText !== row.refText) changed++
    return next
  })
  return { results, changed }
}

/** De dónde copiar: nada hasta que esté el laboratorio; primero los de ese, del más nuevo al más viejo. */
export function reportsToCopyFrom(reports: LabReport[], lab: string | undefined, excludeId?: string): LabReport[] {
  if (!textKey(lab)) return []
  const rank = (report: LabReport) => `${sameLab(report.lab, lab) ? 1 : 0}|${report.day}|${report.createdAt}`
  return reports.filter((report) => report.id !== excludeId).sort((a, b) => rank(b).localeCompare(rank(a)))
}

/**
 * Los renglones como se guardan: sin los que no tienen valor y sin campos vacíos. `emptyCount`
 * cuenta los que tenían nombre y quedaron sin valor.
 */
export function prepareResults(rows: LabResult[]): { results: LabResult[]; emptyCount: number } {
  const results: LabResult[] = []
  let emptyCount = 0
  for (const row of rows) {
    const name = row.name.trim()
    const valueText = row.valueText.trim()
    if (!valueText) {
      if (name) emptyCount++
      continue
    }
    const unit = row.unit?.trim()
    const refText = row.refText?.trim()
    const labMark = row.labMark?.trim()
    results.push({
      id: row.id,
      name,
      sample: row.sample,
      valueText,
      ...(unit ? { unit } : {}),
      ...(refText ? { refText } : {}),
      ...(labMark ? { labMark, ...(row.labAlert === undefined ? {} : { labAlert: row.labAlert }) } : {}),
    })
  }
  return { results, emptyCount }
}
