import { effectiveName, emptyOverrides, join, joinCandidates, separate, swap, unswap } from './overrides'
import type { RoutineItem, SessionOverrides, SetLog } from './types'

function item(id: string, extra: Partial<RoutineItem> = {}): RoutineItem {
  return {
    id, dayId: 'd1', position: 1, block: 'Fuerza', name: `Ejercicio ${id}`, sets: 3, reps: '5', alternatives: [],
    createdAt: '2026-10-01T00:00:00.000Z', updatedAt: '2026-10-01T00:00:00.000Z', ...extra,
  }
}
function log(itemId: string, setNumber = 1): SetLog {
  return {
    id: `${itemId}-${setNumber}`, sessionId: 's1', itemId, exerciseName: itemId, exerciseKey: itemId, setNumber,
    doneAt: '2026-10-20T10:00:00.000Z', createdAt: '2026-10-20T10:00:00.000Z', updatedAt: '2026-10-20T10:00:00.000Z',
  }
}

test('emptyOverrides is empty', () => {
  expect(emptyOverrides).toEqual({ swaps: {}, joins: [] })
})

test('swap changes the effective name and unswap restores it', () => {
  const press = item('p1', { name: 'Press banca' })
  const changed = swap(emptyOverrides, 'p1', 'Press con mancuernas')
  expect(effectiveName(press, emptyOverrides)).toBe('Press banca')
  expect(effectiveName(press, changed)).toBe('Press con mancuernas')
  expect(changed.swaps).toEqual({ p1: 'Press con mancuernas' })
  const restored = unswap(changed, 'p1')
  expect(effectiveName(press, restored)).toBe('Press banca')
  expect(restored).toEqual({ swaps: {}, joins: [] })
})

test('swap and unswap do not mutate the original and swap overwrites a previous change', () => {
  const base: SessionOverrides = { swaps: { a: 'X' }, joins: [['b', 'c']] }
  const copy = JSON.parse(JSON.stringify(base))
  const two = swap(swap(base, 'a', 'Y'), 'd', 'Z')
  expect(two.swaps).toEqual({ a: 'Y', d: 'Z' })
  expect(two.joins).toEqual([['b', 'c']])
  unswap(base, 'a')
  expect(base).toEqual(copy)
})

test('joinCandidates excludes the exercise itself and gives the reason for those that cannot be joined', () => {
  const base = item('base', { position: 1 })
  const a2 = item('a2', { position: 2, groupKey: 'A' })           // pair A from the file, the other member
  const b1 = item('b1', { position: 3, groupKey: 'B' })
  const b2 = item('b2', { position: 4, groupKey: 'B' })
  const x = item('x', { position: 5 })                            // already joined in the session
  const x2 = item('x2', { position: 6 })
  const y = item('y', { position: 7 })                            // already has sets done
  const z = item('z', { position: 8 })                            // free
  const a1 = item('a1', { position: 9, groupKey: 'A' })
  const dayItems = [base, a2, b1, b2, x, x2, y, z, a1]
  const result = joinCandidates(base, dayItems, { swaps: {}, joins: [['x', 'x2']] }, [log('y', 1)])
  const reasons = Object.fromEntries(result.map((c) => [c.item.id, c.blockedReason]))
  expect(result.map((c) => c.item.id)).toEqual(['a2', 'b1', 'b2', 'x', 'x2', 'y', 'z', 'a1'])
  expect(reasons).toEqual({
    a2: 'Ya está en el par A', a1: 'Ya está en el par A', b1: 'Ya está en el par B', b2: 'Ya está en el par B',
    x: 'Ya está en una superserie de hoy', x2: 'Ya está en una superserie de hoy',
    y: 'Ya empezaste este ejercicio', z: undefined,
  })
})

test('a groupKey that appears in only one row does not count as a pair from the file', () => {
  const base = item('base')
  const solo = item('solo', { position: 2, groupKey: 'Q' })
  const [c] = joinCandidates(base, [base, solo], emptyOverrides, [])
  expect(c.blockedReason).toBeUndefined()
})

test('the group from the file takes priority over "ya empezaste"', () => {
  const base = item('base')
  const a1 = item('a1', { position: 2, groupKey: 'A' })
  const a2 = item('a2', { position: 3, groupKey: 'A' })
  const result = joinCandidates(base, [base, a1, a2], emptyOverrides, [log('a1')])
  expect(result.map((c) => c.blockedReason)).toEqual(['Ya está en el par A', 'Ya está en el par A'])
})

test('join requires at least 2 exercises', () => {
  expect(join(emptyOverrides, ['a'])).toEqual(emptyOverrides)
  expect(join(emptyOverrides, [])).toEqual(emptyOverrides)
  expect(join(emptyOverrides, ['a', 'a'])).toEqual(emptyOverrides)
  expect(join(emptyOverrides, ['a', 'b'])).toEqual({ swaps: {}, joins: [['a', 'b']] })
})

test('join keeps swaps and adds the group; if an exercise was already in a group, it merges them', () => {
  const o: SessionOverrides = { swaps: { a: 'Alt' }, joins: [['a', 'b']] }
  expect(join(o, ['c', 'd']).joins).toEqual([['a', 'b'], ['c', 'd']])
  const fusion = join(o, ['b', 'c'])
  expect(fusion.joins).toEqual([['a', 'b', 'c']])
  expect(fusion.swaps).toEqual({ a: 'Alt' })
  expect(o.joins).toEqual([['a', 'b']])   // does not mutate
})

test('separate takes an exercise out and keeps the group if 2 or more remain', () => {
  const o: SessionOverrides = { swaps: {}, joins: [['a', 'b', 'c']] }
  expect(separate(o, 'b').joins).toEqual([['a', 'c']])
})

test('separate dissolves the whole group if only one remains', () => {
  const o: SessionOverrides = { swaps: { z: 'Alt' }, joins: [['a', 'b'], ['c', 'd']] }
  expect(separate(o, 'a')).toEqual({ swaps: { z: 'Alt' }, joins: [['c', 'd']] })
  expect(separate(o, 'a').joins.flat()).not.toContain('b')
})

test('separate on an exercise that is in no group changes nothing', () => {
  const o: SessionOverrides = { swaps: {}, joins: [['a', 'b']] }
  expect(separate(o, 'q')).toEqual(o)
})
