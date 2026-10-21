import { buildUnits, nextSet, restAfter, unitSetOrder } from './plan'
import { exerciseKey } from './text'
import type { RoutineItem, SessionOverrides, SetLog } from './types'

const none: SessionOverrides = { swaps: {}, joins: [] }

function item(id: string, position: number, extra: Partial<RoutineItem> = {}): RoutineItem {
  return {
    id, dayId: 'd1', position, block: 'Fuerza', name: `Ejercicio ${id}`, sets: 3, reps: '5', alternatives: [],
    createdAt: '2026-10-01T00:00:00.000Z', updatedAt: '2026-10-01T00:00:00.000Z', ...extra,
  }
}
function byIdMap(items: RoutineItem[]) { return new Map(items.map((i) => [i.id, i])) }
function log(itemId: string, setNumber: number): SetLog {
  return {
    id: `${itemId}-${setNumber}`, sessionId: 's1', itemId, exerciseName: itemId, exerciseKey: exerciseKey(itemId), setNumber,
    doneAt: '2026-10-20T10:00:00.000Z', createdAt: '2026-10-20T10:00:00.000Z', updatedAt: '2026-10-20T10:00:00.000Z',
  }
}

test('filas consecutivas con el mismo groupKey forman un fileGroup; el resto son single, en orden', () => {
  const items = [
    item('s1', 1), item('a1', 2, { groupKey: 'A' }), item('a2', 3, { groupKey: 'A' }), item('s2', 4),
    item('b1', 5, { block: 'Accesorios' }), item('b2', 6, { block: 'Accesorios', groupKey: 'B' }),
    item('b3', 7, { block: 'Accesorios', groupKey: 'B' }),
  ]
  expect(buildUnits(items, none)).toEqual([
    { kind: 'single', block: 'Fuerza', itemIds: ['s1'] },
    { kind: 'fileGroup', block: 'Fuerza', itemIds: ['a1', 'a2'] },
    { kind: 'single', block: 'Fuerza', itemIds: ['s2'] },
    { kind: 'single', block: 'Accesorios', itemIds: ['b1'] },
    { kind: 'fileGroup', block: 'Accesorios', itemIds: ['b2', 'b3'] },
  ])
})

test('los bloques salen por primera aparición y los ítems se ordenan por position aunque lleguen desordenados', () => {
  const items = [
    item('c', 3, { block: 'Core' }), item('a', 1, { block: 'Fuerza' }), item('d', 4, { block: 'Fuerza' }), item('b', 2, { block: 'Core' }),
  ]
  expect(buildUnits(items, none).map((u) => [u.block, u.itemIds[0]])).toEqual([
    ['Fuerza', 'a'], ['Fuerza', 'd'], ['Core', 'b'], ['Core', 'c'],
  ])
})

test('un sessionGroup ocupa el lugar del primero de sus ejercicios y los saca de su posición original', () => {
  const items = [item('e1', 1), item('e2', 2), item('e3', 3), item('e4', 4), item('e5', 5, { block: 'Core' })]
  const units = buildUnits(items, { swaps: {}, joins: [['e4', 'e2']] })
  expect(units).toEqual([
    { kind: 'single', block: 'Fuerza', itemIds: ['e1'] },
    { kind: 'sessionGroup', block: 'Fuerza', itemIds: ['e4', 'e2'] },   // orden de joins; lugar de e2 (primero según position)
    { kind: 'single', block: 'Fuerza', itemIds: ['e3'] },
    { kind: 'single', block: 'Core', itemIds: ['e5'] },
  ])
})

test('dentro de un grupo alterna serie a serie', () => {
  const items = [item('a1', 1, { sets: 2, groupKey: 'A' }), item('a2', 2, { sets: 2, groupKey: 'A' })]
  const [parA] = buildUnits(items, none)
  expect(unitSetOrder(parA, byIdMap(items))).toEqual([
    { itemId: 'a1', setNumber: 1 }, { itemId: 'a2', setNumber: 1 },
    { itemId: 'a1', setNumber: 2 }, { itemId: 'a2', setNumber: 2 },
  ])
})

