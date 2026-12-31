import { endCut, MAX, middleCut, numberAlike } from './optionLabels'
import type { RoutineItem } from './types'

/** The editor's quick rest times, in seconds (20 s, 45 s, 60 s, 90 s, 2 min, 3 min). */
export const REST_PRESETS = [20, 45, 60, 90, 120, 180]

/*
 * Rules so that editing does not break groups: the rows of one group have to stay together and in the same block,
 * because that is how they are recognized when importing the CSV and when building the session's units.
 * All the positions this module returns are counted on the day without the exercise being moved,
 * which is what `RoutineRepo.moveItem` expects.
 */

const byPosition = (items: RoutineItem[]) => [...items].sort((a, b) => a.position - b.position)

/** Indexes [first, last] of the run of consecutive rows with the same group and block as `sorted[index]`. */
function runAround(sorted: RoutineItem[], index: number): [number, number] {
  const { groupKey, block } = sorted[index]
  if (!groupKey) return [index, index]
  const same = (i: number) => sorted[i].groupKey === groupKey && sorted[i].block === block
  let first = index
  let last = index
  while (first > 0 && same(first - 1)) first--
  while (last < sorted.length - 1 && same(last + 1)) last++
  return [first, last]
}

const hasMates = (sorted: RoutineItem[], item: RoutineItem) =>
  item.groupKey !== undefined && sorted.some((o) => o.id !== item.id && o.groupKey === item.groupKey && o.block === item.block)

export type Move = { toPosition: number; clearGroup: boolean }

/**
 * Move an exercise up (-1) or down (1) within its block. A standalone exercise jumps over the whole neighboring group
 * (it does not go into the middle of it) and one that leaves the edge of its group becomes standalone (`clearGroup`).
 * `undefined` if it cannot be done: it is at the edge of the block.
 */
export function moveStep(items: RoutineItem[], itemId: string, direction: -1 | 1): Move | undefined {
  const sorted = byPosition(items)
  const index = sorted.findIndex((i) => i.id === itemId)
  if (index === -1) return undefined
  const item = sorted[index]
  const neighborIndex = index + direction
  const neighbor = sorted[neighborIndex]
  if (!neighbor || neighbor.block !== item.block) return undefined

  const leavesGroup = neighbor.groupKey !== item.groupKey
  let toPosition = neighborIndex
  if (neighbor.groupKey && leavesGroup) {
    const [first, last] = runAround(sorted, neighborIndex)
    toPosition = direction === 1 ? last : first
  }
  return { toPosition, clearGroup: leavesGroup && hasMates(sorted, item) }
}

export type GroupChoice = { kind: 'loose' } | { kind: 'new' } | { kind: 'group'; key: string }
export type Regroup = { groupKey?: string; block: string; toPosition?: number }

/** First letter (A–Z) the day does not use as a group; if they run out, A2, B2… */
export function nextGroupKey(items: RoutineItem[]): string {
  const used = new Set(items.map((i) => i.groupKey).filter((k): k is string => k !== undefined))
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')
  for (let round = 1; ; round++) {
    for (const letter of letters) {
      const key = round === 1 ? letter : `${letter}${round}`
      if (!used.has(key)) return key
    }
  }
}

/**
 * What changes in an exercise when another group is assigned to it: its `groupKey`, its block (the one of the group
 * it joins) and, if needed, where to move the row so that groups stay together.
 */
export function regroup(items: RoutineItem[], itemId: string, choice: GroupChoice): Regroup {
  const sorted = byPosition(items)
  const index = sorted.findIndex((i) => i.id === itemId)
  const item = sorted[index]
  const others = sorted.filter((i) => i.id !== itemId)

  // If it leaves from the middle of its current group, it moves to the end of that run so as not to split it.
  const leaveOldGroup = (): number | undefined => {
    if (!hasMates(sorted, item)) return undefined
    const [first, last] = runAround(sorted, index)
    return index > first && index < last ? last : undefined
  }

  if (choice.kind === 'loose') return { block: item.block, ...pick(leaveOldGroup()) }
  if (choice.kind === 'new') return { groupKey: nextGroupKey(sorted), block: item.block, ...pick(leaveOldGroup()) }

  if (choice.key === item.groupKey) return { groupKey: choice.key, block: item.block }
  const members = others.filter((o) => o.groupKey === choice.key)
  if (members.length === 0) return { groupKey: choice.key, block: item.block, ...pick(leaveOldGroup()) }
  const lastMember = members[members.length - 1]
  return { groupKey: choice.key, block: lastMember.block, toPosition: others.indexOf(lastMember) + 1 }
}

const pick = (toPosition: number | undefined): { toPosition?: number } => (toPosition === undefined ? {} : { toPosition })

const MAX_KEY = 8

/** "X", "X y Z", "X, Y y Z". */
const listed = (names: string[]) => (names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`)

const length = (text: string) => Array.from(text).length

/**
 * The text of a group inside the selector: up to `MAX` characters and with the key first, which is what tells it apart.
 * That is why names are cut at the end, which reads better than cutting in the middle.
 */
function shortGroup(key: string, mates: string[], label: string): string {
  if (length(label) <= MAX) return label
  const cutKey = middleCut(key, MAX_KEY)
  if (mates.length === 0) return `Grupo ${cutKey} (sin otros)`
  const prefix = `Grupo ${cutKey}: `
  const room = MAX - length(prefix)
  if (length(listed(mates)) <= room) return prefix + listed(mates)
  const [first, second] = mates
  if (mates.length === 1) return prefix + endCut(first, room)
  if (mates.length > 2) {
    const more = ` y ${mates.length - 1} más`
    return prefix + endCut(first, room - length(more)) + more
  }
  // two: half and half, and whatever a short one does not need is used by the other
  const space = room - length(' y ')
  const half = Math.floor(space / 2)
  const max = (other: string) => (length(other) <= half ? space - length(other) : half)
  return `${prefix}${endCut(first, max(second))} y ${endCut(second, max(first))}`
}

/**
 * Options of the "Superserie" selector: standalone, the day's groups with their members, and a new group. `label` is
 * the whole text and `short`, the one that fits in the selector.
 */
export function groupOptions(items: RoutineItem[], itemId: string): Array<{ value: string; label: string; short: string }> {
  const sorted = byPosition(items)
  const options = [{ value: 'loose', label: 'Suelto', short: 'Suelto' }]
  const seen = new Set<string>()
  for (const entry of sorted) {
    const key = entry.groupKey
    if (!key || seen.has(key)) continue
    seen.add(key)
    const mates = sorted.filter((o) => o.groupKey === key && o.id !== itemId).map((o) => o.name)
    let label: string
    if (mates.length === 0) label = `Grupo ${key} (sin otros ejercicios)`
    else label = `${mates.length === 1 ? 'Par' : 'Superserie'} ${key} (con ${listed(mates)})`
    options.push({ value: `group:${key}`, label, short: shortGroup(key, mates, label) })
  }
  options.push({ value: 'new', label: 'Nuevo grupo', short: 'Nuevo grupo' })
  const numbered = numberAlike(options.map((o) => ({ full: o.label, short: o.short })))
  return options.map((o, index) => ({ ...o, short: numbered[index].short }))
}
