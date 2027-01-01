import { useEffect } from 'react'

/**
 * Asks for the screen not to turn off while `active` is true. The browser releases the lock
 * when the page is hidden, so it is requested again when it becomes visible again.
 * Without support, or if the browser rejects it, nothing happens: the app keeps working.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active) return
    let stopped = false
    let pending = false
    let sentinel: WakeLockSentinel | undefined

    async function acquire() {
      if (stopped || pending || (sentinel && !sentinel.released)) return
      if (!('wakeLock' in navigator) || !navigator.wakeLock) return
      pending = true
      try {
        const acquired = await navigator.wakeLock.request('screen')
        if (stopped) await acquired.release().catch(() => undefined)
        else sentinel = acquired
      } catch {
        // no permission or no support: it is retried the next time the page becomes visible again
      } finally {
        pending = false
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') void acquire()
    }

    void acquire()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', onVisibility)
      void sentinel?.release().catch(() => undefined)
    }
  }, [active])
}
