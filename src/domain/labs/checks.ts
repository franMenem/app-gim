import { rowAmbiguity } from './ambiguity'
import { findPrevious, nearestMatches, type CompareOptions, type ReportPosition } from './compare'
import { unitKey, textKey } from './keys'
import { parseValue } from './numbers'
import { parseReference } from './reference'
import { evaluate, groupOf } from './status'
import type { LabReport, LabResult } from './types'

export type CheckCode =
  // They warn and let you continue.
  | 'far-from-range'
  | 'big-change'
  | 'missing-unit'
  | 'review-lab-mark'
  | 'duplicate-row'
  // They block.
  | 'ambiguous-number'
  | 'missing-alert'
  | 'inverted-limits'
  | 'missing-name'
  | 'future-date'
  | 'missing-date'

export interface LabIssue {
  code: CheckCode
  level: 'warn' | 'block'
  /** No row when it concerns the whole report. */
  rowId?: string
}

const BLOCKING: CheckCode[] = [
  'ambiguous-number', 'missing-alert', 'inverted-limits', 'missing-name', 'future-date', 'missing-date',
]

const issue = (code: CheckCode, rowId?: string): LabIssue => ({
  code,
  level: BLOCKING.includes(code) ? 'block' : 'warn',
  ...(rowId === undefined ? {} : { rowId }),
})

export const hasBlocking = (issues: LabIssue[]) => issues.some((i) => i.level === 'block')

/** With a minimum margin, so floating point does not hide an exact "10 times". */
const tenTimes = (big: number, small: number) => big >= small * 10 * (1 - 1e-9)

function farFromRange(row: LabResult): boolean {
  const value = parseValue(row.valueText)
  const reference = parseReference(row.refText, row.unit)
  if (reference.kind !== 'range' || (value.kind !== 'number' && value.kind !== 'signed')) return false
  const { min, max } = reference
  if (min && max && min.value > max.value) return false
  const sign = value.kind === 'signed' ? value.sign : undefined
  const high = sign !== '<' && sign !== '≤' && !!max && max.value > 0 && tenTimes(value.value, max.value)
  const low = sign !== '>' && sign !== '≥' && !!min && min.value > 0 && tenTimes(min.value, value.value)
  return high || low
}

function bigChange(row: LabResult, previous: LabResult, compare: CompareOptions = {}): boolean {
  const now = parseValue(row.valueText)
  const before = parseValue(previous.valueText)
  if (now.kind !== 'number' || before.kind !== 'number') return false
  let earlier: number | undefined = before.value
  if (unitKey(row.unit) !== unitKey(previous.unit)) {
    earlier = compare.convert?.({
      name: row.name, sample: row.sample, value: before.value, from: previous.unit ?? '', to: row.unit ?? '',
    })?.value
  }
  if (earlier === undefined || now.value <= 0 || earlier <= 0) return false
  return tenTimes(now.value, earlier) || tenTimes(earlier, now.value)
}

/** The checks on data entry. A row without a value is not saved, so it is not checked. */
export function checkReport(
  draft: ReportPosition,
  context: { today: string; reports: LabReport[]; compare?: CompareOptions },
): LabIssue[] {
  const { today, reports, compare } = context
  const issues: LabIssue[] = []
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.day)) issues.push(issue('missing-date'))
  else if (draft.day > today) issues.push(issue('future-date'))

  const rows = draft.results.filter((row) => row.valueText.trim() !== '')
  const seen = new Set<string>()
  for (const row of rows) {
    const add = (code: CheckCode) => issues.push(issue(code, row.id))
    const reference = parseReference(row.refText, row.unit)

    if (rowAmbiguity(row)) add('ambiguous-number')
    if (row.labMark?.trim()) {
      if (row.labAlert === undefined) add('missing-alert')
      const status = evaluate(row)
      if (status === 'no-ref' || groupOf(status) === 'within') add('review-lab-mark')
    }
    if (reference.kind === 'range' && reference.min && reference.max && reference.min.value > reference.max.value) {
      add('inverted-limits')
    }
    if (!textKey(row.name)) {
      add('missing-name')
      continue
    }

    const key = `${textKey(compare?.nameKey?.(row.name, row.sample) ?? row.name)}|${row.sample}|${unitKey(row.unit)}`
    if (seen.has(key)) add('duplicate-row')
    seen.add(key)

    if (farFromRange(row)) add('far-from-range')
    const previous = findPrevious(draft, row, rows, reports, compare)
    if (previous && bigChange(row, previous.result, compare)) add('big-change')
    if (!unitKey(row.unit) && nearestMatches(draft, row, reports, compare)?.matches.some((m) => unitKey(m.unit))) {
      add('missing-unit')
    }
  }
  return issues
}
