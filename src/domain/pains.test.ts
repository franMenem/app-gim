import { describe, expect, test } from 'vitest'
import { injuryList, nameTaken, painsOf, sessionWithPains, sessionWithoutPain, validInjuryName } from './pains'
import type { Injury, Session } from './types'

const at = '2026-10-01T12:00:00.000Z'
const session = (extra: Partial<Session> = {}): Session => ({
  id: 's1', routineId: 'r1', dayId: 'd1', startedAt: at, overrides: { swaps: {}, joins: [] }, createdAt: at, updatedAt: at, ...extra,
})
const injury = (id: string, name: string, isActive = true): Injury => ({ id, name, isActive, createdAt: at, updatedAt: at })

describe('respuestas de dolor', () => {
  test('junta las columnas fijas con las demás', () => {
    expect(painsOf(session({ heelPain: 0, kneePain: 4, pains: { x1: 7 } }))).toEqual({ heel: 0, knee: 4, x1: 7 })
    expect(painsOf(session())).toEqual({})
  })

  test('las fijas van a sus columnas y las demás a pains', () => {
    expect(sessionWithPains(session(), { heel: 0, x1: 3 })).toEqual(session({ heelPain: 0, pains: { x1: 3 } }))
    expect(sessionWithPains(session(), {})).toEqual(session())
  })

  test('quitar una lesión saca la columna o la clave, y avisa si no tenía', () => {
    expect(sessionWithoutPain(session({ heelPain: 2, notes: 'n' }), 'heel')).toEqual(session({ notes: 'n' }))
    expect(sessionWithoutPain(session({ pains: { x1: 1, x2: 2 } }), 'x1')).toEqual(session({ pains: { x2: 2 } }))
    expect(sessionWithoutPain(session({ pains: { x1: 1 } }), 'x1')).toEqual(session())
    expect(sessionWithoutPain(session({ kneePain: 1 }), 'heel')).toBeUndefined()
  })
})

describe('la lista de lesiones', () => {
  test('sin filas, Talón y Rodilla aparecen solo si alguna sesión tiene esa columna', () => {
    expect(injuryList([], [session()])).toEqual([])
    expect(injuryList([], [session({ kneePain: 0 })])).toMatchObject([{ id: 'knee', name: 'Rodilla', isActive: true }])
  })

  test('la fila manda sobre la virtual y una respuesta sin lesión no aparece', () => {
    const rows = [injury('heel', 'Tobillo', false)]
    expect(injuryList(rows, [session({ heelPain: 3, pains: { nobody: 2 } })])).toEqual(rows)
  })

  test('el nombre no se repite entre las activas, sin mayúsculas ni tildes', () => {
    const list = [injury('a', 'Talón'), injury('b', 'Codo', false)]
    expect(nameTaken(list, ' talon ')).toBe(true)
    expect(nameTaken(list, 'TALÓN', 'a')).toBe(false)
    expect(nameTaken(list, 'codo')).toBe(false)
  })

  test('el nombre tiene de 1 a 40 caracteres', () => {
    expect(validInjuryName('  ')).toBeUndefined()
    expect(validInjuryName(' Muñeca ')).toBe('Muñeca')
    expect(validInjuryName('a'.repeat(40))).toBe('a'.repeat(40))
    expect(validInjuryName('a'.repeat(41))).toBeUndefined()
  })
})
