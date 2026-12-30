import { rowAmbiguity } from './ambiguity'
import { findPrevious, nearestMatches, type CompareOptions, type ReportPosition } from './compare'
import { unitKey, textKey } from './keys'
import { parseValue } from './numbers'
import { parseReference } from './reference'
import { evaluate, groupOf } from './status'
import type { LabReport, LabResult } from './types'

export type CheckCode =
  // Avisan y dejan seguir.
  | 'valor-lejos-del-rango'
  | 'cambio-grande'
  | 'falta-unidad'
  | 'marca-revisar'
  | 'renglon-repetido'
  // Bloquean.
  | 'numero-ambiguo'
  | 'falta-alerta'
  | 'limites-invertidos'
  | 'sin-nombre'
  | 'fecha-futura'
  | 'falta-fecha'

export interface LabIssue {
  code: CheckCode
  level: 'warn' | 'block'
  /** Sin renglón cuando es del análisis entero. */
  rowId?: string
}

const BLOCKING: CheckCode[] = [
  'numero-ambiguo', 'falta-alerta', 'limites-invertidos', 'sin-nombre', 'fecha-futura', 'falta-fecha',
]

const issue = (code: CheckCode, rowId?: string): LabIssue => ({
  code,
  level: BLOCKING.includes(code) ? 'block' : 'warn',
  ...(rowId === undefined ? {} : { rowId }),
})

export const hasBlocking = (issues: LabIssue[]) => issues.some((i) => i.level === 'block')

/** Con un margen mínimo, para que la coma flotante no esconda un "10 veces" justo. */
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

/** Los controles al cargar. Un renglón sin valor no se guarda, así que no se controla. */
export function checkReport(
  draft: ReportPosition,
  context: { today: string; reports: LabReport[]; compare?: CompareOptions },
): LabIssue[] {
  const { today, reports, compare } = context
  const issues: LabIssue[] = []
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.day)) issues.push(issue('falta-fecha'))
  else if (draft.day > today) issues.push(issue('fecha-futura'))

  const rows = draft.results.filter((row) => row.valueText.trim() !== '')
  const seen = new Set<string>()
  for (const row of rows) {
    const add = (code: CheckCode) => issues.push(issue(code, row.id))
    const reference = parseReference(row.refText, row.unit)

    if (rowAmbiguity(row)) add('numero-ambiguo')
    if (row.labMark?.trim()) {
      if (row.labAlert === undefined) add('falta-alerta')
      const status = evaluate(row)
      if (status === 'no-ref' || groupOf(status) === 'within') add('marca-revisar')
    }
    if (reference.kind === 'range' && reference.min && reference.max && reference.min.value > reference.max.value) {
      add('limites-invertidos')
    }
    if (!textKey(row.name)) {
      add('sin-nombre')
      continue
    }

    const key = `${textKey(compare?.nameKey?.(row.name, row.sample) ?? row.name)}|${row.sample}|${unitKey(row.unit)}`
    if (seen.has(key)) add('renglon-repetido')
    seen.add(key)

    if (farFromRange(row)) add('valor-lejos-del-rango')
    const previous = findPrevious(draft, row, rows, reports, compare)
    if (previous && bigChange(row, previous.result, compare)) add('cambio-grande')
    if (!unitKey(row.unit) && nearestMatches(draft, row, reports, compare)?.matches.some((m) => unitKey(m.unit))) {
      add('falta-unidad')
    }
  }
  return issues
}
