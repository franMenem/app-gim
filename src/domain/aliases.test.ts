import { describe, expect, test } from 'vitest'
import { exerciseNames, separationIds } from './aliases'
import { exerciseKey } from './text'
import type { ExerciseAlias } from './types'

/** "A es B": el `id` es la clave del nombre viejo; `at` ordena los cambios. */
function alias(fromName: string, toName: string, at: number): ExerciseAlias {
  const stamp = new Date(Date.UTC(2026, 0, 1, 0, 0, at)).toISOString()
  return { id: exerciseKey(fromName), fromName, toName, renamedAt: stamp, createdAt: stamp, updatedAt: stamp }
}

/** Todos los órdenes posibles de una lista corta. */
function orders<T>(list: T[]): T[][] {
  if (list.length < 2) return [list]
  return list.flatMap((head, i) => orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [head, ...rest]))
}

describe('exerciseNames', () => {
  test('sin equivalencias, la clave es la del nombre y no hay otro que mostrar', () => {
    const names = exerciseNames([])
    expect(names.keyOf('  Sentadílla ')).toBe('sentadilla')
    expect(names.keysOf('Sentadilla')).toEqual(['sentadilla'])
    expect(names.displayName('Sentadilla')).toBeUndefined()
    expect(names.show('Sentadilla')).toBe('Sentadilla')
    expect(names.formerNames('Sentadilla')).toEqual([])
  })

  test('sigue las cadenas: A es B y B es C, entonces A es C', () => {
    const names = exerciseNames([alias('Uno', 'Dos', 1), alias('Dos', 'Tres', 2)])
    for (const name of ['Uno', 'Dos', 'Tres']) {
      expect(names.keyOf(name)).toBe('tres')
      expect(names.show(name)).toBe('Tres')
      expect([...names.keysOf(name)].sort()).toEqual(['dos', 'tres', 'uno'])
    }
    expect(names.formerNames('Tres').map((a) => a.fromName)).toEqual(['Dos', 'Uno'])
  })

  test.each([
    ['de dos', [alias('Uno', 'Dos', 1), alias('Dos', 'Uno', 2)], 'uno', ['Dos']],
    ['de tres', [alias('Uno', 'Dos', 1), alias('Dos', 'Tres', 2), alias('Tres', 'Uno', 3)], 'uno', ['Tres', 'Dos']],
  ])('un círculo %s se corta igual en cualquier orden de llegada', (_, aliases, root, former) => {
    for (const order of orders(aliases)) {
      const names = exerciseNames(order)
      expect(names.keyOf('Dos')).toBe(root)
      expect(names.show('Dos')).toBe('Uno')
      // la ignorada es la de la raíz: no figura entre los nombres anteriores
      expect(names.formerNames('Dos').map((a) => a.fromName)).toEqual(former)
    }
  })

  test('volver a un nombre anterior muestra ese nombre', () => {
    const names = exerciseNames([alias('Dos', 'Uno', 2)])
    expect(names.show('Dos')).toBe('Uno')
  })

  test('el nombre que se muestra es el del cambio más nuevo que apunta a la raíz', () => {
    const names = exerciseNames([alias('Uno', 'Tres', 1), alias('Dos', 'Trés', 2)])
    expect(names.show('Uno')).toBe('Trés')
  })

  test('un nombre que solo cambia en acentos es la misma clave', () => {
    const names = exerciseNames([alias('Uno', 'Dos', 1)])
    expect(names.keyOf('Dós')).toBe('dos')
    expect(names.show('Dós')).toBe('Dos')
  })
})

describe('separationIds', () => {
  test('sin círculo, borra solo la del nombre que se separa', () => {
    expect(separationIds([alias('Uno', 'Dos', 1), alias('Dos', 'Tres', 2)], 'dos')).toEqual(['dos'])
  })

  test.each([
    ['de dos', [alias('Uno', 'Dos', 1), alias('Dos', 'Uno', 2)], 'dos'],
    ['de tres, el del medio', [alias('Uno', 'Dos', 1), alias('Dos', 'Tres', 2), alias('Tres', 'Uno', 3)], 'dos'],
    ['de tres, el último', [alias('Uno', 'Dos', 1), alias('Dos', 'Tres', 2), alias('Tres', 'Uno', 3)], 'tres'],
  ])('con un círculo %s, no quedan unidos por la que se ignoraba', (_, aliases, key) => {
    const gone = separationIds(aliases, key)
    const names = exerciseNames(aliases.filter((a) => !gone.includes(a.id)))
    expect(names.keyOf(key)).not.toBe(names.keyOf('Uno'))
  })
})
