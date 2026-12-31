import { describe, expect, test } from 'vitest'
import { exerciseNames, separationIds } from './aliases'
import { exerciseKey } from './text'
import type { ExerciseAlias } from './types'

/** "A is B": the `id` is the key of the old name; `at` orders the changes. */
function alias(fromName: string, toName: string, at: number): ExerciseAlias {
  const stamp = new Date(Date.UTC(2026, 0, 1, 0, 0, at)).toISOString()
  return { id: exerciseKey(fromName), fromName, toName, renamedAt: stamp, createdAt: stamp, updatedAt: stamp }
}

/** Every possible order of a short list. */
function orders<T>(list: T[]): T[][] {
  if (list.length < 2) return [list]
  return list.flatMap((head, i) => orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [head, ...rest]))
}

describe('exerciseNames', () => {
  test("with no aliases, the key is the name's own and there is no other name to show", () => {
    const names = exerciseNames([])
    expect(names.keyOf('  Sentadílla ')).toBe('sentadilla')
    expect(names.keysOf('Sentadilla')).toEqual(['sentadilla'])
    expect(names.displayName('Sentadilla')).toBeUndefined()
    expect(names.show('Sentadilla')).toBe('Sentadilla')
    expect(names.formerNames('Sentadilla')).toEqual([])
  })

  test('follows chains: A is B and B is C, so A is C', () => {
    const names = exerciseNames([alias('Uno', 'Dos', 1), alias('Dos', 'Tres', 2)])
    for (const name of ['Uno', 'Dos', 'Tres']) {
      expect(names.keyOf(name)).toBe('tres')
      expect(names.show(name)).toBe('Tres')
      expect([...names.keysOf(name)].sort()).toEqual(['dos', 'tres', 'uno'])
    }
    expect(names.formerNames('Tres').map((a) => a.fromName)).toEqual(['Dos', 'Uno'])
  })

  test.each([
    ['of two', [alias('Uno', 'Dos', 1), alias('Dos', 'Uno', 2)], 'uno', ['Dos']],
    ['of three', [alias('Uno', 'Dos', 1), alias('Dos', 'Tres', 2), alias('Tres', 'Uno', 3)], 'uno', ['Tres', 'Dos']],
  ])('a cycle (%s) is broken the same way in any arrival order', (_, aliases, root, former) => {
    for (const order of orders(aliases)) {
      const names = exerciseNames(order)
      expect(names.keyOf('Dos')).toBe(root)
      expect(names.show('Dos')).toBe('Uno')
      // the ignored one is the root's: it is not listed among the previous names
      expect(names.formerNames('Dos').map((a) => a.fromName)).toEqual(former)
    }
  })

  test('going back to a previous name shows that name', () => {
    const names = exerciseNames([alias('Dos', 'Uno', 2)])
    expect(names.show('Dos')).toBe('Uno')
  })

  test('the name shown is the one from the newest change that points to the root', () => {
    const names = exerciseNames([alias('Uno', 'Tres', 1), alias('Dos', 'Trés', 2)])
    expect(names.show('Uno')).toBe('Trés')
  })

  test('a name that differs only in accents is the same key', () => {
    const names = exerciseNames([alias('Uno', 'Dos', 1)])
    expect(names.keyOf('Dós')).toBe('dos')
    expect(names.show('Dós')).toBe('Dos')
  })
})

describe('separationIds', () => {
  test('with no cycle, removes only the alias of the name being separated', () => {
    expect(separationIds([alias('Uno', 'Dos', 1), alias('Dos', 'Tres', 2)], 'dos')).toEqual(['dos'])
  })

  test.each([
    ['of two', [alias('Uno', 'Dos', 1), alias('Dos', 'Uno', 2)], 'dos'],
    ['of three, the middle one', [alias('Uno', 'Dos', 1), alias('Dos', 'Tres', 2), alias('Tres', 'Uno', 3)], 'dos'],
    ['of three, the last one', [alias('Uno', 'Dos', 1), alias('Dos', 'Tres', 2), alias('Tres', 'Uno', 3)], 'tres'],
  ])('with a cycle (%s), the names are not left joined by the alias that was ignored', (_, aliases, key) => {
    const gone = separationIds(aliases, key)
    const names = exerciseNames(aliases.filter((a) => !gone.includes(a.id)))
    expect(names.keyOf(key)).not.toBe(names.keyOf('Uno'))
  })
})
