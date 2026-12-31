import { NO_NAMES, type ExerciseNames } from './aliases'
import type { RoutineItem, SessionOverrides, SetLog } from './types'

export const emptyOverrides: SessionOverrides = { swaps: {}, joins: [] }

/** The name it is done under today. The chosen alternative's name may have changed since it was chosen. */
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

/** All the day's exercises except the one itself; those that cannot be joined come with the reason. */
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

/**
 * Builds a group with `itemIds` (at least 2 distinct; otherwise nothing changes). If any was already in a group, they
 * merge.
 */
export function join(o: SessionOverrides, itemIds: string[]): SessionOverrides {
  const ids = itemIds.filter((id, i) => itemIds.indexOf(id) === i)
  if (ids.length < 2) return o
  const touched = o.joins.filter((group) => group.some((id) => ids.includes(id)))
  const merged = [...new Set([...touched.flat(), ...ids])]
  const untouched = o.joins.filter((group) => !touched.includes(group))
  return { ...o, joins: [...untouched, merged] }
}

/** Takes the exercise out of its group; if the group is left with a single exercise, it is dissolved entirely. */
export function separate(o: SessionOverrides, itemId: string): SessionOverrides {
  if (!o.joins.some((group) => group.includes(itemId))) return o
  const joins = o.joins.flatMap((group) => {
    if (!group.includes(itemId)) return [group]
    const rest = group.filter((id) => id !== itemId)
    return rest.length >= 2 ? [rest] : []
  })
  return { ...o, joins }
}
