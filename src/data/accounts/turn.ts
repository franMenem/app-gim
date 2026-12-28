/**
 * Los turnos de las cuentas, comunes a todo el dispositivo: la cuenta activa y la cookie son una sola, no una por
 * base. Sin Web Locks alcanza con esta página.
 */
import { inLine, locksOf } from '../sync/lock'

const TURN = 'cuentas'
const QUESTION = 'cuentas:pregunta'

let questions = 0

/** Entrar, salir, mandar la salida y terminar un traspaso van de a uno. */
export function inTurn<T>(run: () => Promise<T>, gaveUp: () => T): Promise<T> {
  return inLine(TURN, run, gaveUp)
}

/**
 * Se retiene mientras se muestra una pregunta después de aceptar la contraseña; devuelve cómo soltarlo. Si la página
 * se cierra, lo suelta el navegador. Es compartido: nunca hace esperar.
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

/** Hay una pregunta abierta, en esta pestaña o en otra. */
export async function questionOpen(): Promise<boolean> {
  const locks = locksOf()
  if (!locks) return questions > 0
  const { held = [] } = await locks.query()
  return held.some(lock => lock.name === QUESTION)
}
