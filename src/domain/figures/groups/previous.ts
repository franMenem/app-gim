/* The figures from the other groups, for building new ones from them. */
import type { BodyFigure } from '../types'
import { BASE } from './base'
import { CORE } from './core'
import { RUNNING } from './running'
import { STRENGTH } from './strength'
import { MOBILITY } from './mobility'
import { KNEE } from './knee'

const all = [...BASE, ...STRENGTH, ...KNEE, ...CORE, ...MOBILITY, ...RUNNING]

/** A full-body figure by its exact name. */
export function previous(name: string): BodyFigure {
  const found = all.find((f) => f.name === name)
  if (!found || found.view === 'sketch') throw new Error(`No hay una figura de cuerpo entero llamada ${name}`)
  return found
}
