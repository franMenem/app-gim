import { BASE } from './grupos/base'
import { CORE } from './grupos/core'
import { CORRER } from './grupos/correr'
import { FUERZA } from './grupos/fuerza'
import { MOVILIDAD } from './grupos/movilidad'
import { RODILLA } from './grupos/rodilla'
import type { Figure } from './types'

export const FIGURES: Figure[] = [
  ...BASE,
  ...FUERZA,
  ...RODILLA,
  ...CORE,
  ...MOVILIDAD,
  ...CORRER,
]
