/* Las figuras de las tandas anteriores, para armar otras a partir de ellas. */
import type { BodyFigure } from '../types'
import { BASE } from './base'
import { CORE } from './core'
import { CORRER } from './running'
import { FUERZA } from './strength'
import { MOVILIDAD } from './mobility'
import { RODILLA } from './knee'

const all = [...BASE, ...FUERZA, ...RODILLA, ...CORE, ...MOVILIDAD, ...CORRER]

/** Una figura de cuerpo entero por su nombre exacto. */
export function previous(name: string): BodyFigure {
  const found = all.find((f) => f.name === name)
  if (!found || found.view === 'sketch') throw new Error(`No hay una figura de cuerpo entero llamada ${name}`)
  return found
}
