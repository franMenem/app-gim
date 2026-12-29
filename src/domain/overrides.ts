import { NO_NAMES, type ExerciseNames } from './aliases'
import type { RoutineItem, SessionOverrides, SetLog } from './types'

export const emptyOverrides: SessionOverrides = { swaps: {}, joins: [] }

/** El nombre con el que se hace hoy. El de la alternativa elegida puede haber cambiado desde que se eligió. */
export function effectiveName(item: RoutineItem, o: SessionOverrides, names: ExerciseNames = NO_NAMES): string {
  const swapped = o.swaps[item.id]
  return swapped === undefined ? item.name : names.show(swapped)
}

export function swap(o: SessionOverrides, itemId: string, alternativeName: string): SessionOverrides {
  return { ...o, swaps: { ...o.swaps, [itemId]: alternativeName } }
}

export function unswap(o: SessionOverrides, itemId: string): SessionOverrides {
  const swaps = { ...o.swaps }
  delete swaps[itemId]
  return { ...o, swaps }
}

/** Todos los ejercicios del día menos el propio; los que no se pueden juntar traen el motivo. */
export function joinCandidates(base: RoutineItem, dayItems: RoutineItem[], o: SessionOverrides, logs: SetLog[]):
  Array<{ item: RoutineItem; blockedReason?: string }> {
  const joined = new Set(o.joins.flat())
  const started = new Set(logs.flatMap((l) => (l.itemId === undefined ? [] : [l.itemId])))
  return dayItems.filter((item) => item.id !== base.id).map((item) => {
    const inFileGroup = item.groupKey !== undefined && dayItems.some((o2) => o2.id !== item.id && o2.groupKey === item.groupKey)
    if (inFileGroup) return { item, blockedReason: `Ya está en el par ${item.groupKey}` }
    if (joined.has(item.id)) return { item, blockedReason: 'Ya está en una superserie de hoy' }
    if (started.has(item.id)) return { item, blockedReason: 'Ya empezaste este ejercicio' }
    return { item }
  })
}

/** Arma un grupo con `itemIds` (al menos 2 distintos; si no, no cambia nada). Si alguno ya estaba en un grupo, se fusionan. */
export function join(o: SessionOverrides, itemIds: string[]): SessionOverrides {
  const ids = itemIds.filter((id, i) => itemIds.indexOf(id) === i)
  if (ids.length < 2) return o
  const touched = o.joins.filter((group) => group.some((id) => ids.includes(id)))
  const merged = [...new Set([...touched.flat(), ...ids])]
  const untouched = o.joins.filter((group) => !touched.includes(group))
  return { ...o, joins: [...untouched, merged] }
}

/** Saca el ejercicio de su grupo; si el grupo queda con un solo ejercicio, se disuelve entero. */
export function separate(o: SessionOverrides, itemId: string): SessionOverrides {
  if (!o.joins.some((group) => group.includes(itemId))) return o
  const joins = o.joins.flatMap((group) => {
    if (!group.includes(itemId)) return [group]
    const rest = group.filter((id) => id !== itemId)
    return rest.length >= 2 ? [rest] : []
  })
  return { ...o, joins }
}
