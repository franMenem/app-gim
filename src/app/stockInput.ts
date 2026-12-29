/** Lo escrito en un campo de cantidad de suplementos, con coma o punto como en Comida. */
import { parseAmount } from '../domain/food/numbers'
import { hasTwoDecimals, isDose } from '../domain/stock'

export const parseStockAmount = parseAmount

export const DECIMALS_TEXT = 'Usá hasta 2 decimales.'

/** `undefined` si sirve. `empty` es lo que se dice si falta o no es un número. */
export function amountError(value: number | undefined | 'invalid', empty: string): string | undefined {
  if (value === undefined || value === 'invalid') return empty
  return hasTwoDecimals(value) ? undefined : DECIMALS_TEXT
}

/** La dosis además no puede ser cero. */
export function doseError(value: number | undefined | 'invalid', empty: string): string | undefined {
  if (value === undefined || value === 'invalid' || value === 0) return empty
  return isDose(value) ? undefined : DECIMALS_TEXT
}
