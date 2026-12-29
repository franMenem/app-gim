import { NO_NAMES, type ExerciseNames } from '../aliases'
import { exerciseKey } from '../text'
import { FIGURES } from './catalog'
import type { Figure } from './types'

const byKey = new Map<string, Figure>(FIGURES.flatMap((f) => [f.name, ...f.aliases].map((n) => [exerciseKey(n), f] as const)))

/** Una aclaración al final del paréntesis no cambia de qué ejercicio se trata. */
const ASIDE = /, sin estres [^)]*(?=\))/

/** El croquis de un ejercicio por su nombre, sea cual sea la rutina. */
/** Si el nombre no tiene, el del nombre actual y, si no, el de alguno de los anteriores. */
export function findFigure(name: string, names: ExerciseNames = NO_NAMES): Figure | undefined {
  for (const candidate of [name, names.show(name), ...names.formerNames(name).map((a) => a.fromName)]) {
    const figure = byKey.get(exerciseKey(candidate).replace(ASIDE, ''))
    if (figure) return figure
  }
  return undefined
}
