import { groupOptions, moveStep, nextGroupKey, regroup, REST_PRESETS, type GroupChoice } from './editing'
import type { RoutineItem } from './types'

function item(id: string, extra: Partial<RoutineItem> = {}): RoutineItem {
  return {
    id, dayId: 'd1', position: 0, block: 'Fuerza', name: `Ejercicio ${id}`, sets: 3, reps: '5', alternatives: [],
    createdAt: '2026-10-01T00:00:00.000Z', updatedAt: '2026-10-01T00:00:00.000Z', ...extra,
  }
}

/** Builds a day with positions 0..n-1 in the order received. */
const day = (...items: RoutineItem[]) => items.map((it, position) => ({ ...it, position }))

/** Applies a move the way the repository does (`moveItem`) and returns the resulting ids with their group. */
function applyMove(items: RoutineItem[], id: string, direction: -1 | 1): string[] | undefined {
  const move = moveStep(items, id, direction)
  if (!move) return undefined
  const others = items.filter((i) => i.id !== id)
  const moved = items.find((i) => i.id === id)!
  const result = [...others.slice(0, move.toPosition), moved, ...others.slice(move.toPosition)]
  return result.map((i) => (i.id === id && move.clearGroup ? `${i.id}(suelto)` : i.id))
}

describe('moveStep', () => {
  test('moves a standalone exercise one position within its block', () => {
    const items = day(item('a'), item('b'), item('c'))
    expect(applyMove(items, 'b', -1)).toEqual(['b', 'a', 'c'])
    expect(applyMove(items, 'b', 1)).toEqual(['a', 'c', 'b'])
  })

  test('does not move past the edge of the day or of the block', () => {
    const items = day(item('a'), item('b', { block: 'Accesorios' }), item('c', { block: 'Accesorios' }))
    expect(moveStep(items, 'a', -1)).toBeUndefined()
    expect(moveStep(items, 'a', 1)).toBeUndefined() // the neighbor belongs to another block
    expect(moveStep(items, 'b', -1)).toBeUndefined()
    expect(moveStep(items, 'c', 1)).toBeUndefined()
    expect(applyMove(items, 'c', -1)).toEqual(['a', 'c', 'b'])
  })

  test('within the same group it is a simple swap and the group is kept', () => {
    const items = day(item('a1', { groupKey: 'A' }), item('a2', { groupKey: 'A' }), item('x'))
    expect(moveStep(items, 'a2', -1)).toEqual({ toPosition: 0, clearGroup: false })
  })

  test('a standalone exercise jumps over the whole group instead of landing in the middle', () => {
    const items = day(item('x'), item('a1', { groupKey: 'A' }), item('a2', { groupKey: 'A' }), item('y'))
    expect(applyMove(items, 'x', 1)).toEqual(['a1', 'a2', 'x', 'y'])
    expect(applyMove(items, 'y', -1)).toEqual(['x', 'y', 'a1', 'a2'])
  })

  test('an exercise that leaves the edge of its group becomes standalone and the group is not split', () => {
    const items = day(item('x'), item('a1', { groupKey: 'A' }), item('a2', { groupKey: 'A' }), item('y'))
    expect(applyMove(items, 'a2', 1)).toEqual(['x', 'a1', 'y', 'a2(suelto)'])
    expect(applyMove(items, 'a1', -1)).toEqual(['a1(suelto)', 'x', 'a2', 'y'])
  })

  test('an exercise with no groupmates does not become standalone when moved', () => {
    const items = day(item('x'), item('a1', { groupKey: 'A' }))
    expect(moveStep(items, 'a1', -1)).toEqual({ toPosition: 0, clearGroup: false })
  })

  test('going from one group to another jumps over the neighboring group and leaves its own', () => {
    const items = day(item('a1', { groupKey: 'A' }), item('a2', { groupKey: 'A' }), item('b1', { groupKey: 'B' }), item('b2', { groupKey: 'B' }))
    expect(applyMove(items, 'a2', 1)).toEqual(['a1', 'b1', 'b2', 'a2(suelto)'])
  })
})

describe('regroup', () => {
  const items = day(
    item('x'),
    item('a1', { groupKey: 'A' }),
    item('a2', { groupKey: 'A' }),
    item('a3', { groupKey: 'A' }),
    item('y', { block: 'Accesorios' }),
    item('b1', { groupKey: 'B', block: 'Accesorios' }),
    item('b2', { groupKey: 'B', block: 'Accesorios' }),
  )
  const choose = (id: string, choice: GroupChoice) => regroup(items, id, choice)

  test('moving to an existing group takes its block and places it right after the last one in the group', () => {
    expect(choose('x', { kind: 'group', key: 'A' })).toEqual({ groupKey: 'A', block: 'Fuerza', toPosition: 3 })
    expect(choose('x', { kind: 'group', key: 'B' })).toEqual({ groupKey: 'B', block: 'Accesorios', toPosition: 6 })
  })

  test('choosing the group it already has changes nothing', () => {
    expect(choose('a2', { kind: 'group', key: 'A' })).toEqual({ groupKey: 'A', block: 'Fuerza' })
  })

  test('becoming standalone: at the edge it stays where it is, in the middle it leaves the group', () => {
    expect(choose('a1', { kind: 'loose' })).toEqual({ block: 'Fuerza' })
    expect(choose('a3', { kind: 'loose' })).toEqual({ block: 'Fuerza' })
    expect(choose('a2', { kind: 'loose' })).toEqual({ block: 'Fuerza', toPosition: 3 })
  })

  test('a new group uses the first free letter and, if it came from the middle of a group, leaves it', () => {
    expect(choose('x', { kind: 'new' })).toEqual({ groupKey: 'C', block: 'Fuerza' })
    expect(choose('a2', { kind: 'new' })).toEqual({ groupKey: 'C', block: 'Fuerza', toPosition: 3 })
  })

  test('going from one group to another moves the exercise next to the new one and does not split the previous one', () => {
    expect(choose('a2', { kind: 'group', key: 'B' })).toEqual({ groupKey: 'B', block: 'Accesorios', toPosition: 6 })
  })

  test('a group with only a key and no other exercises is treated as a new group', () => {
    expect(regroup(day(item('x'), item('y')), 'x', { kind: 'group', key: 'Z' })).toEqual({ groupKey: 'Z', block: 'Fuerza' })
  })
})

