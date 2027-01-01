const MAX = 10

export function painLabel(value: number): string {
  if (value === 0) return 'Nada'
  if (value <= 2) return 'Casi nada'
  if (value <= 4) return 'Molestia leve'
  if (value <= 6) return 'Molestia moderada'
  if (value <= 8) return 'Dolor fuerte'
  return 'Dolor muy fuerte'
}

const labelColor = (value: number) => (value <= 2 ? 'text-done' : value <= 6 ? 'text-power' : 'text-warn')

type Props = {
  /** The injury's name. */
  label: string
  /** `undefined` = not answered yet. */
  value: number | undefined
  onChange: (value: number) => void
}

const stepButton =
  'flex h-12 w-12 items-center justify-center rounded-xl border border-line bg-ground disabled:opacity-40'

/** Pain from 0 to 10 with − / + buttons. It starts empty: the first "+" gives 1 and the first "−" gives 0. */
export function Stepper({ label, value, onChange }: Props) {
  const lower = label.toLowerCase()
  return (
    <div role="group" aria-label={label} className="flex items-center gap-3">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="break-words text-base font-semibold">{label}</span>
        <span className={`text-sm ${value === undefined ? 'text-muted' : labelColor(value)}`}>
          {value === undefined ? 'Sin responder' : painLabel(value)}
        </span>
      </span>
      <button
        type="button"
        aria-label={`Bajar dolor de ${lower}`}
        disabled={value === 0}
        onClick={() => onChange(value === undefined ? 0 : Math.max(0, value - 1))}
        className={stepButton}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14" /></svg>
      </button>
      <span className="w-10 text-center font-display text-[34px] font-bold tabular-nums">{value === undefined ? '—' : value}</span>
      <button
        type="button"
        aria-label={`Subir dolor de ${lower}`}
        disabled={value === MAX}
        onClick={() => onChange(value === undefined ? 1 : Math.min(MAX, value + 1))}
        className={stepButton}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      </button>
    </div>
  )
}
