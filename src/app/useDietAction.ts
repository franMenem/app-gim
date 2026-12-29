import { useState } from 'react'
import { DietError } from '../domain/food/diet'

export const SAVE_FAILED = 'No se pudo guardar. Probá de nuevo.'

/** Un cambio de la dieta hecho desde el editor: la falla se dice; `run` devuelve si salió. */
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