describe('nextGroupKey', () => {
  test('returns the first letter the day does not use', () => {
    expect(nextGroupKey(day(item('x')))).toBe('A')
    expect(nextGroupKey(day(item('a', { groupKey: 'A' }), item('c', { groupKey: 'C' })))).toBe('B')
  })

  test('when the letters run out it continues with A2, B2…', () => {
    const all = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((k) => item(`i${k}`, { groupKey: k }))
    expect(nextGroupKey(day(...all))).toBe('A2')
  })
})

describe('groupOptions', () => {
  test("offers standalone, the day's groups with their members (pair if it ends up with two, superset if more) and a new group", () => {
    const items = day(
      item('a1', { name: 'Back Squat', groupKey: 'A' }),
      item('a2', { name: 'Box Jump', groupKey: 'A' }),
      item('b1', { name: 'Press', groupKey: 'B' }),
      item('b2', { name: 'Remo', groupKey: 'B' }),
      item('b3', { name: 'Curl', groupKey: 'B' }),
      item('x', { name: 'Plancha' }),
    )
    expect(groupOptions(items, 'x')).toEqual([
      { value: 'loose', label: 'Suelto', short: 'Suelto' },
      { value: 'group:A', label: 'Superserie A (con Back Squat y Box Jump)', short: 'Grupo A: Back Squat y Box Jump' },
      { value: 'group:B', label: 'Superserie B (con Press, Remo y Curl)', short: 'Grupo B: Press, Remo y Curl' },
      { value: 'new', label: 'Nuevo grupo', short: 'Nuevo grupo' },
    ])
  })

  test('for an exercise in a pair names only the others; with no groupmates says it is alone', () => {
    const items = day(item('a1', { name: 'Back Squat', groupKey: 'A' }), item('a2', { name: 'Box Jump', groupKey: 'A' }), item('s', { name: 'Solo', groupKey: 'S' }))
    expect(groupOptions(items, 'a1').map((o) => o.label)).toEqual(['Suelto', 'Par A (con Box Jump)', 'Par S (con Solo)', 'Nuevo grupo'])
    expect(groupOptions(items, 's').map((o) => o.label)).toEqual(['Suelto', 'Superserie A (con Back Squat y Box Jump)', 'Grupo S (sin otros ejercicios)', 'Nuevo grupo'])
  })

  /** The short text of the first group, seen from a standalone exercise that is at the end. */
  const shortOf = (key: string, ...names: string[]) =>
    groupOptions(day(...names.map((name, i) => item(`m${i}`, { name, groupKey: key })), item('x')), 'x')[1].short

  const lunge = 'Ronda lunar con cambios de ritmo en la pista del barrio norte'
  const squat = 'Sentadilla búlgara con mancuernas'
  const bench = 'Press inclinado con agarre cerrado'

  test('the short text is the whole text if it fits in 32 characters', () => {
    expect(shortOf('A', 'Remo alto')).toBe('Par A (con Remo alto)')
  })

  test('the short text of a long group puts the key first and cuts the names to fit 32', () => {
    expect(shortOf('C', lunge)).toBe('Grupo C: Ronda lunar con cambio…')
    expect(shortOf('A', squat, bench)).toBe('Grupo A: Sentadill… y Press inc…')
    expect(shortOf('A', 'Remo', bench)).toBe('Grupo A: Remo y Press inclinado…')
    expect(shortOf('A', bench, 'Remo')).toBe('Grupo A: Press inclinado… y Remo')
    expect(shortOf('A', squat, 'Remo', 'Curl')).toBe('Grupo A: Sentadilla búl… y 2 más')
  })

  test('with no other exercises and a long key, the key is cut', () => {
    const items = day(item('s', { groupKey: 'Circuito de movilidad' }))
    expect(groupOptions(items, 's')[1]).toEqual({
      value: 'group:Circuito de movilidad',
      label: 'Grupo Circuito de movilidad (sin otros ejercicios)',
      short: 'Grupo Circ…dad (sin otros)',
    })
  })

  test('two long keys that look the same once cut get a number', () => {
    const items = day(
      item('a', { name: 'Remo alto', groupKey: 'Circuito de movilidad' }),
      item('b', { name: 'Remo alto', groupKey: 'Circuito de velocidad' }),
      item('x'),
    )
    expect(groupOptions(items, 'x').map((o) => o.short)).toEqual([
      'Suelto', '1. Grupo Circ…dad: Remo alto', '2. Grupo Circ…dad: Remo alto', 'Nuevo grupo',
    ])
  })
})

test('the quick rest times are the ones from the approved screen', () => {
  expect(REST_PRESETS).toEqual([20, 45, 60, 90, 120, 180])
})
