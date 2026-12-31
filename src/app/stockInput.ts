/** What is typed in a supplement amount field, with a comma or a point as in "Comida". */
import { parseAmount } from '../domain/food/numbers'
import { hasTwoDecimals, isDose } from '../domain/stock'

export const parseStockAmount = parseAmount

export const DECIMALS_TEXT = 'Usá hasta 2 decimales.'

/** `undefined` if it works. `empty` is what is said if it is missing or not a number. */
export function amountError(value: number | undefined | 'invalid', empty: string): string | undefined {
  if (value === undefined || value === 'invalid') return empty
  return hasTwoDecimals(value) ? undefined : DECIMALS_TEXT
}

/** The dose also cannot be zero. */
export function doseError(value: number | undefined | 'invalid', empty: string): string | undefined {
  if (value === undefined || value === 'invalid' || value === 0) return empty
  return isDose(value) ? undefined : DECIMALS_TEXT
}
