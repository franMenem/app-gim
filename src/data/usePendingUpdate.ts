import { useEffect, useSyncExternalStore } from 'react'
import { applyUpdate, useUpdateState } from '../lib/pwa'

const isVisible = () => document.visibilityState !== 'hidden'
function onVisibility(listener: () => void) {
  document.addEventListener('visibilitychange', listener)
  return () => document.removeEventListener('visibilitychange', listener)
}

/**
 * Applies the waiting version by itself. `ready`: it can reload now (`undefined`: not known yet).
 * Only with the page on view: applying it also reloads the other tabs. If it fails it does not insist.
 */
export function usePendingUpdate(ready: boolean | undefined): void {
  const state = useUpdateState()
  const visible = useSyncExternalStore(onVisibility, isVisible)

  useEffect(() => {
    if (ready && visible && state === 'waiting') applyUpdate()
  }, [ready, visible, state])
}
