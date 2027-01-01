/**
 * The names of an exercise over time. A rename does not touch any row: it records that one name is now another,
 * and this resolves it on read.
 */
import { exerciseKey } from './text'
import type { ExerciseAlias } from './types'

export type ExerciseNames = {
  /** The final key of the group. */
  keyOf(name: string): string
  /** All the keys of the group, the final one first. */
  keysOf(name: string): string[]
  /** The current name, if there were changes. */
  displayName(name: string): string | undefined
  /** `displayName(name) ?? name`: what is shown for a name that comes from a set, a 1RM or a swap made today. */
  show(name: string): string
  /** The equivalences of the group that apply, newest first. */
  formerNames(name: string): ExerciseAlias[]
}

const newestRename = (a: ExerciseAlias, b: ExerciseAlias): number =>
  Date.parse(b.renamedAt) - Date.parse(a.renamedAt) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)

export function exerciseNames(aliases: ExerciseAlias[]): ExerciseNames {
  const next = new Map<string, string>()
  const root = (key: string): string => {
    let current = key
    for (let step = next.get(current); step !== undefined; step = next.get(current)) current = step
    return current
  }
  // from newest to oldest, skipping the one that would close a cycle: every device arrives at the same result
  const accepted = [...aliases].sort(newestRename).filter((alias) => {
    const target = exerciseKey(alias.toName)
    if (next.has(alias.id) || root(target) === alias.id) return false
    next.set(alias.id, target)
    return true
  })

  const groups = new Map<string, { keys: Set<string>; aliases: ExerciseAlias[]; shown?: string }>()
  for (const alias of accepted) {
    const end = root(alias.id)
    const group = groups.get(end) ?? { keys: new Set([end]), aliases: [] }
    group.keys.add(alias.id)
    group.aliases.push(alias)
    if (group.shown === undefined && exerciseKey(alias.toName) === end) group.shown = alias.toName
    groups.set(end, group)
  }

  const keyOf = (name: string) => root(exerciseKey(name))
  const groupOf = (name: string) => groups.get(keyOf(name))
  return {
    keyOf,
    keysOf: (name) => [...(groupOf(name)?.keys ?? [keyOf(name)])],
    displayName: (name) => groupOf(name)?.shown,
    show: (name) => groupOf(name)?.shown ?? name,
    formerNames: (name) => groupOf(name)?.aliases ?? [],
  }
}

export const NO_NAMES: ExerciseNames = exerciseNames([])

/**
 * The equivalences to delete in order to split off the name with key `key`: its own and, if the root has one that
 * was being ignored because it closed a cycle and would now join it again, that one too.
 */
export function separationIds(aliases: ExerciseAlias[], key: string): string[] {
  const end = exerciseNames(aliases).keyOf(key)
  const ignored = aliases.find((a) => a.id === end)
  if (!ignored || end === key) return [key]
  const without = exerciseNames(aliases.filter((a) => a.id !== key && a.id !== end))
  return without.keyOf(ignored.toName) === without.keyOf(key) ? [key, end] : [key]
}
