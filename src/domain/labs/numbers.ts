export type Sign = '<' | '>' | '≤' | '≥'

/** The reading with the larger magnitude ("6.500" as 6500) or the smaller one (as 6.5). */
export type AmbiguityChoice = 'larger' | 'smaller'

export interface Reading {
  choice: AmbiguityChoice
  value: number
  decimals: number
  /** The text that replaces the ambiguous one; it is read again without any doubt. */
  text: string
}

/** 'dot': "6.500". 'comma-dot': "1,234.5". */
export type AmbiguityForm = 'dot' | 'comma-dot'

export interface AmbiguousNumber {
  kind: 'ambiguous'
  form: AmbiguityForm
  readings: [Reading, Reading]
}

export type ParsedNumber = { kind: 'number'; value: number; decimals: number } | AmbiguousNumber

export type ParsedValue =
  | { kind: 'number'; value: number; decimals: number }
  | { kind: 'signed'; sign: Sign; value: number; decimals: number }
  | (AmbiguousNumber & { sign?: Sign })
  | { kind: 'text'; text: string }

/**
 * Unifies odd spaces and typographic dashes. It swaps one character for another, so the positions
 * of the result are also valid in the original text.
 */
export function normalizeText(text: string): string {
  return text.replace(/[\s\u200B-\u200D\u2060]/g, ' ').replace(/[‐-―−﹘﹣－]/g, '-')
}

const read = (sign: string, whole: string, fraction: string) => {
  const value = Number(`${sign}${whole}.${fraction || '0'}`)
  return {
    value: value === 0 ? 0 : value,
    decimals: fraction.length,
    text: sign + whole + (fraction ? `,${fraction}` : ''),
  }
}

function ambiguous(form: AmbiguityForm, a: ReturnType<typeof read>, b: ReturnType<typeof read>): ParsedNumber {
  if (a.value === b.value) return { kind: 'number', value: b.value, decimals: b.decimals }
  const [big, small] = Math.abs(a.value) > Math.abs(b.value) ? [a, b] : [b, a]
  return { kind: 'ambiguous', form, readings: [{ choice: 'larger', ...big }, { choice: 'smaller', ...small }] }
}

/** A lone number, without a comparison sign. `null` if it is not a number. */
export function parseNumber(token: string): ParsedNumber | null {
  const match = /^(-?)(\d[\d.,]*)$/.exec(token)
  if (!match) return null
  const [, sign, body] = match
  if (!Number.isFinite(Number(body.replace(/[.,]/g, '')))) return null
  const number = (whole: string, fraction = ''): ParsedNumber => {
    const { value, decimals } = read(sign, whole, fraction)
    return { kind: 'number', value, decimals }
  }

  if (/^\d+(,\d+)?$/.test(body)) {
    const [whole, fraction] = body.split(',')
    return number(whole, fraction)
  }
  if (/^\d+\.\d+$/.test(body)) {
    const [whole, fraction] = body.split('.')
    // A thousands separator does not follow a lone 0 or more than three digits.
    if (fraction.length !== 3 || whole === '0' || whole.length > 3) return number(whole, fraction)
    return ambiguous('dot', read(sign, whole + fraction, ''), read(sign, whole, fraction))
  }
  if (/^\d{1,3}(\.\d{3}){2,}$/.test(body) || /^\d{1,3}(\.\d{3})+,\d+$/.test(body)) {
    const [whole, fraction] = body.split(',')
    return number(whole.replace(/\./g, ''), fraction)
  }
  const mixed = /^(\d{1,3}),(\d{3})\.(\d+)$/.exec(body)
  if (mixed) {
    const [, first, middle, last] = mixed
    return ambiguous('comma-dot', read(sign, first + middle, last), read(sign, first, middle + last))
  }
  return null
}

/** The value of a result: number, number with a sign, ambiguous or text. */
export function parseValue(input: string): ParsedValue {
  const match = /^([<>≤≥])? *(.*)$/.exec(normalizeText(input).trim())
  const sign = match?.[1] as Sign | undefined
  const parsed = match && parseNumber(match[2])
  if (!parsed) return { kind: 'text', text: input.trim() }
  if (!sign) return parsed
  if (parsed.kind === 'number') return { ...parsed, kind: 'signed', sign }
  const [big, small] = parsed.readings
  return {
    ...parsed,
    sign,
    readings: [{ ...big, text: sign + big.text }, { ...small, text: sign + small.text }],
  }
}
