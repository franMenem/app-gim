import type { CustomFood } from '../types'
import { formatExact, parseAmount } from './numbers'

export const NAME_MAX = 80
export const PORTION_MAX = 2000
const KCAL_MAX = 902
const PROTEIN_MAX = 100
/** Margen para el error de coma flotante: justo en el límite entra. */
const EPSILON = 1e-9

/** Los valores cada 100 g, sin redondear. `undefined` si el alimento no se puede usar. */
export function per100(food: Pick<CustomFood, 'basis' | 'kcal' | 'protein' | 'portionGrams'>): { kcal: number; protein?: number } | undefined {
  const size = food.basis === 'hundred' ? 100 : food.basis === 'portion' ? food.portionGrams : undefined
  if (!size) return undefined
  const scale = (value: number) => (value * 100) / size
  return { kcal: scale(food.kcal), ...(food.protein !== undefined && { protein: scale(food.protein) }) }
}

/** El formulario tal como se escribe. */
export type CustomDraft = { name: string; basis: CustomFood['basis']; portion: string; kcal: string; protein: string;
  measure: CustomFood['measure'] }

export type CustomFoodData = Pick<CustomFood, 'name' | 'basis' | 'kcal' | 'protein' | 'portionGrams' | 'measure'>

export type CustomFoodResult =
  | { ok: true; food: CustomFoodData }
  | { ok: false; field: 'name' | 'portion' | 'kcal' | 'protein'; error: string }

/** Lo guardado, para editarlo viendo lo mismo que se escribió. */
export function customDraft(food: CustomFood): CustomDraft {
  const text = (value: number | undefined) => (value === undefined ? '' : formatExact(value))
  return { name: food.name, basis: food.basis, portion: text(food.portionGrams), kcal: text(food.kcal),
    protein: text(food.protein), measure: food.measure }
}

export function validateCustomFood(draft: CustomDraft): CustomFoodResult {
  const fail = (field: 'name' | 'portion' | 'kcal' | 'protein', error: string): CustomFoodResult => ({ ok: false, field, error })
  const name = draft.name.trim()
  if (name === '') return fail('name', 'Escribí un nombre.')
  if (name.length > NAME_MAX) return fail('name', `El nombre puede tener hasta ${NAME_MAX} caracteres.`)

  const portion = parseAmount(draft.portion)
  if (portion === undefined && draft.basis === 'portion') return fail('portion', 'Escribí el tamaño de la porción.')
  if (portion !== undefined && (portion === 'invalid' || portion <= 0 || portion > PORTION_MAX))
    return fail('portion', 'La porción tiene que ser mayor que 0 y de hasta 2.000.')

  const kcal = parseAmount(draft.kcal)
  if (kcal === undefined) return fail('kcal', 'Escribí las calorías.')
  if (kcal === 'invalid') return fail('kcal', 'Escribí un número.')
  const protein = parseAmount(draft.protein)
  if (protein === 'invalid') return fail('protein', 'Escribí un número.')

  // Se guarda lo que dice la etiqueta; los límites se miran cada 100 g.
  const food: CustomFoodData = { name, basis: draft.basis, kcal, ...(protein !== undefined && { protein }),
    ...(portion !== undefined && { portionGrams: portion }), measure: draft.measure }
  const values = per100(food)!
  if (values.kcal > KCAL_MAX + EPSILON)
    return fail('kcal', 'Es más que el aceite puro. Fijate de copiar las kcal y no los kJ.')
  if (values.protein !== undefined && values.protein > PROTEIN_MAX + EPSILON)
    return fail('protein', 'No puede haber más de 100 g de proteína cada 100 g.')
  return { ok: true, food }
}
