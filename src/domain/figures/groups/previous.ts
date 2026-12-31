/* Las figuras de las tandas anteriores, para armar otras a partir de ellas. */
import type { BodyFigure } from '../types'
import { BASE } from './base'
import { CORE } from './core'
import { RUNNING } from './running'
import { STRENGTH } from './strength'
import { MOBILITY } from './mobility'
import { KNEE } from './knee'

const all = [...BASE, ...STRENGTH, ...KNEE, ...CORE, ...MOBILITY, ...RUNNING]

/** Una figura de cuerpo entero por su nombre exacto. */
export function previous(name: string): BodyFigure {
  const found = all.find((f) => f.name === name)
  if (!found || found.view === 'sketch') throw new Error(`No hay una figura de cuerpo entero llamada ${name}`)
  return found
}
