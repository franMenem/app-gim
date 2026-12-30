export type Sign = '<' | '>' | '≤' | '≥'

/** La lectura de magnitud mayor ("6.500" como 6500) o menor (como 6,5). */
export type AmbiguityChoice = 'mayor' | 'menor'

export interface Reading {
  choice: AmbiguityChoice
  value: number
  decimals: number
  /** El texto que reemplaza al ambiguo; se vuelve a leer sin dudas. */
  text: string
}

/** 'punto': "6.500". 'coma-punto': "1,234.5". */
export type AmbiguityForm = 'punto' | 'coma-punto'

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
 * Unifica espacios raros y guiones tipográficos. Cambia un carácter por otro, así las posiciones
 * del resultado valen también en el texto original.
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
  return { kind: 'ambiguous', form, readings: [{ choice: 'mayor', ...big }, { choice: 'menor', ...small }] }
}

/** Un número solo, sin signo de comparación. `null` si no es un número. */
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
    // Un separador de miles no sigue a un 0 solo ni a más de tres cifras.
    if (fraction.length !== 3 || whole === '0' || whole.length > 3) return number(whole, fraction)
    return ambiguous('punto', read(sign, whole + fraction, ''), read(sign, whole, fraction))
  }
  if (/^\d{1,3}(\.\d{3}){2,}$/.test(body) || /^\d{1,3}(\.\d{3})+,\d+$/.test(body)) {
    const [whole, fraction] = body.split(',')
    return number(whole.replace(/\./g, ''), fraction)
  }
  const mixed = /^(\d{1,3}),(\d{3})\.(\d+)$/.exec(body)
  if (mixed) {
    const [, first, middle, last] = mixed
    return ambiguous('coma-punto', read(sign, first + middle, last), read(sign, first, middle + last))
  }
  return null
}

/** El valor de un resultado: número, número con signo, ambiguo o texto. */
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
