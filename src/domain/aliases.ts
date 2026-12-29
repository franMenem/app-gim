/**
 * Los nombres de un ejercicio a lo largo del tiempo. Un renombre no toca ninguna fila: guarda que un nombre es ahora
 * otro, y esto lo resuelve al leer.
 */
import { exerciseKey } from './text'
import type { ExerciseAlias } from './types'

export type ExerciseNames = {
  /** La clave final del grupo. */
  keyOf(name: string): string
  /** Todas las claves del grupo, la final primero. */
  keysOf(name: string): string[]
  /** El nombre actual, si hubo cambios. */
  displayName(name: string): string | undefined
  /** `displayName(name) ?? name`: lo que se muestra para un nombre salido de una serie, un RM o un cambio de hoy. */
  show(name: string): string
  /** Las equivalencias del grupo que valen, la más nueva primero. */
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
  // de la más nueva a la más vieja, salteando la que cerraría un círculo: todos los dispositivos llegan a lo mismo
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
 * Las equivalencias a borrar para separar el nombre de clave `key`: la suya y, si la raíz tiene una que se ignoraba
 * por cerrar un círculo y ahora lo volvería a unir, también esa.
 */
export function separationIds(aliases: ExerciseAlias[], key: string): string[] {
  const end = exerciseNames(aliases).keyOf(key)
  const ignored = aliases.find((a) => a.id === end)
  if (!ignored || end === key) return [key]
  const without = exerciseNames(aliases.filter((a) => a.id !== key && a.id !== end))
  return without.keyOf(ignored.toName) === without.keyOf(key) ? [key, end] : [key]
}
