/** Coma decimal y punto de miles. Sin `decimals`, los que el número tenga. */
export function formatNumber(value: number, decimals?: number): string {
  const absolute = Math.abs(value)
  const plain =
    decimals === undefined
      ? absolute.toLocaleString('en-US', { useGrouping: false, maximumSignificantDigits: 15 })
      : absolute.toFixed(decimals)
  const [whole, fraction] = plain.split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  const sign = value < 0 && /[1-9]/.test(plain) ? '-' : ''
  return sign + grouped + (fraction === undefined ? '' : `,${fraction}`)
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
