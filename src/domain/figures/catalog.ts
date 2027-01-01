import { BASE } from './groups/base'
import { ABS } from './groups/abs'
import { ANCHORED_BAR } from './groups/anchoredBar'
import { BODYWEIGHT } from './groups/bodyweight'
import { STRETCHING } from './groups/stretching'
import { MACHINES } from './groups/machines'
import { FREE_WEIGHTS } from './groups/freeWeights'
import { JUMPS } from './groups/jumps'
import { CORE } from './groups/core'
import { RUNNING } from './groups/running'
import { STRENGTH } from './groups/strength'
import { MOBILITY } from './groups/mobility'
import { KNEE } from './groups/knee'
import type { Figure } from './types'

export const FIGURES: Figure[] = [
  ...BASE,
  ...STRENGTH,
  ...KNEE,
  ...CORE,
  ...MOBILITY,
  ...RUNNING,
  ...ABS,
  ...ANCHORED_BAR,
  ...BODYWEIGHT,
  ...STRETCHING,
  ...MACHINES,
  ...FREE_WEIGHTS,
  ...JUMPS,
]
