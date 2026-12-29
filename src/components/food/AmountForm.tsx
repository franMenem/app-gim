import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { amountError, entryData, setAmountText, stepAmount, switchMode, unitsText, type Amount, type AmountMode, type EntryData } from '../../domain/food/amount'
import { formatAmount, formatInt } from '../../domain/food/numbers'
import type { FoodOption } from '../../domain/food/search'
import { dayTotals } from '../../domain/food/totals'
import { primaryButton } from '../Sheet'

type Props = {
  option: FoodOption
  initial: Amount
  submitLabel: string
  /** Los dos dejan la pantalla si salen bien; si fallan, lanzan. */
  onSubmit(data: EntryData): Promise<void>
  onRemove?(): Promise<void>
  /** Debajo de las calorías. */
  children?: ReactNode
}

const card = 'rounded-2xl border border-line bg-surface'

/** Unidades o gramos, − y +, lo que suma esa cantidad y el botón que la guarda. */
export function AmountForm({ option, initial, submitLabel, onSubmit, onRemove, children }: Props) {
  const [amount, setAmount] = useState(initial)
  const [failed, setFailed] = useState(false)
  const [confirming, setConfirming] = useState(false)
  // sigue puesto después de guardar: un segundo toque no anota dos veces mientras se sale
  const busy = useRef(false)

  const { measure } = option
  const measureName = measure === 'ml' ? 'Mililitros' : 'Gramos'
  const error = amountError(amount, measure)
  const data = entryData(option, amount)
  const totals = data && dayTotals([data])
  // "unidades · 200 g": la palabra de `unitsText`, sin el número; sin cantidad que sirva, en plural
  const unitWord = unitsText(data?.units ?? 2, option.unitName ?? '/').replace(/^\S+ /, '')
  const errorId = useId()

  const change = (next: Amount) => {
    setAmount(next)
    setConfirming(false)
  }

  async function run(action: () => Promise<void>) {
    if (busy.current) return
    busy.current = true
    setFailed(false)
    try {
      await action()
    } catch {
      busy.current = false
      setFailed(true)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (data) void run(() => onSubmit(data))
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-1 flex-col gap-4">
      {amount.unitGrams !== undefined && (
        <div className="flex gap-1 rounded-xl border border-line bg-surface p-1">
          {([['units', 'Unidades'], ['grams', measureName]] as Array<[AmountMode, string]>).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              aria-pressed={amount.mode === mode}
              onClick={() => change(switchMode(amount, mode))}
              className={`h-11 flex-1 rounded-[10px] font-semibold ${amount.mode === mode ? 'bg-surface2 text-fg' : 'text-muted'}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      <div className={`${card} flex flex-col gap-1 px-4 py-5`}>
        <div className="flex items-center gap-2">
          <StepButton label="Menos" onClick={() => change(stepAmount(amount, -1))}>
            <path d="M5 12h14" />
          </StepButton>
          <input
            aria-label="Cantidad"
            inputMode="decimal"
            autoComplete="off"
            value={amount.text}
            onChange={(e) => change(setAmountText(amount, e.target.value))}
            // lo escrito reemplaza al número que había
            onFocus={(e) => e.target.select()}
            aria-invalid={error !== undefined}
            aria-describedby={error ? errorId : undefined}
            className="w-full min-w-0 flex-1 bg-transparent text-center font-display text-[60px] font-bold leading-none text-fg"
          />
          <StepButton label="Más" onClick={() => change(stepAmount(amount, 1))}>
            <path d="M12 5v14M5 12h14" />
          </StepButton>
        </div>
        <p className="m-0 text-center text-muted">
          {amount.mode === 'units'
            ? `${unitWord}${data ? ` · ${formatAmount(data.grams)} ${measure}` : ''}`
            : measureName.toLowerCase()}
        </p>
        {error && <p id={errorId} role="alert" className="m-0 text-center text-sm text-warn">{error}</p>}
      </div>

      <div role="group" aria-label="Calorías y proteínas" className="flex gap-3">
        <div className={`${card} min-w-0 flex-1 p-3.5`}>
          <strong className="block font-display text-[34px] leading-[1.05]">{totals ? formatInt(totals.kcal) : '—'}</strong>
          <span className="text-muted">kcal</span>
        </div>
        {option.protein !== undefined && (
          <div className={`${card} min-w-0 flex-1 p-3.5`}>
            <strong className="block font-display text-[34px] leading-[1.05]">{totals?.protein ? `${formatInt(totals.protein.grams)} g` : '—'}</strong>
            <span className="text-muted">proteínas</span>
          </div>
        )}
      </div>

      {children}

      <div className="mt-auto flex flex-col gap-2">
        {failed && <p role="alert" className="m-0 text-sm font-semibold text-warn">No se pudo guardar. Probá de nuevo.</p>}
        <button type="submit" disabled={!data} className={primaryButton}>{submitLabel}</button>
        {onRemove && (
          <button
            type="button"
            onClick={() => (confirming ? void run(onRemove) : setConfirming(true))}
            className="flex h-12 items-center justify-center font-semibold text-warn"
          >
            {confirming ? 'Tocá otra vez para borrar' : 'Borrar'}
          </button>
        )}
      </div>
    </form>
  )
}

function StepButton({ label, onClick, children }: { label: string; onClick(): void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex h-14 w-14 flex-none items-center justify-center rounded-xl border border-line bg-ground"
    >
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
        {children}
      </svg>
    </button>
  )
}
