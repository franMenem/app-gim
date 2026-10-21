import { useEffect } from 'react'

/**
 * Pide que la pantalla no se apague mientras `active` sea true. El navegador suelta el bloqueo
 * cuando la página se oculta, así que se vuelve a pedir al volver a estar visible.
 * Sin soporte, o si el navegador lo rechaza, no pasa nada: la app sigue funcionando.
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
        // sin permiso o sin soporte: se reintenta la próxima vez que la página vuelva a estar visible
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
