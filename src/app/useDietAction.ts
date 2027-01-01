import { useRef, useState } from 'react'
import { DietError } from '../domain/food/diet'

export const SAVE_FAILED = 'No se pudo guardar. Probá de nuevo.'

/** A diet change made from the editor: a failure is reported; `run` returns whether it worked. */
export function useDietAction() {
  const [failure, setFailure] = useState<string>()
  async function run(action: () => Promise<unknown>): Promise<boolean> {
    setFailure(undefined)
    try {
      await action()
      return true
    } catch (error) {
      setFailure(error instanceof DietError ? error.message : SAVE_FAILED)
      return false
    }
  }
  return { failure, run }
}

/** One attempt at a time: a double tap does not create two. */
export function useOnce() {
  const busy = useRef(false)
  return (work: () => Promise<unknown>) => {
    if (busy.current) return
    busy.current = true
    void work().finally(() => { busy.current = false })
  }
}
