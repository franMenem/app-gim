import { exerciseKey } from '../text'
import { FIGURES } from './catalog'
import type { Figure } from './types'

const byKey = new Map<string, Figure>(FIGURES.flatMap((f) => [f.name, ...f.aliases].map((n) => [exerciseKey(n), f] as const)))

/** Una aclaración al final del paréntesis no cambia de qué ejercicio se trata. */
const ASIDE = /, sin estres [^)]*(?=\))/

/** El croquis de un ejercicio por su nombre, sea cual sea la rutina. */
export function findFigure(name: string): Figure | undefined {
  return byKey.get(exerciseKey(name).replace(ASIDE, ''))
}
