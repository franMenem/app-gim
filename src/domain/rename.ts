/** What is done when saving an exercise under another name, and how each place where it appeared ends up. */
import type { ExerciseNames } from './aliases'
import { exerciseKey } from './text'
import type { RoutineItem } from './types'

/**
 * - `plain`: changes only that exercise.
 * - `respell`: different capitals or accents in the current name of a group.
 * - `respellFormer`: the same in a previous name.
 * - `revert`: going back to a name of the same group, or updating an exercise left with an old one.
 * - `reserved`: the typed name is what another exercise used to be called; it asks whether to merge them.
 * - `ask`: it asks whether it is the same exercise.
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

/** No alternatives repeated or equal to the exercise. A repeated one's note moves to the one kept, if it had none. */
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
 * The exercise with `target` in everything that was called any of `keys`. With `rename`, the exercise itself also
 * takes that name. If nothing changes it returns the same object.
 */
export function renameItem(item: RoutineItem, keys: ReadonlySet<string>, target: string, rename = false): RoutineItem {
  const name = rename || keys.has(exerciseKey(item.name)) ? target : item.name
  const touched = item.alternatives.some((a) => keys.has(exerciseKey(a.name)) && a.name !== target)
  if (name === item.name && !touched) return item
  const alternatives = item.alternatives.map((a) => (keys.has(exerciseKey(a.name)) ? { ...a, name: target } : a))
  return { ...item, name, alternatives: cleanAlternatives(name, alternatives) }
}
