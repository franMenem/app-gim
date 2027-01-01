import { formatNumber } from './format'
import { unitKey } from './keys'
import { normalizeText, parseNumber, type ParsedNumber } from './numbers'

export interface Limit {
  value: number
  inclusive: boolean
  decimals: number
}

export type ParsedReference =
  | { kind: 'none' }
  | { kind: 'range'; min?: Limit; max?: Limit }
  /** The form is understood, but it remains to be chosen how some limit is read. */
  | { kind: 'ambiguous' }
  | { kind: 'text'; text: string }

export interface NumberToken {
  start: number
  end: number
  parsed: ParsedNumber
}

type Side = { side: 'min' | 'max'; inclusive: boolean }
const LOW: Side = { side: 'min', inclusive: true }
const HIGH: Side = { side: 'max', inclusive: true }

/** Closed grammar, over the text with each number (and its unit) replaced by "#". */
const FORMS: [string, Side[]][] = [
  ['(?:de )?# a #|# ?- ?#', [LOW, HIGH]],
  ['(?:hasta|menor o igual a) #|≤ ?#', [HIGH]],
  ['(?:menor (?:de|a|que)|inferior a) #|< ?#', [{ side: 'max', inclusive: false }]],
  ['(?:desde|mayor o igual a) #|≥ ?#', [LOW]],
  ['(?:mayor (?:de|a|que)|superior a) #|> ?#', [{ side: 'min', inclusive: false }]],
]
const PREFIX = '(?:(?:vn|vr|ref)(?:\\.? ?: ?|\\. ?| ))?'

/** If the row's unit comes after the number, where it ends; otherwise, `from`. */
function skipUnit(text: string, from: number, unit: string | undefined): number {
  const key = unitKey(unit && normalizeText(unit))
  if (!key) return from
  let start = from
  while (text[start] === ' ') start++
  if (start === from && /^\d/.test(key)) return from
  for (let end = text.length; end > start; end--) {
    if (text[end - 1] === ' ' || (end < text.length && !/[ -]/.test(text[end]))) continue
    if (unitKey(text.slice(start, end)) === key) return end
  }
  return from
}

/** The recognized form and where each number is. `null` if something is left over or missing. */
export function scanReference(
  refText: string,
  unit?: string,
): { sides: Side[]; tokens: NumberToken[] } | null {
  const text = normalizeText(refText)
  if (text.includes('#')) return null
  const tokens: NumberToken[] = []
  const digits = /\d+(?:[.,]\d+)*/g
  let skeleton = ''
  let position = 0
  for (let match = digits.exec(text); match; match = digits.exec(text)) {
    let between = text.slice(position, match.index)
    // A dash attached to the number is its sign, unless it is the only thing separating it from the previous one.
    const negative = between.endsWith('-') && (tokens.length === 0 || between.slice(0, -1).trim() !== '')
    if (negative) between = between.slice(0, -1)
    const start = match.index - (negative ? 1 : 0)
    const end = match.index + match[0].length
    const parsed = parseNumber(text.slice(start, end))
    if (!parsed) return null
    tokens.push({ start, end, parsed })
    skeleton += `${between}#`
    position = skipUnit(text, end, unit)
    digits.lastIndex = position
  }
  skeleton = (skeleton + text.slice(position)).replace(/ +/g, ' ').trim()
  for (const [pattern, sides] of FORMS) {
    if (new RegExp(`^${PREFIX}(?:${pattern})$`, 'i').test(skeleton)) return { sides, tokens }
  }
  return null
}

export function parseReference(refText: string | undefined, unit?: string): ParsedReference {
  if (!refText?.trim()) return { kind: 'none' }
  const scan = scanReference(refText, unit)
  if (!scan) return { kind: 'text', text: refText }
  const range: { kind: 'range'; min?: Limit; max?: Limit } = { kind: 'range' }
  for (const [index, { side, inclusive }] of scan.sides.entries()) {
    const { parsed } = scan.tokens[index]
    if (parsed.kind === 'ambiguous') return { kind: 'ambiguous' }
    range[side] = { value: parsed.value, decimals: parsed.decimals, inclusive }
  }
  return range
}

export const CANNOT_COMPARE = 'La app no puede comparar con esta referencia. La vas a ver completa.'

/** What is shown below the field. `null` if it is empty or there is a number to be chosen. */
export function describeReference(refText: string | undefined, unit?: string): string | null {
  const reference = parseReference(refText, unit)
  if (reference.kind === 'none' || reference.kind === 'ambiguous') return null
  if (reference.kind === 'text') return CANNOT_COMPARE
  const { min, max } = reference
  const show = (limit: Limit) => formatNumber(limit.value, limit.decimals)
  if (min && max) return `Se entiende: de ${show(min)} a ${show(max)}`
  if (min) return `Se entiende: ${min.inclusive ? 'desde' : 'más de'} ${show(min)}`
  return `Se entiende: ${max!.inclusive ? 'hasta' : 'menos de'} ${show(max!)}`
}

/** The numbers that belong to the unit: "mm3", "10^3", "10³", "10e9", "1,73 m2". */
const UNIT_NUMBERS = /(?:x ?)?10(?:\^\d+|e\d+|[³⁶⁹])|1[.,]73 ?m[2²]|([a-zµ])[23](?![\d.,])/gi

/** A reference with several bands ("Óptimo: menor de 100 · Límite: 130 a 159"): the app does not flag it. */
export function hasSeveralRanges(refText: string | undefined, unit?: string): boolean {
  return parseReference(refText, unit).kind === 'text' && (refText!.replace(UNIT_NUMBERS, '$1').match(/\d+(?:[.,]\d+)*/g)?.length ?? 0) >= 3
}
