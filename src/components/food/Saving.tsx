import { useEffect, useRef, useState, type ReactNode } from 'react'
import { primaryButton } from '../Sheet'

const FAILED = 'No se pudo guardar. Probá de nuevo.'

/** Guardar o borrar desde una pantalla de Comida: un toque doble no repite, la falla se dice y borrar pide dos toques. */
export function useSaving() {
  const [failure, setFailure] = useState<string>()
  const [confirming, setConfirming] = useState(false)
  // sigue puesto si sale bien: un segundo toque no guarda dos veces mientras se sale
  const busy = useRef(false)
  // guardar tarda: si mientras tanto se salió, no se navega
  const shown = useRef(true)
  useEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
    }
  }, [])

  /** `action` puede devolver cómo salir de la pantalla. `explain` cambia el aviso de la falla. */
  async function run(action: () => Promise<void | (() => void)>, explain?: () => Promise<string | undefined>) {
    if (busy.current) return
    busy.current = true
    setFailure(undefined)
    try {
      const leave = await action()
      if (shown.current) leave?.()
    } catch {
      busy.current = false
      setFailure((await explain?.()) ?? FAILED)
    }
  }

  return { failure, confirming, setConfirming, run, clearFailure: () => setFailure(undefined) }
}

type Props = {
  saving: ReturnType<typeof useSaving>
  submitLabel: string
  disabled?: boolean
  /** Con esto aparece "Borrar". */
  onRemove?(): void
  /** Debajo de todo. */
  children?: ReactNode
}

/** El pie de un formulario de Comida: el aviso de falla, el botón que guarda y, si va, el que borra. */
export function SaveFooter({ saving, submitLabel, disabled, onRemove, children }: Props) {
  return (
    <div className="mt-auto flex flex-col gap-2">
      {saving.failure && <p role="alert" className="m-0 text-sm font-semibold text-warn">{saving.failure}</p>}
      <button type="submit" disabled={disabled} className={primaryButton}>{submitLabel}</button>
      {onRemove && (
        <button
          type="button"
          onClick={() => (saving.confirming ? onRemove() : saving.setConfirming(true))}
          className="flex h-12 items-center justify-center font-semibold text-warn"
        >
          {saving.confirming ? 'Tocá otra vez para borrar' : 'Borrar'}
        </button>
      )}
      {children}
    </div>
  )
}
