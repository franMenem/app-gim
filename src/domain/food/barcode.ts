/** El código de barras de un producto. Tiene una sola forma escrita, venga de la cámara, la foto o el teclado. */
export type Barcode = { kind: 'product'; code: string } | { kind: 'store' } | { kind: 'invalid' }

/** El dígito de control de EAN-13, EAN-8 y UPC-A: desde la derecha, los demás pesan 3, 1, 3, 1… */
function hasValidCheckDigit(code: string): boolean {
  const digits = [...code].map(Number)
  const check = digits.pop()!
  const sum = digits.reverse().reduce((total, digit, i) => total + digit * (i % 2 === 0 ? 3 : 1), 0)
  return (10 - (sum % 10)) % 10 === check
}

export function readBarcode(input: string): Barcode {
  const typed = input.replace(/\s/g, '')
  if (!/^(\d{8}|\d{12}|\d{13})$/.test(typed) || !hasValidCheckDigit(typed)) return { kind: 'invalid' }
  // UPC-A son 12 cifras: es un EAN-13 con un 0 adelante
  const code = typed.length === 12 ? `0${typed}` : typed
  // Los que empiezan con 2 son del comercio (los de balanza llevan el peso adentro); en UPC-A quedan como "02".
  if (code.startsWith('2') || (code.length === 13 && code.startsWith('02'))) return { kind: 'store' }
  return { kind: 'product', code }
}

/** El alimento propio cargado para un código. */
export const eanId = (code: string): string => `ean:${code}`

/** Lo anotado desde Open Food Facts. */
export const offId = (code: string): string => `off:${code}`

/** El código de un `off:`; `undefined` para cualquier otro alimento. */
export function offCode(foodId: string): string | undefined {
  return foodId.startsWith('off:') ? foodId.slice('off:'.length) : undefined
}
