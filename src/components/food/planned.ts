import { unitsText } from '../../domain/food/amount'
import { itemData } from '../../domain/food/diet'
import { formatAmount, formatInt } from '../../domain/food/numbers'
import type { FoodOption } from '../../domain/food/search'
import { dayTotals } from '../../domain/food/totals'
import type { DietItem } from '../../domain/types'

/** Lo que muestra un renglón de la dieta: sin cantidad, solo el nombre. */
export function plannedLine(item: DietItem, options: readonly FoodOption[]): { name: string; amount?: string; kcal?: string } {
  const { name, data } = itemData(item, options)
  if (!data) return { name }
  const amount = data.units !== undefined && data.unitName ? unitsText(data.units, data.unitName) : `${formatAmount(data.grams)} ${data.measure}`
  return { name, amount, kcal: formatInt(dayTotals([data]).kcal) }
}
