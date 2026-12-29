import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { amountError, entryData, setAmountText, stepAmount, switchMode, unitsText, type Amount, type AmountMode, type EntryData } from '../../domain/food/amount'
import { formatAmount, formatInt } from '../../domain/food/numbers'
import type { FoodOption } from '../../domain/food/search'
import { dayTotals } from '../../domain/food/totals'
import { SaveFooter, useSaving } from './Saving'
import { Segmented } from './Segmented'

type Props = {
  option: FoodOption
  initial: Amount
  submitLabel: string
  /** Los dos dejan la pantalla si salen bien; si fallan, lanzan. */
  onSubmit(data: EntryData): Promise<void>
  onRemove?(): Promise<void>
  /** Debajo de las calorías; recibe la cantidad solo si la persona la cambió. */
  children?: ReactNode | ((typed: Amount | undefined) => ReactNode)
}

const card = 'rounded-2xl border border-line bg-surface'

/** Unidades o gramos, − y +, lo que suma esa cantidad y el botón que la guarda. */
export function AmountForm({ option, initial, submitLabel, onSubmit, onRemove, children }: Props) {
  const [amount, setAmount] = useState(initial)
  const [typed, setTyped] = useState(false)
  const saving = useSaving()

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
    setTyped(true)
    saving.setConfirming(false)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (data) void saving.run(() => onSubmit(data))
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-1 flex-col gap-4">
      {amount.unitGrams !== undefined && (
        <Segmented<AmountMode>
          value={amount.mode}
          options={[['units', 'Unidades'], ['grams', measureName]]}
          onChange={(mode) => change(switchMode(amount, mode))}
        />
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

      {typeof children === 'function' ? children(typed ? amount : undefined) : children}

      <SaveFooter saving={saving} submitLabel={submitLabel} disabled={!data} onRemove={onRemove && (() => void saving.run(onRemove))} />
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
