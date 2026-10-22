import type { MetaRepo } from '../data/repositories'

/** Clave de `meta` que avisa que hay una versión nueva de la app esperando. */
export const PENDING_UPDATE_KEY = 'pendingUpdate'

type Applier = (reloadPage?: boolean) => Promise<void>

let applier: Applier | undefined

/** Registra cómo aplicar la versión nueva del service worker (lo conecta `main.tsx`). */
export function setUpdateApplier(fn: Applier | undefined): void {
  applier = fn
}

/** Cuando el service worker descargó una versión nueva, la deja anotada; no se aplica sola. */
export function markUpdatePending(meta: MetaRepo): void {
  void meta.set(PENDING_UPDATE_KEY, '1').catch(() => undefined)
}

/**
 * Aplica la versión nueva (el service worker toma el control y la página se recarga).
 * Borra la marca antes, así una falla no deja a Inicio recargando en bucle.
 */
export async function applyPendingUpdate(meta: MetaRepo): Promise<void> {
  if (!applier) return
  try {
    await meta.set(PENDING_UPDATE_KEY, undefined)
    await applier(true)
  } catch {
    // si no se pudo aplicar, la app sigue con la versión que tiene
  }
}

/** Le pide al navegador que no borre los datos de la app por falta de espacio. Nunca falla. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false
  } catch {
    return false
  }
}
