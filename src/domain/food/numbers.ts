/** A dot followed by three digits: thousands, unless the number starts with zero. */
const THOUSANDS = /^[1-9]\d*(\.\d{3})+(,\d*)?$/
const DECIMAL = /^\d+([.,]\d*)?$/

/** What is typed into a Food field. `undefined` if empty; never negative. */
export function parseAmount(input: string): number | undefined | 'invalid' {
  let text = input.trim()
  if (text === '') return undefined
  if (THOUSANDS.test(text)) text = text.replace(/\./g, '')
  else if (!DECIMAL.test(text)) return 'invalid'
  return Number(text.replace(',', '.'))
}

/** With a thousands dot, a decimal comma and all the decimals it has. */
export function formatExact(n: number): string {
  const [whole, decimals] = String(n).split('.')
  // By hand: `Intl` in Spanish does not group four-digit numbers.
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return decimals ? `${grouped},${decimals}` : grouped
}

export const formatInt = (n: number): string => formatExact(Math.round(n))

/** Up to two decimals. */
export const formatAmount = (n: number): string => formatExact(Math.round(n * 100) / 100)
