import { useEffect, useRef } from 'react'
import { formatWeight } from '../domain/text'

export type SetValues = { weightKg?: number; reps?: number; durationSeconds?: number }
export type SetState = 'done' | 'next' | 'pending'

const LONG_PRESS_MS = 500

/** Texto para lectores de pantalla: "75 kg por 5", "3 repeticiones", "30 segundos". */
export function describeValues({ weightKg, reps, durationSeconds }: SetValues): string {
  const timed = durationSeconds !== undefined
  const amount = timed ? durationSeconds : reps
  if (weightKg !== undefined) {
    return amount === undefined ? `${formatWeight(weightKg)} kg` : `${formatWeight(weightKg)} kg por ${amount}${timed ? ' segundos' : ''}`
  }
  if (amount === undefined) return 'sin valores'
  return timed ? `${amount} segundos` : `${amount} ${amount === 1 ? 'repetición' : 'repeticiones'}`
}

function amountText(values: SetValues): string | undefined {
  if (values.durationSeconds !== undefined) return `${values.durationSeconds} s`
  if (values.reps !== undefined) return String(values.reps)
  return undefined
}

const check = (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
)

type Props = {
  setNumber: number
  state: SetState
  values: SetValues
  onTap: () => void
  onLongPress: () => void
}

/**
 * Casilla de una serie. Tocar tilda (o edita si ya estaba hecha); mantener presionada 500 ms abre el editor.
 */
export function SetCell({ setNumber, state, values, onTap, onLongPress }: Props) {
  const timer = useRef<number | undefined>(undefined)
  const fired = useRef(false)

  const cancel = () => {
    if (timer.current !== undefined) window.clearTimeout(timer.current)
    timer.current = undefined
  }
  useEffect(() => cancel, [])

  const hasWeight = values.weightKg !== undefined
  const amount = amountText(values)
  const label =
    state === 'done'
      ? `Serie ${setNumber} hecha: ${describeValues(values)}`
      : state === 'next'
        ? `Serie ${setNumber}, la que sigue: ${describeValues(values)}`
        : `Serie ${setNumber}: ${describeValues(values)}`

  const look =
    state === 'done'
      ? 'border-0 bg-donebg text-done'
      : state === 'next'
        ? 'border-2 border-accent bg-ground text-fg'
        : 'border border-dashed border-line2 bg-transparent text-muted'

  return (
    <button
      type="button"
      aria-label={label}
      onPointerDown={() => {
        fired.current = false
        cancel()
        timer.current = window.setTimeout(() => {
          timer.current = undefined
          fired.current = true
          onLongPress()
        }, LONG_PRESS_MS)
      }}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}
      onClick={() => {
        if (fired.current) { fired.current = false; return }
        onTap()
      }}
      className={`flex select-none touch-manipulation flex-col items-center justify-center gap-0.5 rounded-xl [-webkit-touch-callout:none] ${hasWeight ? 'h-[72px]' : 'h-14'} ${look}`}
    >
      {state === 'done' && check}
      {state !== 'done' && <span className={`text-xs ${state === 'next' ? 'font-semibold text-accent' : ''}`}>Serie {setNumber}</span>}
      {hasWeight ? (
        <>
          <span className={`${state === 'next' ? 'text-[17px]' : 'text-[15px]'} font-bold`}>{formatWeight(values.weightKg!)} kg</span>
          {amount && <span className="text-[13px]">× {amount}</span>}
        </>
      ) : (
        amount && <span className="text-base font-bold">{amount}</span>
      )}
    </button>
  )
}
