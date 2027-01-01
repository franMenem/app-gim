type Props = { label: string; more?: boolean; disabled?: boolean; onClick(): void }

/** The − and + of "Comida". */
export function StepButton({ label, more, disabled, onClick }: Props) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-14 w-14 flex-none items-center justify-center rounded-xl border border-line bg-ground disabled:opacity-40"
    >
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
        <path d={more ? 'M12 5v14M5 12h14' : 'M5 12h14'} />
      </svg>
    </button>
  )
}
