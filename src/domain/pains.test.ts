import { describe, expect, test } from 'vitest'
import { injuryList, nameTaken, painsOf, sessionWithPains, sessionWithoutPain, validInjuryName } from './pains'
import type { Injury, Session } from './types'

const at = '2026-10-01T12:00:00.000Z'
const session = (extra: Partial<Session> = {}): Session => ({
  id: 's1', routineId: 'r1', dayId: 'd1', startedAt: at, overrides: { swaps: {}, joins: [] }, createdAt: at, updatedAt: at, ...extra,
})
const injury = (id: string, name: string, isActive = true): Injury => ({ id, name, isActive, createdAt: at, updatedAt: at })

describe('pain answers', () => {
  test('merges the fixed columns with the others', () => {
    expect(painsOf(session({ heelPain: 0, kneePain: 4, pains: { x1: 7 } }))).toEqual({ heel: 0, knee: 4, x1: 7 })
    expect(painsOf(session())).toEqual({})
  })

  test('the fixed ones go to their columns and the others to pains', () => {
    expect(sessionWithPains(session(), { heel: 0, x1: 3 })).toEqual(session({ heelPain: 0, pains: { x1: 3 } }))
    expect(sessionWithPains(session(), {})).toEqual(session())
  })

  test('removing an injury drops the column or the key, and tells when there was none', () => {
    expect(sessionWithoutPain(session({ heelPain: 2, notes: 'n' }), 'heel')).toEqual(session({ notes: 'n' }))
    expect(sessionWithoutPain(session({ pains: { x1: 1, x2: 2 } }), 'x1')).toEqual(session({ pains: { x2: 2 } }))
    expect(sessionWithoutPain(session({ pains: { x1: 1 } }), 'x1')).toEqual(session())
    expect(sessionWithoutPain(session({ kneePain: 1 }), 'heel')).toBeUndefined()
  })
})

describe('the injury list', () => {
  test('with no rows, "Talón" and "Rodilla" show up only if some session has that column', () => {
    expect(injuryList([], [session()])).toEqual([])
    expect(injuryList([], [session({ kneePain: 0 })])).toMatchObject([{ id: 'knee', name: 'Rodilla', isActive: true }])
  })

  test('the row overrides the virtual one and an answer without an injury does not show up', () => {
    const rows = [injury('heel', 'Tobillo', false)]
    expect(injuryList(rows, [session({ heelPain: 3, pains: { nobody: 2 } })])).toEqual(rows)
  })

  test('a name is not repeated among the active ones, ignoring case and accents', () => {
    const list = [injury('a', 'Talón'), injury('b', 'Codo', false)]
    expect(nameTaken(list, ' talon ')).toBe(true)
    expect(nameTaken(list, 'TALÓN', 'a')).toBe(false)
    expect(nameTaken(list, 'codo')).toBe(false)
  })

  test('a name is 1 to 40 characters long', () => {
    expect(validInjuryName('  ')).toBeUndefined()
    expect(validInjuryName(' Muñeca ')).toBe('Muñeca')
    expect(validInjuryName('a'.repeat(40))).toBe('a'.repeat(40))
    expect(validInjuryName('a'.repeat(41))).toBeUndefined()
  })
})
