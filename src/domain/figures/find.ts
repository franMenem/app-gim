import { NO_NAMES, type ExerciseNames } from '../aliases'
import { exerciseKey } from '../text'
import { FIGURES } from './catalog'
import type { Figure } from './types'

const byKey = new Map<string, Figure>(FIGURES.flatMap((f) => [f.name, ...f.aliases].map((n) => [exerciseKey(n), f] as const)))

/** A clarification at the end of the parentheses does not change which exercise it is. */
const ASIDE = /, sin estres [^)]*(?=\))/

/** The figure of an exercise by its name, whichever routine it is in. */
/** If the name has none, the one of the current name and, failing that, that of one of the previous ones. */
export function findFigure(name: string, names: ExerciseNames = NO_NAMES): Figure | undefined {
  for (const candidate of [name, names.show(name), ...names.formerNames(name).map((a) => a.fromName)]) {
    const figure = byKey.get(exerciseKey(candidate).replace(ASIDE, ''))
    if (figure) return figure
  }
  return undefined
}
