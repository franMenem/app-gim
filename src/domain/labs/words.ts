/** Un número escrito en palabras, para que dos lecturas de "6.500" no se confundan. */
const SMALL = [
  'cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece',
  'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós',
  'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve',
]
const TENS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa']
const HUNDREDS = [
  '', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos',
  'ochocientos', 'novecientos',
]

function whole(n: number): string {
  if (n < 30) return SMALL[n]
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ` y ${SMALL[n % 10]}` : '')
  if (n === 100) return 'cien'
  if (n < 1000) return join(HUNDREDS[Math.floor(n / 100)], n % 100)
  if (n < 1_000_000) {
    const thousands = Math.floor(n / 1000)
    return join(thousands === 1 ? 'mil' : `${before(thousands)} mil`, n % 1000)
  }
  const millions = Math.floor(n / 1_000_000)
  return join(millions === 1 ? 'un millón' : `${before(millions)} millones`, n % 1_000_000)
}

const join = (head: string, rest: number) => (rest ? `${head} ${whole(rest)}` : head)
/** "veintiún mil", "treinta y un mil". */
const before = (n: number) => whole(n).replace(/veintiuno$/, 'veintiún').replace(/uno$/, 'un')

export function numberWords(value: number): string | undefined {
  if (!Number.isFinite(value) || Math.abs(value) >= 1e9) return
  const [integer, fraction] = Math.abs(value)
    .toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 9 })
    .split('.')
  let words = whole(Number(integer))
  if (fraction) {
    // cada cero de adelante se dice: "cuatro coma cero cinco"
    const zeros = /^0*/.exec(fraction)![0].length
    words += ` coma ${[...Array<string>(zeros).fill('cero'), whole(Number(fraction))].join(' ')}`
  }
  return value < 0 ? `menos ${words}` : words
}
