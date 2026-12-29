import { useEffect, useId, useRef, useState } from 'react'
import { LINE_MAX, linesToItems, tooLong } from '../../domain/food/diet'
import type { DietItem } from '../../domain/types'

export const dietButton = 'flex min-h-11 flex-1 items-center justify-center rounded-xl border border-dashed border-line2 px-3 text-center text-[15px] font-semibold text-fg'

/**
 * "Escribir": varios renglones, cada uno un alimento. No hay "Cancelar": al salir del campo, de la pantalla o al pasar
 * la app a segundo plano se agrega; vacío, al salir del campo se cierra.
 */
export function WriteBox({ onAdd, onClose }: { onAdd(items: DietItem[]): Promise<boolean>; onClose(): void }) {
  const [text, setText] = useState('')
  const id = useId()
  // lo que está escrito y todavía no se agregó; vacío también mientras se agrega, así va una sola vez
  const waiting = useRef('')
  const adding = useRef(false)
  const add = useRef(onAdd)
  add.current = onAdd
  const long = tooLong(text)

  async function commit() {
    // otra salida mientras se agregaba: la primera decide si se cierra
    if (adding.current) return
    const written = waiting.current
    waiting.current = ''
    const items = linesToItems(written)
    if (items.length === 0) return onClose()
    adding.current = true
    const added = await add.current(items)
    adding.current = false
    if (added) onClose()
    else waiting.current = written
  }
  const latest = useRef(commit)
  latest.current = commit

  // al salir de la pantalla: un renglón demasiado largo va cortado, para no perder lo escrito
  useEffect(() => () => {
    const items = linesToItems(waiting.current)
    waiting.current = ''
    if (items.length > 0) void add.current(items)
  }, [])

  // la app a segundo plano puede no volver; con un renglón demasiado largo se espera a que lo arreglen
  useEffect(() => {
    const onHide = () => {
      const written = waiting.current
      if (document.visibilityState === 'hidden' && written.trim() && !tooLong(written)) void latest.current()
    }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [])

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm text-muted">Un alimento por renglón.</label>
      <textarea
        id={id}
        autoFocus
        rows={4}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          waiting.current = e.target.value
        }}
        onBlur={() => !long && void commit()}
        className="box-border w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[17px] text-fg focus:border-accent"
      />
      {long && <p role="alert" className="m-0 text-sm text-warn">{`Cada renglón puede tener hasta ${LINE_MAX} caracteres.`}</p>}
      <button
        type="button"
        disabled={long}
        // sin esto el campo pierde el foco antes del toque y se agrega al salir, no con el botón
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => void commit()}
        className="flex h-11 items-center justify-center rounded-xl bg-accent font-bold text-onaccent disabled:opacity-40"
      >
        Agregar
      </button>
    </div>
  )
}
