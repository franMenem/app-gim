import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { applyPendingUpdate, PENDING_UPDATE_KEY } from '../lib/pwa'
import { useRepos } from './ReposProvider'

const isVisible = () => document.visibilityState !== 'hidden'
function onVisibility(listener: () => void) {
  document.addEventListener('visibilitychange', listener)
  return () => document.removeEventListener('visibilitychange', listener)
}

/**
 * `ready`: se puede recargar ahora (`undefined`: todavía no se sabe). Sin `repeat`, se mira una sola vez por
 * montaje. Con `repeat`, solo con la página a la vista: aplicarla recarga también las otras pestañas.
 */
export function usePendingUpdate(ready: boolean | undefined, { repeat = false }: { repeat?: boolean } = {}): void {
  const { meta } = useRepos()
  const pending = useLiveQuery(async () => {
    // en Entrar la base puede fallar, y `useLiveQuery` relanzaría el error al dibujar
    try {
      return (await meta.get(PENDING_UPDATE_KEY)) ?? null
    } catch {
      return undefined
    }
  }, [meta])
  const checked = useRef(false)
  const visible = useSyncExternalStore(onVisibility, isVisible)

  useEffect(() => {
    if (pending === undefined || ready === undefined || (repeat ? !visible : checked.current)) return
    checked.current = true
    if (pending !== null && ready) void applyPendingUpdate(meta)
  }, [pending, ready, repeat, visible, meta])
}
