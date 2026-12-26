import { BASE } from './grupos/base'
import { FUERZA } from './grupos/fuerza'
import type { Figure } from './types'

export const FIGURES: Figure[] = [
  ...BASE,
  ...FUERZA,
]
