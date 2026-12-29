import { useEffect, useSyncExternalStore } from 'react'
import { applyUpdate, useUpdateState } from '../lib/pwa'

const isVisible = () => document.visibilityState !== 'hidden'
function onVisibility(listener: () => void) {
  document.addEventListener('visibilitychange', listener)
  return () => document.removeEventListener('visibilitychange', listener)
}

/**
 * Aplica sola la versión en espera. `ready`: se puede recargar ahora (`undefined`: todavía no se sabe).
 * Solo con la página a la vista: aplicarla recarga también las otras pestañas. Si falla no insiste.
 */
export function usePendingUpdate(ready: boolean | undefined): void {
  const state = useUpdateState()
  const visible = useSyncExternalStore(onVisibility, isVisible)

  useEffect(() => {
    if (ready && visible && state === 'waiting') applyUpdate()
  }, [ready, visible, state])
}
