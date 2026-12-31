import { BASE } from './groups/base'
import { ABS } from './groups/abs'
import { ANCHORED_BAR } from './groups/anchoredBar'
import { BODYWEIGHT } from './groups/bodyweight'
import { STRETCHING } from './groups/stretching'
import { MACHINES } from './groups/machines'
import { FREE_WEIGHTS } from './groups/freeWeights'
import { JUMPS } from './groups/jumps'
import { CORE } from './groups/core'
import { CORRER } from './groups/running'
import { FUERZA } from './groups/strength'
import { MOVILIDAD } from './groups/mobility'
import { RODILLA } from './groups/knee'
import type { Figure } from './types'

export const FIGURES: Figure[] = [
  ...BASE,
  ...FUERZA,
  ...RODILLA,
  ...CORE,
  ...MOVILIDAD,
  ...CORRER,
  ...ABS,
  ...ANCHORED_BAR,
  ...BODYWEIGHT,
  ...STRETCHING,
  ...MACHINES,
  ...FREE_WEIGHTS,
  ...JUMPS,
]
