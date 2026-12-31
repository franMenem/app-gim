import { parseValue, type AmbiguityChoice, type AmbiguityForm } from './numbers'
import { scanReference } from './reference'

export interface AmbiguousRow {
  valueText: string
  refText?: string
  unit?: string
}

export interface RowAmbiguity {
  form: AmbiguityForm
  /** El número por el que se pregunta, como está escrito. */
  token: string
  /** La elección vale para el valor y también para la referencia. */
  both: boolean
  /** Cuánto vale ese número con cada elección, en el orden de `options`. */
  values: number[]
  /** Cómo queda el renglón con cada elección, primero la mayor. */
  options: { choice: AmbiguityChoice; valueText: string; refText?: string }[]
}

/** Los números por elegir del renglón: el valor y, si la referencia se entiende, sus límites. */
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
 * Aplica la elección de una vez al valor y a los límites de la misma forma. Si quedara otra forma
 * distinta, `rowAmbiguity` vuelve a preguntar por ella.
 */
export function resolveAmbiguity<T extends AmbiguousRow>(row: T, choice: AmbiguityChoice): T {
  const { value, limits, form } = pending(row)
  if (!form) return row
  const index = choice === 'larger' ? 0 : 1
  const resolved = { ...row }
  if (value.kind === 'ambiguous' && value.form === form) resolved.valueText = value.readings[index].text
  // De atrás para adelante, para que las posiciones anteriores sigan valiendo.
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
