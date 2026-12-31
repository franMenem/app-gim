import { newId } from '../../lib/id'
import { textKey, unitKey } from './keys'
import type { LabReport, LabResult } from './types'

/** What was copied from each row's range, to clear it if the lab changes. */
export type CopiedRanges = Record<string, { unit?: string; refText?: string }>

const sameLab = (a: string | undefined, b: string | undefined) => textKey(a) !== '' && textKey(a) === textKey(b)

/**
 * "Usar los mismos renglones": names and samples, never values or lab marks. Units and references
 * only if the lab is the same.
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
 * Those not yet in the list with the same name, sample and copied unit. Each row already there covers only
 * one: a report may carry the same name in % and in /mm³. With no unit, copied or in the list (it was cleared on
 * changing lab), it covers any, after those that match exactly.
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

/** Whether a copied row is still as copied: no value, no lab mark and nothing changed by the person. */
export function isAsCopied(row: Partial<LabResult>, original: LabResult): boolean {
  const same = (key: 'name' | 'unit' | 'refText') => (row[key] ?? '') === (original[key] ?? '')
  return !row.valueText?.trim() && !row.labMark?.trim() && (row.sample ?? 'sangre') === original.sample &&
    same('name') && same('unit') && same('refText')
}

/** On changing the lab. What was corrected by hand stays; `changed` is used to warn. */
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

/** Where to copy from: nothing until the lab is set; first that lab's, newest to oldest. */
export function reportsToCopyFrom(reports: LabReport[], lab: string | undefined, excludeId?: string): LabReport[] {
  if (!textKey(lab)) return []
  const rank = (report: LabReport) => `${sameLab(report.lab, lab) ? 1 : 0}|${report.day}|${report.createdAt}`
  return reports.filter((report) => report.id !== excludeId).sort((a, b) => rank(b).localeCompare(rank(a)))
}

/**
 * The rows as they are saved: without those that have no value and without empty fields. `emptyCount`
 * counts those that had a name and were left without a value.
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
