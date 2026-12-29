/** Punto seguido de tres cifras: miles, salvo que el número empiece con cero. */
const THOUSANDS = /^[1-9]\d*(\.\d{3})+(,\d*)?$/
const DECIMAL = /^\d+([.,]\d*)?$/

/** Lo escrito en un campo de Comida. `undefined` si está vacío; nunca negativo. */
export function parseAmount(input: string): number | undefined | 'invalid' {
  let text = input.trim()
  if (text === '') return undefined
  if (THOUSANDS.test(text)) text = text.replace(/\./g, '')
  else if (!DECIMAL.test(text)) return 'invalid'
  return Number(text.replace(',', '.'))
}

/** Con punto de miles, coma decimal y todos los decimales que tenga. */
export function formatExact(n: number): string {
  const [whole, decimals] = String(n).split('.')
  // A mano: `Intl` en español no agrupa los números de cuatro cifras.
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return decimals ? `${grouped},${decimals}` : grouped
}

export const formatInt = (n: number): string => formatExact(Math.round(n))

/** Hasta dos decimales. */
export const formatAmount = (n: number): string => formatExact(Math.round(n * 100) / 100)
