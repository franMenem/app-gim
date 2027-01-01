/** A product's barcode. It has a single written form, whether it comes from the camera, the photo or the keyboard. */
export type Barcode = { kind: 'product'; code: string } | { kind: 'store' } | { kind: 'invalid' }

/** The check digit of EAN-13, EAN-8 and UPC-A: from the right, the others weigh 3, 1, 3, 1… */
function hasValidCheckDigit(code: string): boolean {
  const digits = [...code].map(Number)
  const check = digits.pop()!
  const sum = digits.reverse().reduce((total, digit, i) => total + digit * (i % 2 === 0 ? 3 : 1), 0)
  return (10 - (sum % 10)) % 10 === check
}

export function readBarcode(input: string): Barcode {
  const typed = input.replace(/\s/g, '')
  if (!/^(\d{8}|\d{12}|\d{13})$/.test(typed) || !hasValidCheckDigit(typed)) return { kind: 'invalid' }
  // UPC-A is 12 digits: it is an EAN-13 with a leading 0
  const code = typed.length === 12 ? `0${typed}` : typed
  // Those starting with 2 are the store's own (scale labels carry the weight inside); in UPC-A they become "02".
  if (code.startsWith('2') || (code.length === 13 && code.startsWith('02'))) return { kind: 'store' }
  return { kind: 'product', code }
}

/** The custom food saved for a code. */
export const eanId = (code: string): string => `ean:${code}`

/** What was logged from Open Food Facts. */
export const offId = (code: string): string => `off:${code}`

/** The code of an `off:`; `undefined` for any other food. */
export function offCode(foodId: string): string | undefined {
  return foodId.startsWith('off:') ? foodId.slice('off:'.length) : undefined
}
