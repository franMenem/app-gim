/** Qué se hace al guardar un ejercicio con otro nombre, y cómo queda cada lugar donde figuraba. */
import type { ExerciseNames } from './aliases'
import { exerciseKey } from './text'
import type { RoutineItem } from './types'

/**
 * - `plain`: cambia solo ese ejercicio.
 * - `respell`: otras mayúsculas o acentos en el nombre actual de un grupo.
 * - `respellFormer`: lo mismo en un nombre anterior.
 * - `revert`: volver a un nombre del mismo grupo, o actualizar un ejercicio que quedó con uno viejo.
 * - `reserved`: el nombre escrito es como se llamaba antes otro ejercicio; se pregunta si juntarlos.
 * - `ask`: se pregunta si es el mismo ejercicio.
 */
export type RenameKind = 'plain' | 'respell' | 'respellFormer' | 'revert' | 'reserved' | 'ask'

export function renameKind(names: ExerciseNames, openedWith: string, typed: string): RenameKind {
  const before = exerciseKey(openedWith)
  const after = exerciseKey(typed)
  if (before === after) {
    if (names.formerNames(openedWith).length === 0) return 'plain'
    return names.keyOf(openedWith) === before ? 'respell' : 'respellFormer'
  }
  if (names.keyOf(openedWith) === names.keyOf(typed)) return 'revert'
  return names.keyOf(typed) === after ? 'ask' : 'reserved'
}

/** Sin alternativas repetidas ni iguales al ejercicio. La nota de una repetida pasa a la que queda, si no tenía. */
function cleanAlternatives(name: string, alternatives: RoutineItem['alternatives']): RoutineItem['alternatives'] {
  const own = exerciseKey(name)
  const kept = new Map<string, RoutineItem['alternatives'][number]>()
  for (const alternative of alternatives) {
    const key = exerciseKey(alternative.name)
    if (key === own) continue
    const first = kept.get(key)
    if (!first) kept.set(key, alternative)
    else if (!first.note && alternative.note) kept.set(key, { ...first, note: alternative.note })
  }
  return [...kept.values()]
}

/**
 * El ejercicio con `target` en todo lo que se llamaba con alguna de `keys`. Con `rename`, además, el ejercicio mismo
 * pasa a llamarse así. Si no cambia nada devuelve el mismo objeto.
 */
export function renameItem(item: RoutineItem, keys: ReadonlySet<string>, target: string, rename = false): RoutineItem {
  const name = rename || keys.has(exerciseKey(item.name)) ? target : item.name
  const touched = item.alternatives.some((a) => keys.has(exerciseKey(a.name)) && a.name !== target)
  if (name === item.name && !touched) return item
  const alternatives = item.alternatives.map((a) => (keys.has(exerciseKey(a.name)) ? { ...a, name: target } : a))
  return { ...item, name, alternatives: cleanAlternatives(name, alternatives) }
}
