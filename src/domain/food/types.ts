/** Un alimento de la tabla que viaja con la app (`src/data/foods.json`). Valores cada 100 g. */
export type Food = {
  id: string
  name: string
  synonyms?: string[]
  /** De dónde salen los valores: el mismo alimento, uno parecido o una receta. */
  origin: 'direct' | 'similar' | 'recipe'
  /** Singular y plural: `porción/porciones`. Va junto con `unitGrams`. */
  unitName?: string
  unitGrams?: number
  kcal: number
  protein: number
  measure: 'g' | 'ml'
}
