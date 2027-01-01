/** How much of the goal; full on reaching or passing it. */
export function WaterBar({ ml, goal, className = '' }: { ml: number; goal: number; className?: string }) {
  const part = Math.min(1, ml / goal)
  return (
    <span
      role="progressbar"
      aria-label="Parte del objetivo"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(part * 100)}
      className={`block h-2.5 overflow-hidden rounded-full bg-surface2 ${className}`}
    >
      <span className="block h-full rounded-full bg-accent" style={{ width: `${part * 100}%` }} />
    </span>
  )
}
