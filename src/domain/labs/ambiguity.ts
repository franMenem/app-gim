import { parseValue, type AmbiguityChoice, type AmbiguityForm } from './numbers'
import { scanReference } from './reference'

export interface AmbiguousRow {
  valueText: string
  refText?: string
  unit?: string
}

export interface RowAmbiguity {
  form: AmbiguityForm
  /** The number being asked about, as written. */
  token: string
  /** The choice applies to the value and also to the reference. */
  both: boolean
  /** How much that number is worth with each choice, in the order of `options`. */
  values: number[]
  /** How the row ends up with each choice, the larger one first. */
  options: { choice: AmbiguityChoice; valueText: string; refText?: string }[]
}

/** The row's numbers to be chosen: the value and, if the reference is understood, its limits. */
function pending({ valueText, refText, unit }: AmbiguousRow) {
  const value = parseValue(valueText)
  const tokens = refText ? (scanReference(refText, unit)?.tokens ?? []) : []
  const limits = tokens.flatMap(({ start, end, parsed }) =>
    parsed.kind === 'ambiguous' ? [{ start, end, parsed }] : [],
  )
  const forms = [value, ...limits.map((limit) => limit.parsed)].flatMap((p) =>
    p.kind === 'ambiguous' ? [p.form] : [],
  )
  return { value, limits, form: forms[0] as AmbiguityForm | undefined }
}

/**
 * Applies the choice at once to the value and to the limits of the same form. If a different form
 * is left, `rowAmbiguity` asks again, about that one.
 */
export function resolveAmbiguity<T extends AmbiguousRow>(row: T, choice: AmbiguityChoice): T {
  const { value, limits, form } = pending(row)
  if (!form) return row
  const index = choice === 'larger' ? 0 : 1
  const resolved = { ...row }
  if (value.kind === 'ambiguous' && value.form === form) resolved.valueText = value.readings[index].text
  // From back to front, so that the earlier positions stay valid.
  for (const { start, end, parsed } of [...limits].reverse()) {
    if (parsed.form !== form) continue
    const text = resolved.refText!
    resolved.refText = text.slice(0, start) + parsed.readings[index].text + text.slice(end)
  }
  return resolved
}

export function rowAmbiguity(row: AmbiguousRow): RowAmbiguity | null {
  const { value, limits, form } = pending(row)
  if (!form) return null
  const inValue = value.kind === 'ambiguous' && value.form === form
  const limit = limits.find((found) => found.parsed.form === form)
  const { readings } = inValue ? value : limit!.parsed
  const token = inValue
    ? row.valueText.trim().replace(/^[<>≤≥]\s*/, '')
    : row.refText!.slice(limit!.start, limit!.end)
  return {
    form,
    token,
    both: inValue && limit !== undefined,
    values: readings.map((reading) => reading.value),
    options: (['larger', 'smaller'] as const).map((choice) => {
      const { valueText, refText } = resolveAmbiguity(row, choice)
      return { choice, valueText, ...(refText === undefined ? {} : { refText }) }
    }),
  }
}
