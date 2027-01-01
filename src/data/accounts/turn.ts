/**
 * The account turns, common to the whole device: the active account and the cookie are just one, not one per
 * database. Without Web Locks this page is enough.
 */
import { inLine, locksOf } from '../sync/lock'

const TURN = 'cuentas'
const QUESTION = 'cuentas:pregunta'

let questions = 0

/** Signing in, signing out, sending the logout and finishing a transfer go one at a time. */
export function inTurn<T>(run: () => Promise<T>, gaveUp: () => T): Promise<T> {
  return inLine(TURN, run, gaveUp)
}

/**
 * Held while a question is shown after accepting the password; returns how to release it. If the page
 * closes, the browser releases it. It is shared: it never makes anyone wait.
 */
export function holdQuestion(): Promise<() => void> {
  const locks = locksOf()
  if (!locks) {
    questions++
    let held = true
    return Promise.resolve(() => {
      if (held) questions--
      held = false
    })
  }
  return new Promise((resolve, reject) => {
    locks.request(QUESTION, { mode: 'shared' }, () => new Promise<void>(release => resolve(() => release()))).catch(reject)
  })
}

/** There is an open question, in this tab or in another. */
export async function questionOpen(): Promise<boolean> {
  const locks = locksOf()
  if (!locks) return questions > 0
  const { held = [] } = await locks.query()
  return held.some(lock => lock.name === QUESTION)
}
