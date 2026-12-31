import { useEffect, useId, useRef, useState } from 'react'
import { LINE_MAX, linesToItems, tooLong } from '../../domain/food/diet'
import type { DietItem } from '../../domain/types'

export const dietButton = 'flex min-h-11 flex-1 items-center justify-center rounded-xl border border-dashed border-line2 px-3 text-center text-[15px] font-semibold text-fg'

/**
 * "Escribir": several lines, each one a food. There is no "Cancelar": on leaving the field, the screen or when the app
 * goes to the background it is added; if empty, leaving the field closes it.
 */
export function WriteBox({ onAdd, onClose }: { onAdd(items: DietItem[]): Promise<boolean>; onClose(): void }) {
  const [text, setText] = useState('')
  const id = useId()
  // what is written and not yet added; empty also while it is being added, so it goes only once
  const waiting = useRef('')
  const adding = useRef(false)
  const add = useRef(onAdd)
  add.current = onAdd
  const long = tooLong(text)

  async function commit() {
    // another exit while it was being added: the first one decides whether it closes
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

  // on leaving the screen: a line that is too long is added truncated, so as not to lose what was written
  useEffect(() => () => {
    const items = linesToItems(waiting.current)
    waiting.current = ''
    if (items.length > 0) void add.current(items)
  }, [])

  // the app in the background may not come back; with a line that is too long we wait for it to be fixed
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
        // without this the field loses focus before the tap and it is added on leaving, not with the button
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => void commit()}
        className="flex h-11 items-center justify-center rounded-xl bg-accent font-bold text-onaccent disabled:opacity-40"
      >
        Agregar
      </button>
    </div>
  )
}
