/** The values of an Open Food Facts product. People enter them: what cannot be true is discarded here. */
import { offId } from './barcode'
import { NAME_MAX, PORTION_MAX } from './customFood'
import type { FoodOption } from './search'

export type OffProduct = { code: string; name?: string; kcal: number; protein?: number; measure: 'g' | 'ml'
  portionGrams?: number; doubtful: boolean }

export type OffParsed = { kind: 'ok'; product: OffProduct } | { kind: 'noKcal'; name?: string }

const KCAL_MAX = 902
const PROTEIN_MAX = 100
const KJ_PER_KCAL = 4.184

type Fields = Record<string, unknown>

const fields = (value: unknown): Fields => (typeof value === 'object' && value !== null ? (value as Fields) : {})

/** A number, even if it comes as text. */
function number(value: unknown): number | undefined {
  if (typeof value !== 'number' && (typeof value !== 'string' || value.trim() === '')) return undefined
  const result = Number(value)
  return Number.isFinite(result) ? result : undefined
}

/** Without null characters or lone surrogates: the server rejects them and the entry would not upload. */
function text(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/[\u0000\p{Surrogate}]/gu, '').replace(/[\r\n\u2028\u2029]+/g, ' ').trim()
}

/** Cuts by whole characters. */
function cut(value: string): string {
  let result = ''
  for (const char of value) {
    if (result.length + char.length > NAME_MAX) break
    result += char
  }
  return result.trim()
}

function productName(product: Fields): string | undefined {
  const name = text(product.product_name_es) || text(product.product_name)
  if (name === '') return undefined // with only the brand there is no name: it is not prefilled into the label form
  const brand = text(product.brands).split(',')[0].trim()
  return cut(brand === '' ? name : `${name} · ${brand}`)
}

/** The kcal do not match the kJ, or are too far from those that come out of the macros. */
function isDoubtful(kcal: number, nutriments: Fields, protein: number | undefined, measure: 'g' | 'ml'): boolean {
  const differs = (other: number, ratio: number, floor: number) => {
    const gap = Math.abs(kcal - other)
    return gap > other * ratio && gap > floor
  }
  const printed = number(nutriments['energy-kcal_100g'])
  const kj = number(nutriments['energy-kj_100g'])
  if (printed !== undefined && kj !== undefined && differs(kj / KJ_PER_KCAL, 0.1, 5)) return true

  const carbs = number(nutriments.carbohydrates_100g)
  const fat = number(nutriments.fat_100g)
  if (protein === undefined || carbs === undefined || fat === undefined) return false
  const fromMacros = 4 * protein + 4 * carbs + 9 * fat
  // in liquids alcohol adds calories that are not macros: only too few calories is strange
  if (measure === 'ml' && kcal > fromMacros) return false
  return differs(fromMacros, 0.25, 20)
}

/** `raw` is the `product` object of the response, as it arrives. */
export function parseOffProduct(code: string, raw: unknown): OffParsed {
  const product = fields(raw)
  const nutriments = fields(product.nutriments)
  const name = productName(product)

  const kj = number(nutriments['energy-kj_100g'])
  const kcal = number(nutriments['energy-kcal_100g']) ?? (kj === undefined ? undefined : kj / KJ_PER_KCAL)
  if (kcal === undefined || kcal < 0 || kcal > KCAL_MAX) return { kind: 'noKcal', ...(name !== undefined && { name }) }

  const proteins = number(nutriments.proteins_100g)
  const protein = proteins !== undefined && proteins >= 0 && proteins <= PROTEIN_MAX ? proteins : undefined
  const serving = number(product.serving_quantity)
  const portionGrams = serving !== undefined && serving > 0 && serving <= PORTION_MAX ? serving : undefined
  const isLiquid = product.serving_quantity_unit === 'ml' || product.product_quantity_unit === 'ml' ||
    product.nutrition_data_per === '100ml'
  const measure = isLiquid ? 'ml' : 'g'

  return { kind: 'ok', product: { code, ...(name !== undefined && { name }), kcal, ...(protein !== undefined && { protein }),
    measure, ...(portionGrams !== undefined && { portionGrams }),
    doubtful: isDoubtful(kcal, nutriments, protein, measure) } }
}

export const fallbackName = (code: string): string => `Producto ${code}`

export const offPageUrl = (code: string): string => `https://world.openfoodfacts.org/product/${code}`

export function offOption({ code, name, kcal, protein, measure, portionGrams }: OffProduct): FoodOption {
  return { id: offId(code), name: name ?? fallbackName(code), kcal, ...(protein !== undefined && { protein }), measure,
    ...(portionGrams !== undefined && { unitName: 'porción/porciones', unitGrams: portionGrams }) }
}
