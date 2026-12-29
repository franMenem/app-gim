/** Interruptor de 52 × 44: el área que se toca es más alta que el dibujo. */
export function Switch({ label, checked, disabled, onClick }: {
  label: string
  checked: boolean
  disabled?: boolean
  onClick(): void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-11 w-[52px] flex-none items-center disabled:opacity-40"
    >
      <span aria-hidden="true" className={`flex h-8 w-[52px] items-center rounded-2xl px-[3px] ${checked ? 'justify-end bg-accent' : 'justify-start bg-line2'}`}>
        <span className={`h-[26px] w-[26px] rounded-full ${checked ? 'bg-onaccent' : 'bg-soft'}`} />
      </span>
    </button>
  )
}
