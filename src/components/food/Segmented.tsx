type Props<T extends string> = {
  value: T
  options: Array<[T, string]>
  onChange(value: T): void
  /** Nombre del grupo, si no lo da un rótulo de alrededor. */
  label?: string
}

/** Elegir una de dos o tres formas, con la elegida marcada. */
export function Segmented<T extends string>({ value, options, onChange, label }: Props<T>) {
  return (
    <div role={label && 'group'} aria-label={label} className="flex gap-1 rounded-xl border border-line bg-surface p-1">
      {options.map(([option, text]) => (
        <button
          key={option}
          type="button"
          aria-pressed={value === option}
          onClick={() => onChange(option)}
          className={`min-h-11 flex-1 rounded-[10px] px-2 font-semibold ${value === option ? 'bg-surface2 text-fg' : 'text-muted'}`}
        >
          {text}
        </button>
      ))}
    </div>
  )
}
