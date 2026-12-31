import { normalizeText, parseValue } from './numbers'

const grouped = (whole: string) => whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')

/** Decimal comma and thousands dot. Without `decimals`, those the number has. */
export function formatNumber(value: number, decimals?: number): string {
  const absolute = Math.abs(value)
  const plain =
    decimals === undefined
      ? absolute.toLocaleString('en-US', { useGrouping: false, maximumSignificantDigits: 15 })
      : absolute.toFixed(decimals)
  const [whole, fraction] = plain.split('.')
  const sign = value < 0 && /[1-9]/.test(plain) ? '-' : ''
  return sign + grouped(whole) + (fraction === undefined ? '' : `,${fraction}`)
}

/**
 * The value of a result as it is shown: if it is a number, with a thousands dot and a decimal comma, with the same
 * digits. Signs, texts and what is still ambiguous go as they are stored.
 */
export function shownValue(valueText: string): string {
  const parsed = parseValue(valueText)
  if (parsed.kind !== 'number') return valueText
  const text = normalizeText(valueText).trim()
  // on the digits as written: going through a number would round them
  const digits = text.replace(/\D/g, '')
  const whole = digits.slice(0, digits.length - parsed.decimals)
  const fraction = digits.slice(whole.length)
  return (text.startsWith('-') ? '-' : '') + grouped(whole) + (fraction && `,${fraction}`)
}

/** "+17", "−19". Zero has no sign. */
export function formatDifference(value: number, decimals: number): string {
  const digits = formatNumber(Math.abs(value), decimals)
  if (!/[1-9]/.test(digits)) return digits
  return (value > 0 ? '+' : '−') + digits
}

/** What the app converted to another unit, always stated as its own calculation. */
export function convertedText({ value, decimals, unit }: { value: number; decimals: number; unit: string }): string {
  return `= ${formatNumber(value, decimals)} ${unit}, calculado por la app`
}

/** From "AAAA-MM-DD" to "DD/MM/AAAA". */
export function formatDay(day: string): string {
  return day.split('-').reverse().join('/')
}

/** "2 de junio", with the year if it is not that of `today`. */
export function formatDayWords(day: string, today: string): string {
  const year = day.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric'
  // at noon, so that the time zone does not shift the day
  return new Date(`${day}T12:00:00`).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year })
}
