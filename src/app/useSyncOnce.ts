/** Al abrir desde una notificación algo que este teléfono todavía no tiene. */
import { useEffect, useRef, useState } from 'react'
import { useAccount } from '../data/CloudProvider'

/** Con `needed`, pide una sincronización, una sola vez. Devuelve `true` cuando terminó, bien o mal. */
export function useSyncOnce(needed: boolean): boolean {
  const { syncNow } = useAccount()
  const [done, setDone] = useState(false)
  const asked = useRef(false)

  useEffect(() => {
    if (!needed || asked.current) return
    asked.current = true
    syncNow().catch(() => undefined).finally(() => setDone(true))
  }, [needed, syncNow])

  return done
}
