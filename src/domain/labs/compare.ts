import { formatDifference } from './format'
import { textKey, unitKey } from './keys'
import { parseValue } from './numbers'
import { evaluate, groupOf, type LabGroup, type LabStatus } from './status'
import type { LabReport, LabResult, LabSample } from './types'

export const MAY_DIFFER_NOTE = 'Pueden medir distinto'
export const VARIATION_NOTE = 'Una diferencia chica puede ser variación normal o de la medición.'

/** Optional extension points. Without them, the name is the one that appears and nothing is converted. */
export interface CompareOptions {
  /** Canonical name, so that equivalent names give the same key. */
  nameKey?: (name: string, sample: LabSample) => string
  /** Converts an earlier value to the current unit; `null` if there is no conversion. */
  convert?: (input: {
    name: string
    sample: LabSample
    value: number
    /** With how many decimals the value appears. */
    decimals?: number
    from: string
    to: string
  }) => { value: number; decimals: number } | null
}

/** Where a lab report falls in time. An unsaved entry does not have `createdAt` yet. */
export interface ReportPosition {
  id?: string
  day: string
  createdAt?: string
  lab?: string
  results: LabResult[]
}

export interface Comparison {
  reportId: string
  day: string
  lab?: string
  result: LabResult
  status: LabStatus
  sameLab: boolean
  /** Different or unnamed lab: each value goes with its own range. */
  mayDiffer: boolean
  difference?: { value: number; decimals: number; text: string }
  /** The previous one converted to the current unit; labeled as calculated. */
  converted?: { value: number; decimals: number; unit: string }
  /** Only with the same lab and if it changed group. */
  previousGroup?: LabGroup
}

const resultKey = (result: LabResult, options: CompareOptions) =>
  `${textKey(options.nameKey?.(result.name, result.sample) ?? result.name)}|${result.sample}`

const order = (day: string, createdAt: string) => `${day}|${createdAt}`

/** The closest earlier lab report that has that result, with all the ones that match. */
export function nearestMatches(
  current: Omit<ReportPosition, 'results'>,
  result: LabResult,
  reports: LabReport[],
  options: CompareOptions = {},
): { report: LabReport; matches: LabResult[] } | null {
  if (!textKey(result.name)) return null
  const key = resultKey(result, options)
  const limit = order(current.day, current.createdAt ?? '\uffff')
  const earlier = reports
    .filter((report) => report.id !== current.id && order(report.day, report.createdAt) < limit)
    .sort((a, b) => order(b.day, b.createdAt).localeCompare(order(a.day, a.createdAt)))
  for (const report of earlier) {
    const matches = report.results.filter((r) => r.valueText.trim() !== '' && resultKey(r, options) === key)
    if (matches.length > 0) return { report, matches }
  }
  return null
}

/** The previous result. With duplicates, the one with the same unit; if there is not exactly one, none. */
export function findPrevious(
  current: Omit<ReportPosition, 'results'>,
  result: LabResult,
  siblings: LabResult[],
  reports: LabReport[],
  options: CompareOptions = {},
): { report: LabReport; result: LabResult } | null {
  const found = nearestMatches(current, result, reports, options)
  if (!found) return null
  const { report, matches } = found
  const key = resultKey(result, options)
  const twins = siblings.filter((r) => r.id !== result.id && resultKey(r, options) === key)
  if (matches.length === 1 && twins.length === 0) return { report, result: matches[0] }
  const sameUnit = (r: LabResult) => unitKey(r.unit) === unitKey(result.unit)
  const candidates = matches.filter(sameUnit)
  return candidates.length === 1 && !twins.some(sameUnit) ? { report, result: candidates[0] } : null
}

export function compareResult(
  current: ReportPosition,
  result: LabResult,
  reports: LabReport[],
  options: CompareOptions = {},
): Comparison | null {
  const found = findPrevious(current, result, current.results, reports, options)
  if (!found) return null
  const { report, result: previous } = found
  const sameLab = textKey(current.lab) !== '' && textKey(current.lab) === textKey(report.lab)
  const status = evaluate(previous)
  const comparison: Comparison = {
    reportId: report.id,
    day: report.day,
    ...(report.lab ? { lab: report.lab } : {}),
    result: previous,
    status,
    sameLab,
    mayDiffer: !sameLab,
  }

  const now = parseValue(result.valueText)
  const before = parseValue(previous.valueText)
  let base = before.kind === 'number' && unitKey(previous.unit) === unitKey(result.unit) ? before : null
  if (!base && before.kind === 'number' && previous.unit && result.unit) {
    const converted = options.convert?.({
      name: result.name, sample: result.sample, value: before.value, decimals: before.decimals,
      from: previous.unit, to: result.unit,
    })
    if (converted) {
      comparison.converted = { ...converted, unit: result.unit }
      base = { kind: 'number', ...converted }
    }
  }

  if (!sameLab) return comparison
  if (now.kind === 'number' && base) {
    // with a converted previous value, the coarser decimals: the others would come from rounding
    const pick = comparison.converted ? Math.min : Math.max
    const decimals = Math.min(pick(now.decimals, base.decimals), 15)
    const value = Number((now.value - base.value).toFixed(decimals)) || 0
    comparison.difference = { value, decimals, text: formatDifference(value, decimals) }
  }
  // across units that do not convert (% and /mm³) these are two measures: there was no change of group
  // with a sign or text there is no number to convert: it checks whether the units convert
  const convertible = before.kind !== 'number' && !!previous.unit && !!result.unit && !!options.convert?.({
    name: result.name, sample: result.sample, value: 1, from: previous.unit, to: result.unit,
  })
  const comparable = unitKey(previous.unit) === unitKey(result.unit) || !!comparison.converted || convertible
  if (comparable && groupOf(status) !== groupOf(evaluate(result))) comparison.previousGroup = groupOf(status)
  return comparison
}
