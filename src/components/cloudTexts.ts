import { AccountError } from '../data/accounts/client'

export const NO_ACCESS_TEXT = 'Poné tu contraseña para seguir sincronizando.'
export const NEW_VERSION_TEXT = 'Hay una versión nueva de la app. Cerrala y volvé a abrirla para sincronizar.'
export const FAILED = 'No se pudo. Probá de nuevo.'
const OFFLINE_TEXT = 'Sin conexión. Probá de nuevo cuando tengas señal.'

/** Qué decir cuando falla un pedido de un link o de Personas: lo que escribió el servidor, salvo sin señal. */
export function problemText(error: unknown): string {
  if (!(error instanceof AccountError)) return FAILED
  return error.code === 'offline' ? OFFLINE_TEXT : error.text
}
