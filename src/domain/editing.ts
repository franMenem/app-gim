import { endCut, MAX, middleCut, numberAlike } from './optionLabels'
import type { RoutineItem } from './types'

/** Descansos rápidos del editor, en segundos (20 s, 45 s, 60 s, 90 s, 2 min, 3 min). */
export const REST_PRESETS = [20, 45, 60, 90, 120, 180]

/*
 * Reglas para que editar no rompa los grupos: las filas de un mismo grupo tienen que quedar seguidas y en el
 * mismo bloque, porque así se reconocen al importar el CSV y al armar las unidades de la sesión.
 * Todas las posiciones que devuelve este módulo se cuentan sobre el día sin el ejercicio que se mueve,
 * que es lo que espera `RoutineRepo.moveItem`.
 */

const byPosition = (items: RoutineItem[]) => [...items].sort((a, b) => a.position - b.position)

/** Índices [primero, último] de la tanda de filas seguidas con el mismo grupo y bloque que `sorted[index]`. */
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
 * Subir (-1) o bajar (1) un ejercicio dentro de su bloque. Un ejercicio suelto salta el grupo vecino entero
 * (no se mete en el medio) y uno que sale del borde de su grupo queda suelto (`clearGroup`).
 * `undefined` si no se puede: está en el borde del bloque.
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

/** Primera letra (A–Z) que el día no usa como grupo; si se acaban, A2, B2… */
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
 * Qué cambia en un ejercicio cuando se le asigna otro grupo: su `groupKey`, su bloque (el del grupo al que
 * entra) y, si hace falta, a dónde mover la fila para que los grupos sigan seguidos.
 */
export function regroup(items: RoutineItem[], itemId: string, choice: GroupChoice): Regroup {
  const sorted = byPosition(items)
  const index = sorted.findIndex((i) => i.id === itemId)
  const item = sorted[index]
  const others = sorted.filter((i) => i.id !== itemId)

  // Si sale del medio de su grupo actual, pasa al final de esa tanda para no partirla.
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
 * El texto de un grupo dentro del selector: hasta `MAX` caracteres y con la clave primero, que es lo que lo distingue.
 * Por eso los nombres se cortan por el final, que se lee mejor que por el medio.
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
  // dos: mitad y mitad, y lo que le sobra a uno corto lo usa el otro
  const space = room - length(' y ')
  const half = Math.floor(space / 2)
  const max = (other: string) => (length(other) <= half ? space - length(other) : half)
  return `${prefix}${endCut(first, max(second))} y ${endCut(second, max(first))}`
}

/**
 * Opciones del selector "Superserie": suelto, los grupos del día con sus compañeros y un grupo nuevo. `label` es el
 * texto entero y `short`, el que entra en el selector.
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
