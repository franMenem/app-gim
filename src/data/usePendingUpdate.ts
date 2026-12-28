import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef } from 'react'
import { applyPendingUpdate, PENDING_UPDATE_KEY } from '../lib/pwa'
import { useRepos } from './ReposProvider'

/** `ready`: se puede recargar ahora (`undefined`: todavía no se sabe). Sin `repeat`, se mira una sola vez por montaje. */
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

  useEffect(() => {
    if (pending === undefined || ready === undefined || (checked.current && !repeat)) return
    checked.current = true
    if (pending !== null && ready) void applyPendingUpdate(meta)
  }, [pending, ready, repeat, meta])
}
