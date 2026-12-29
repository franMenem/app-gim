import { BASE } from './grupos/base'
import { ABS } from './grupos/abdomen'
import { ANCHORED_BAR } from './grupos/barraanclada'
import { BODYWEIGHT } from './grupos/corporal'
import { STRETCHING } from './grupos/estiramiento'
import { MACHINES } from './grupos/maquinas'
import { FREE_WEIGHTS } from './grupos/pesolibre'
import { JUMPS } from './grupos/saltos'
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
  ...ABS,
  ...ANCHORED_BAR,
  ...BODYWEIGHT,
  ...STRETCHING,
  ...MACHINES,
  ...FREE_WEIGHTS,
  ...JUMPS,
]