test('con distinta cantidad de series, cuando uno termina siguen las del otro', () => {
  const items = [item('a1', 1, { sets: 3, groupKey: 'A' }), item('a2', 2, { sets: 2, groupKey: 'A' })]
  const [parA] = buildUnits(items, none)
  expect(unitSetOrder(parA, byIdMap(items))).toEqual([
    { itemId: 'a1', setNumber: 1 }, { itemId: 'a2', setNumber: 1 },
    { itemId: 'a1', setNumber: 2 }, { itemId: 'a2', setNumber: 2 },
    { itemId: 'a1', setNumber: 3 },
  ])
})

test('nextSet devuelve la primera pendiente aunque se hayan tildado series salteadas', () => {
  const items = [item('s1', 1, { sets: 3 }), item('s2', 2, { sets: 2 })]
  const units = buildUnits(items, none)
  // s1: hechas la 1 y la 3 (salteó la 2)
  expect(nextSet(units, byIdMap(items), [log('s1', 1), log('s1', 3)])).toEqual({ itemId: 's1', setNumber: 2 })
  // s1 completo y de s2 hecha la 2: sigue la 1 de s2
  expect(nextSet(units, byIdMap(items), [log('s1', 1), log('s1', 2), log('s1', 3), log('s2', 2)])).toEqual({ itemId: 's2', setNumber: 1 })
  // sin nada hecho
  expect(nextSet(units, byIdMap(items), [])).toEqual({ itemId: 's1', setNumber: 1 })
})

test('nextSet devuelve null cuando está todo hecho', () => {
  const items = [item('s1', 1, { sets: 2 }), item('s2', 2, { sets: 1 })]
  const units = buildUnits(items, none)
  expect(nextSet(units, byIdMap(items), [log('s1', 1), log('s1', 2), log('s2', 1)])).toBeNull()
  expect(nextSet([], new Map(), [])).toBeNull()
})

test('una serie solo cuenta como hecha si coinciden itemId y setNumber', () => {
  const items = [item('s1', 1, { sets: 2 }), item('s2', 2, { sets: 2 })]
  const units = buildUnits(items, none)
  expect(nextSet(units, byIdMap(items), [log('s2', 1), log('s2', 2)])).toEqual({ itemId: 's1', setNumber: 1 })
})

test('restAfter en single y fileGroup usa restSeconds del ejercicio hecho', () => {
  const items = [
    item('a1', 1, { groupKey: 'A', restSeconds: 20 }), item('a2', 2, { groupKey: 'A', restSeconds: 180 }),
    item('s', 3, { restSeconds: 120 }), item('n', 4),
  ]
  const [parA, single, sinDescanso] = buildUnits(items, none)
  const byId = byIdMap(items)
  expect(restAfter({ itemId: 'a1', setNumber: 1 }, parA, byId)).toBe(20)
  expect(restAfter({ itemId: 'a2', setNumber: 1 }, parA, byId)).toBe(180)
  expect(restAfter({ itemId: 's', setNumber: 2 }, single, byId)).toBe(120)
  expect(restAfter({ itemId: 'n', setNumber: 1 }, sinDescanso, byId)).toBeUndefined()
})

test('restAfter en sessionGroup: sin descanso entre ejercicios y el mayor descanso al cerrar la vuelta', () => {
  const items = [item('x', 1, { restSeconds: 90 }), item('y', 2, { restSeconds: 60 })]
  const [juntados] = buildUnits(items, { swaps: {}, joins: [['x', 'y']] })
  const byId = byIdMap(items)
  expect(juntados.kind).toBe('sessionGroup')
  expect(restAfter({ itemId: 'x', setNumber: 1 }, juntados, byId)).toBeUndefined()   // x: 90 s, y: 60 s
  expect(restAfter({ itemId: 'y', setNumber: 1 }, juntados, byId)).toBe(90)
})

test('restAfter en sessionGroup: el cierre de la vuelta es el último ejercicio que aún tiene esa serie', () => {
  // x: 3 series (90 s), y: 2 series (60 s). La vuelta 3 solo tiene a x: x la cierra.
  const items = [item('x', 1, { sets: 3, restSeconds: 90 }), item('y', 2, { sets: 2, restSeconds: 60 })]
  const [juntados] = buildUnits(items, { swaps: {}, joins: [['x', 'y']] })
  const byId = byIdMap(items)
  expect(restAfter({ itemId: 'x', setNumber: 3 }, juntados, byId)).toBe(90)
  expect(restAfter({ itemId: 'x', setNumber: 2 }, juntados, byId)).toBeUndefined()
})
