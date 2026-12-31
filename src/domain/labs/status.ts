import { textKey } from './keys'
import { parseValue, type ParsedValue } from './numbers'
import { parseReference, type Limit } from './reference'
import type { LabResult } from './types'

export type LabStatus = 'within' | 'above' | 'below' | 'compare' | 'match' | 'no-ref'
export type LabGroup = 'outside' | 'compare' | 'no-ref' | 'within'

export const STATUS_LABEL: Record<LabStatus, string> = {
  within: 'Dentro del rango',
  above: '↑ Por encima',
  below: '↓ Por debajo',
  compare: 'Compará vos',
  match: 'Coincide con la referencia',
  'no-ref': 'Sin referencia',
}

const GROUP: Record<LabStatus, LabGroup> = {
  within: 'within', match: 'within', above: 'outside', below: 'outside', compare: 'compare', 'no-ref': 'no-ref',
}

export const groupOf = (status: LabStatus): LabGroup => GROUP[status]

/** All the possible values of a result; an "open" end is left out. */
function interval(value: Extract<ParsedValue, { kind: 'number' | 'signed' }>, min?: Limit) {
  const point = { lo: value.value, loOpen: false, hi: value.value, hiOpen: false }
  if (value.kind === 'number') return point
  if (value.sign === '>' || value.sign === '≥') return { ...point, loOpen: value.sign === '>', hi: Infinity, hiOpen: true }
  // With a range that starts at 0, "<5" does not go below 0.
  const fromZero = min?.value === 0
  return { lo: fromZero ? 0 : -Infinity, loOpen: !fromZero, hi: value.value, hiOpen: value.sign === '<' }
}

export function evaluate(result: Pick<LabResult, 'valueText' | 'refText' | 'unit'>): LabStatus {
  const { valueText, refText = '', unit } = result
  const reference = parseReference(refText, unit)
  if (reference.kind === 'none') return 'no-ref'
  const value = parseValue(valueText)
  if (reference.kind === 'text') {
    const same = !/\d/.test(valueText + refText) && textKey(valueText) !== '' && textKey(valueText) === textKey(refText)
    return same ? 'match' : 'compare'
  }
  if (reference.kind === 'ambiguous' || value.kind === 'text' || value.kind === 'ambiguous') return 'compare'

  const { min, max } = reference
  if (min && max && min.value > max.value) return 'compare'
  const { lo, loOpen, hi, hiOpen } = interval(value, min)
  if (lo > hi || (lo === hi && (loOpen || hiOpen))) return 'compare'

  if (max && (lo > max.value || (lo === max.value && (loOpen || !max.inclusive)))) return 'above'
  if (min && (hi < min.value || (hi === min.value && (hiOpen || !min.inclusive)))) return 'below'
  const overMin = !min || lo > min.value || (lo === min.value && (min.inclusive || loOpen))
  const underMax = !max || hi < max.value || (hi === max.value && (max.inclusive || hiOpen))
  return overMin && underMax ? 'within' : 'compare'
}

const ORDER: Record<LabGroup, number> = { outside: 1, compare: 2, 'no-ref': 3, within: 4 }
const rank = (result: LabResult) => (result.labAlert ? 0 : ORDER[groupOf(evaluate(result))])

/** Lab alert, out of range, compare, no reference, within range; within each group, as they were entered. */
export function sortResults(results: LabResult[]): LabResult[] {
  return [...results].sort((a, b) => rank(a) - rank(b))
}

export interface LabSummary {
  outside: number
  compare: number
  noRef: number
  within: number
  hasAlert: boolean
}

export function summarize(results: LabResult[]): LabSummary {
  const groups = results.map((result) => groupOf(evaluate(result)))
  const count = (group: LabGroup) => groups.filter((g) => g === group).length
  return {
    outside: count('outside'),
    compare: count('compare'),
    noRef: count('no-ref'),
    within: count('within'),
    hasAlert: results.some((result) => result.labAlert === true),
  }
}

/** Which notice goes above the results: the alert one replaces the general one. */
export function warningKind(results: LabResult[]): 'alert' | 'review' | null {
  const { hasAlert, outside, compare } = summarize(results)
  if (hasAlert) return 'alert'
  return outside + compare > 0 ? 'review' : null
}
