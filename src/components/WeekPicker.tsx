const weekButton = 'flex h-[46px] w-12 items-center justify-center disabled:opacity-40'
const icon = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.5, strokeLinecap: 'round', 'aria-hidden': true } as const

/** "− N de M +", to choose the routine's week between 1 and the last one. */
export function WeekPicker({ week, of, onChange }: { week: number; of: number; onChange: (delta: -1 | 1) => void }) {
  return (
    <div role="group" aria-label="Semana" className="flex h-12 items-center rounded-xl border border-line bg-surface">
      <button type="button" aria-label="Una semana menos" disabled={week <= 1} onClick={() => onChange(-1)} className={weekButton}>
        <svg {...icon}><path d="M5 12h14" /></svg>
      </button>
      <span className="min-w-[72px] text-center text-sm text-muted tabular-nums">
        <span aria-live="polite" className="font-display text-[22px] font-bold text-fg">{week}</span>
        {` de ${of}`}
      </span>
      <button type="button" aria-label="Una semana más" disabled={week >= of} onClick={() => onChange(1)} className={weekButton}>
        <svg {...icon}><path d="M12 5v14M5 12h14" /></svg>
      </button>
    </div>
  )
}
