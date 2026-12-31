import { normalizeText, parseValue } from './numbers'

const grouped = (whole: string) => whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')

/** Coma decimal y punto de miles. Sin `decimals`, los que el número tenga. */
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
 * El valor de un resultado como se muestra: si es un número, con punto de miles y coma decimal, con las mismas cifras.
 * Los signos, los textos y lo que todavía es ambiguo van como están guardados.
 */
export function shownValue(valueText: string): string {
  const parsed = parseValue(valueText)
  if (parsed.kind !== 'number') return valueText
  const text = normalizeText(valueText).trim()
  // sobre las cifras escritas: pasar por un número las redondearía
  const digits = text.replace(/\D/g, '')
  const whole = digits.slice(0, digits.length - parsed.decimals)
  const fraction = digits.slice(whole.length)
  return (text.startsWith('-') ? '-' : '') + grouped(whole) + (fraction && `,${fraction}`)
}

/** "+17", "−19". El cero va sin signo. */
export function formatDifference(value: number, decimals: number): string {
  const digits = formatNumber(Math.abs(value), decimals)
  if (!/[1-9]/.test(digits)) return digits
  return (value > 0 ? '+' : '−') + digits
}

/** Lo que la app pasó a otra unidad, siempre dicho como cálculo suyo. */
export function convertedText({ value, decimals, unit }: { value: number; decimals: number; unit: string }): string {
  return `= ${formatNumber(value, decimals)} ${unit}, calculado por la app`
}

/** De "AAAA-MM-DD" a "DD/MM/AAAA". */
export function formatDay(day: string): string {
  return day.split('-').reverse().join('/')
}

/** "2 de junio", con el año si no es el de `today`. */
export function formatDayWords(day: string, today: string): string {
  const year = day.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric'
  // al mediodía, para que la zona horaria no corra el día
  return new Date(`${day}T12:00:00`).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year })
}
