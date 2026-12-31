import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { DIET_PATH } from '../../app/foodPaths'
import { DIET_GONE, DietError, OPTION_GONE } from '../../domain/food/diet'
import { primaryButton } from '../Sheet'

const FAILED = 'No se pudo guardar. Probá de nuevo.'

/** Save or delete from a "Comida" screen: a double tap does not repeat, failure is reported, delete takes two taps. */
export function useSaving() {
  const [failure, setFailure] = useState<string>()
  const [confirming, setConfirming] = useState(false)
  // it stays set if it goes well: a second tap does not save twice while leaving
  const busy = useRef(false)
  // saving takes a while: if the screen was left meanwhile, no navigation happens
  const shown = useRef(true)
  useEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
    }
  }, [])

  /** `action` may return how to leave the screen. `explain` changes the failure notice. */
  async function run(action: () => Promise<void | (() => void)>, explain?: () => Promise<string | undefined>) {
    if (busy.current) return
    busy.current = true
    setFailure(undefined)
    try {
      const leave = await action()
      if (shown.current) leave?.()
    } catch (error) {
      busy.current = false
      setFailure(error instanceof DietError ? error.message : (await explain?.()) ?? FAILED)
    }
  }

  return { failure, confirming, setConfirming, run, clearFailure: () => setFailure(undefined) }
}

type Props = {
  saving: ReturnType<typeof useSaving>
  submitLabel: string
  disabled?: boolean
  /** With this, "Borrar" appears. */
  onRemove?(): void
  removeText?: string
  confirmText?: string
  /** Below everything. */
  children?: ReactNode
}

/** The footer of a "Comida" form: the failure notice, the button that saves and, if any, the one that deletes. */
export function SaveFooter({ saving, submitLabel, disabled, onRemove, removeText = 'Borrar', confirmText = 'Tocá otra vez para borrar', children }: Props) {
  return (
    <div className="mt-auto flex flex-col gap-2">
      {saving.failure && <p role="alert" className="m-0 text-sm font-semibold text-warn">{saving.failure}</p>}
      {(saving.failure === DIET_GONE || saving.failure === OPTION_GONE) && (
        <Link to={DIET_PATH} replace className="flex h-11 items-center justify-center font-semibold text-accent">Ir a tu dieta</Link>
      )}
      <button type="submit" disabled={disabled} className={primaryButton}>{submitLabel}</button>
      {onRemove && (
        <button
          type="button"
          onClick={() => (saving.confirming ? onRemove() : saving.setConfirming(true))}
          className="flex h-12 items-center justify-center font-semibold text-warn"
        >
          {saving.confirming ? confirmText : removeText}
        </button>
      )}
      {children}
    </div>
  )
}
