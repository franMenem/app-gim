import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { amountError, entryData, setAmountText, stepAmount, switchMode, unitsText, type Amount, type AmountMode, type EntryData } from '../../domain/food/amount'
import { formatAmount, formatInt } from '../../domain/food/numbers'
import type { FoodOption } from '../../domain/food/search'
import { dayTotals } from '../../domain/food/totals'
import { SaveFooter, useSaving } from './Saving'
import { Segmented } from './Segmented'
import { StepButton } from './StepButton'

type Props = {
  option: FoodOption
  initial: Amount
  submitLabel: string
  /** Both leave the screen if they succeed; if they fail, they throw. */
  onSubmit(data: EntryData): Promise<void | (() => void)>
  onRemove?(): Promise<void | (() => void)>
  removeText?: string
  confirmText?: string
  /** Below the calories; receives the amount only if the person changed it. */
  children?: ReactNode | ((typed: Amount | undefined) => ReactNode)
}

const card = 'rounded-2xl border border-line bg-surface'

/** Units or grams, − and +, what that amount adds up to and the button that saves it. */
export function AmountForm({ option, initial, submitLabel, onSubmit, onRemove, removeText, confirmText, children }: Props) {
  const [amount, setAmount] = useState(initial)
  const [typed, setTyped] = useState(false)
  const saving = useSaving()

  const { measure } = option
  const measureName = measure === 'ml' ? 'Mililitros' : 'Gramos'
  const error = amountError(amount, measure)
  const data = entryData(option, amount)
  const totals = data && dayTotals([data])
  // "unidades · 200 g": the word from `unitsText`, without the number; with no usable amount, in the plural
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
          <StepButton label="Menos" onClick={() => change(stepAmount(amount, -1))} />
          <input
            aria-label="Cantidad"
            inputMode="decimal"
            autoComplete="off"
            value={amount.text}
            onChange={(e) => change(setAmountText(amount, e.target.value))}
            // what is typed replaces the number that was there
            onFocus={(e) => e.target.select()}
            aria-invalid={error !== undefined}
            aria-describedby={error ? errorId : undefined}
            className="w-full min-w-0 flex-1 bg-transparent text-center font-display text-[60px] font-bold leading-none text-fg"
          />
          <StepButton label="Más" more onClick={() => change(stepAmount(amount, 1))} />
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

      <SaveFooter saving={saving} submitLabel={submitLabel} disabled={!data} onRemove={onRemove && (() => void saving.run(onRemove))} removeText={removeText} confirmText={confirmText} />
    </form>
  )
}
