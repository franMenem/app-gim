import type { Food } from '../domain/food/types'
import foods from './foods.json'

export const FOODS = foods as readonly Food[]
