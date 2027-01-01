/** On opening from a notification something that this phone does not have yet. */
import { useEffect, useRef, useState } from 'react'
import { useAccount } from '../data/CloudProvider'

/** With `needed`, requests a sync, only once. Returns `true` when it finished, well or badly. */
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
