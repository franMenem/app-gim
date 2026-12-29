import type { FoodEntry } from '../types'
import { formatAmount, formatInt, parseAmount } from './numbers'
import type { FoodOption, LastAmount } from './search'

export const GRAMS_MAX = 5000
const UNIT_STEP = 0.5
const GRAMS_STEP = 10

export type AmountMode = 'units' | 'grams'
/** `text` es lo que muestra el campo; `grams`, la cantidad exacta que representa (falta si no es un número). */
export type Amount = { mode: AmountMode; text: string; grams?: number; unitGrams?: number }

const factor = (amount: Amount): number => (amount.mode === 'units' ? amount.unitGrams! : 1)

function build(mode: AmountMode, grams: number, unitGrams: number | undefined): Amount {
  const amount: Amount = { mode, text: '', grams, ...(unitGrams !== undefined && { unitGrams }) }
  return { ...amount, text: formatAmount(grams / factor(amount)) }
}

/** La última usada; si no hay, 1 unidad o 100 g. */
export function startAmount(option: FoodOption, last?: LastAmount): Amount {
  const { unitGrams } = option
  if (unitGrams !== undefined && (!last || last.units !== undefined))
    return build('units', (last?.units ?? 1) * unitGrams, unitGrams)
  return build('grams', last?.grams ?? 100, unitGrams)
}

export function setAmountText(amount: Amount, text: string): Amount {
  const value = parseAmount(text)
  return { ...amount, text, grams: typeof value === 'number' ? value * factor(amount) : undefined }
}

/** La cantidad escrita, contada con la unidad de ahora; `undefined` si era por unidades y ya no se puede. */
export function keptAmount(kept: Amount, option: FoodOption): Amount | undefined {
  const { unitGrams } = option
  if (kept.mode === 'grams') return { ...kept, unitGrams }
  if (unitGrams === undefined) return undefined
  return { ...kept, unitGrams, grams: kept.grams === undefined ? undefined : (kept.grams / kept.unitGrams!) * unitGrams }
}

/** Convierte lo que se ve y deja los gramos exactos como estaban. `'units'` solo si hay unidad. */
export function switchMode(amount: Amount, mode: AmountMode): Amount {
  if (amount.grams === undefined) return setAmountText({ ...amount, mode }, amount.text)
  return build(mode, amount.grams, amount.unitGrams)
}

/** − y +: media unidad o 10 g sobre el número que se ve, sin pasar de 0. */
export function stepAmount(amount: Amount, direction: 1 | -1): Amount {
  const value = parseAmount(amount.text)
  const step = amount.mode === 'units' ? UNIT_STEP : GRAMS_STEP
  const next = Math.max(0, (typeof value === 'number' ? value : 0) + direction * step)
  return setAmountText(amount, formatAmount(next))
}

/** Por qué no se puede anotar, o `undefined` si se puede. */
export function amountError(amount: Amount, measure: FoodOption['measure']): string | undefined {
  if (amount.text.trim() === '') return 'Escribí una cantidad.'
  if (amount.grams === undefined) return 'Escribí un número.'
  if (amount.grams <= 0) return 'La cantidad tiene que ser mayor que 0.'
  if (amount.grams > GRAMS_MAX) return `El máximo es ${formatInt(GRAMS_MAX)} ${measure}.`
  return undefined
}

/** De dónde salen los valores de un alimento de la tabla; los propios no dicen nada. */
export function originNote(origin: FoodOption['origin'], measure: FoodOption['measure']): string | undefined {
  if (!origin) return undefined
  const how = measure === 'ml' ? 'Si sabés cuánto es, usá mililitros.' : 'Si sabés el peso, usá gramos.'
  const more = {
    direct: '',
    similar: ' No hay datos de este alimento: usamos los de uno parecido.',
    recipe: ' Calculado con una receta casera.',
  }[origin]
  return `Es un valor promedio: cambia según la receta y el tamaño. ${how}${more}`
}

/** "0,5 unidad", "2 unidades". `unitName` trae el par `singular/plural`. */
export function unitsText(units: number, unitName: string): string {
  const [one, many] = unitName.split('/')
  const shown = Math.round(units * 100) / 100
  return `${formatAmount(shown)} ${shown <= 1 ? one : many}`
}

export type EntryData = Pick<FoodEntry, 'foodId' | 'name' | 'grams' | 'kcalPer100' | 'proteinPer100' | 'units' | 'unitName' | 'measure'>

/** La copia que se guarda en la anotación; `undefined` si la cantidad no sirve. */
export function entryData(option: FoodOption, amount: Amount): EntryData | undefined {
  if (amountError(amount, option.measure)) return undefined
  const grams = amount.grams!
  return {
    foodId: option.id,
    name: option.name,
    grams,
    kcalPer100: option.kcal,
    ...(option.protein !== undefined && { proteinPer100: option.protein }),
    measure: option.measure,
    ...(amount.mode === 'units' && { units: grams / amount.unitGrams!, unitName: option.unitName }),
  }
}

/** Lo anotado como alimento, con los valores guardados; el peso de la unidad sale de `grams / units`. */
export function entryOption(entry: EntryData): FoodOption {
  return {
    id: entry.foodId,
    name: entry.name,
    kcal: entry.kcalPer100,
    ...(entry.proteinPer100 !== undefined && { protein: entry.proteinPer100 }),
    measure: entry.measure,
    ...(entry.units !== undefined && { unitName: entry.unitName, unitGrams: entry.grams / entry.units }),
  }
}

/** La cantidad anotada, con sus gramos exactos. */
export function entryAmount(entry: EntryData): Amount {
  return build(entry.units === undefined ? 'grams' : 'units', entry.grams, entryOption(entry).unitGrams)
}
