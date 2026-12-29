import { AccountError } from '../data/accounts/client'

export const NO_ACCESS_TEXT = 'Poné tu contraseña para seguir sincronizando.'
export const NEW_VERSION_TEXT =
  'Hay una versión nueva de la app y hace falta para sincronizar. Tocá Actualizar en Hoy o en Mis rutinas. ' +
  'Si no aparece, cerrá la app y volvé a abrirla.'
export const NOT_FETCHED_TEXT = 'Todavía no pudimos traer los datos de tu cuenta.'
export const FETCHING_TEXT = 'Trayendo tus datos…'
export const FAILED = 'No se pudo. Probá de nuevo.'
const OFFLINE_TEXT = 'Sin conexión. Probá de nuevo cuando tengas señal.'

export const rejectedText = (count: number): string =>
  `${count === 1 ? '1 cambio no se pudo subir.' : `${count} cambios no se pudieron subir.`} Hacé un respaldo y avisá.`

/** Qué decir cuando falla un pedido de un link o de Personas: lo que escribió el servidor, salvo sin señal. */
export function problemText(error: unknown): string {
  if (!(error instanceof AccountError)) return FAILED
  return error.code === 'offline' ? OFFLINE_TEXT : error.text
}
