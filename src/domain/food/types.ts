/** A food from the table that ships with the app (`src/data/foods.json`). Values per 100 g. */
export type Food = {
  id: string
  name: string
  synonyms?: string[]
  /** Where the values come from: the same food, a similar one or a recipe. */
  origin: 'direct' | 'similar' | 'recipe'
  /** Singular and plural: `porción/porciones`. Goes together with `unitGrams`. */
  unitName?: string
  unitGrams?: number
  kcal: number
  protein: number
  measure: 'g' | 'ml'
}
