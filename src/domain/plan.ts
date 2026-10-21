import type { RoutineItem, SessionOverrides, SetLog } from './types'

export type Unit = { kind: 'single' | 'fileGroup' | 'sessionGroup'; block: string; itemIds: string[] }
export type PlannedSet = { itemId: string; setNumber: number }

type Draft = Unit & { firstPosition: number }

/** Ids de `overrides.joins` que existen en el día, sin repetir entre grupos; descarta los grupos que quedan con menos de 2. */
function usableJoins(joins: string[][], byId: Map<string, RoutineItem>): string[][] {
  const claimed = new Set<string>()
  const groups: string[][] = []
  for (const join of joins) {
    const ids = join.filter((id, i) => byId.has(id) && !claimed.has(id) && join.indexOf(id) === i)
    if (ids.length < 2) continue
    ids.forEach((id) => claimed.add(id))
    groups.push(ids)
  }
  return groups
}

export function buildUnits(items: RoutineItem[], overrides: SessionOverrides): Unit[] {
  const sorted = [...items].sort((a, b) => a.position - b.position)
  const byId = new Map(sorted.map((item) => [item.id, item]))
  const groups = usableJoins(overrides.joins, byId)
  const joined = new Set(groups.flat())

  const drafts: Draft[] = []

  // Unidades del archivo: ejercicios sueltos y filas consecutivas del mismo bloque con el mismo groupKey.
  let open: { groupKey: string; draft: Draft } | undefined
  for (const item of sorted) {
    if (joined.has(item.id)) { open = undefined; continue }
    if (item.groupKey && open && open.groupKey === item.groupKey && open.draft.block === item.block) {
      open.draft.itemIds.push(item.id)
      open.draft.kind = 'fileGroup'
      continue
    }
    const draft: Draft = { kind: 'single', block: item.block, itemIds: [item.id], firstPosition: item.position }
    drafts.push(draft)
    open = item.groupKey ? { groupKey: item.groupKey, draft } : undefined
  }

  // Grupos armados en la sesión: ocupan el lugar del primero de sus ejercicios según position.
  for (const ids of groups) {
    const first = ids.map((id) => byId.get(id)!).reduce((a, b) => (b.position < a.position ? b : a))
    drafts.push({ kind: 'sessionGroup', block: first.block, itemIds: [...ids], firstPosition: first.position })
  }

  const blockOrder = new Map<string, number>()
  for (const item of sorted) if (!blockOrder.has(item.block)) blockOrder.set(item.block, blockOrder.size)

  return drafts
    .sort((a, b) => blockOrder.get(a.block)! - blockOrder.get(b.block)! || a.firstPosition - b.firstPosition)
    .map(({ kind, block, itemIds }) => ({ kind, block, itemIds }))
}

/** Serie 1 de cada ejercicio, luego la 2 de cada uno, etc.; los que ya no tienen esa serie se saltean. */
export function unitSetOrder(unit: Unit, itemsById: Map<string, RoutineItem>): PlannedSet[] {
  const members = unit.itemIds.flatMap((id) => { const item = itemsById.get(id); return item ? [item] : [] })
  const rounds = Math.max(0, ...members.map((m) => m.sets))
  const order: PlannedSet[] = []
  for (let setNumber = 1; setNumber <= rounds; setNumber++) {
    for (const member of members) if (member.sets >= setNumber) order.push({ itemId: member.id, setNumber })
  }
  return order
}

export function nextSet(units: Unit[], itemsById: Map<string, RoutineItem>, logs: SetLog[]): PlannedSet | null {
  const done = new Set(logs.filter((l) => l.itemId !== undefined).map((l) => `${l.itemId}#${l.setNumber}`))
  for (const unit of units) {
    const pending = unitSetOrder(unit, itemsById).find((s) => !done.has(`${s.itemId}#${s.setNumber}`))
    if (pending) return pending
  }
  return null
}

/** Segundos de descanso que corresponden después de tildar `done`; undefined = sin cronómetro. */
export function restAfter(done: PlannedSet, unit: Unit, itemsById: Map<string, RoutineItem>): number | undefined {
  const doneItem = itemsById.get(done.itemId)
  if (!doneItem) return undefined
  if (unit.kind !== 'sessionGroup') return doneItem.restSeconds

  // Superserie armada en la sesión: solo se descansa al cerrar la vuelta, con el mayor descanso de esa vuelta.
  const inRound = unit.itemIds.flatMap((id) => {
    const item = itemsById.get(id)
    return item && item.sets >= done.setNumber ? [item] : []
  })
  if (inRound[inRound.length - 1]?.id !== done.itemId) return undefined
  const rests = inRound.flatMap((item) => (item.restSeconds === undefined ? [] : [item.restSeconds]))
  return rests.length ? Math.max(...rests) : undefined
}
