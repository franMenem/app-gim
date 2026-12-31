/**
 * The injuries and their scores. "Talón" and "Rodilla" predate the user's own list: they keep their columns in the
 * session (`heelPain`, `kneePain`) with a reserved id, and the others go in `pains`. Only here is the difference
 * known.
 */
import { exerciseKey } from './text'
import type { Injury, Session } from './types'

const FIXED = [
  { id: 'heel', name: 'Talón', column: 'heelPain' },
  { id: 'knee', name: 'Rodilla', column: 'kneePain' },
] as const

const MAX_NAME = 40

export type InjuryEntry = Pick<Injury, 'id' | 'name' | 'isActive'>

export function painsOf(session: Session): Record<string, number> {
  const fixed = FIXED.flatMap(({ id, column }) => (session[column] === undefined ? [] : [[id, session[column]] as const]))
  return { ...Object.fromEntries(fixed), ...session.pains }
}

/** The session with these answers, each one in its place. */
export function sessionWithPains(session: Session, answers: Record<string, number>): Session {
  const result = { ...session }
  const rest = { ...result.pains }
  for (const [id, value] of Object.entries(answers)) {
    const fixed = FIXED.find((f) => f.id === id)
    if (fixed) result[fixed.column] = value
    else rest[id] = value
  }
  if (Object.keys(rest).length) result.pains = rest
  return result
}

/** The session without the answer for that injury; `undefined` if it did not have it. */
export function sessionWithoutPain(session: Session, id: string): Session | undefined {
  if (painsOf(session)[id] === undefined) return undefined
  const result = { ...session }
  const fixed = FIXED.find((f) => f.id === id)
  if (fixed) delete result[fixed.column]
  if (result.pains) {
    const { [id]: _gone, ...rest } = result.pains
    if (Object.keys(rest).length) result.pains = rest
    else delete result.pains
  }
  return result
}

/** The saved ones, plus "Talón" or "Rodilla" if they have no row and some session answered them. */
export function injuryList(rows: Injury[], sessions: Session[]): InjuryEntry[] {
  const virtual = FIXED.filter(({ id, column }) => !rows.some((r) => r.id === id) && sessions.some((s) => s[column] !== undefined))
    .map(({ id, name }) => ({ id, name, isActive: true }))
  const byName = (a: InjuryEntry, b: InjuryEntry) => a.name.localeCompare(b.name, 'es') || a.id.localeCompare(b.id)
  return [...virtual, ...rows].sort(byName)
}

/** Ignoring case and accents, among the active ones. */
export function nameTaken(list: InjuryEntry[], name: string, exceptId?: string): boolean {
  return list.some((i) => i.isActive && i.id !== exceptId && exerciseKey(i.name) === exerciseKey(name))
}

export function validInjuryName(text: string): string | undefined {
  const name = text.trim()
  return name.length >= 1 && name.length <= MAX_NAME ? name : undefined
}
