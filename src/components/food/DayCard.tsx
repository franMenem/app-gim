import { Link } from 'react-router-dom'
import { GOAL_PATH, nextStep } from '../../app/foodPaths'
import { daySummary } from '../../domain/food/goal'
import { formatInt } from '../../domain/food/numbers'
import { dayTotals } from '../../domain/food/totals'
import type { CalorieGoal, FoodEntry } from '../../domain/types'

/** El resumen del día; toda la tarjeta lleva a Objetivo. */
export function DayCard({ entries, goals, day, today, marks }: { entries: FoodEntry[]; goals: CalorieGoal[]; day: string; today: string; marks: number }) {
  const { headline, bar, detail, link } = daySummary(entries, goals, day, today, marks)
  const { protein } = dayTotals(entries, marks)
  // el número de calorías va grande, con su "Al menos"; "No anotaste nada" y "2 anotados sin calorías" no
  const [, lead, number, rest] = /^(Al menos )?([\d.]+) (kcal.*|sobre tu objetivo|te faltan)$/.exec(headline) ?? []

  return (
    <Link to={GOAL_PATH} state={nextStep(null)} className="flex flex-col gap-2.5 rounded-2xl border border-line bg-surface p-4 text-fg">
      {number ? (
        <p className="m-0">
          {lead && <span className="text-soft">{lead}</span>}
          <span className="font-display text-5xl font-bold leading-none">{number}</span> <span className="text-soft">{rest}</span>
        </p>
      ) : (
        <p className="m-0 text-lg font-semibold">{headline}</p>
      )}
      {bar !== undefined && (
        <span
          role="progressbar"
          aria-label="Parte del objetivo"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(bar * 100)}
          className="block h-2.5 overflow-hidden rounded-full bg-surface2"
        >
          <span className="block h-full rounded-full bg-accent" style={{ width: `${bar * 100}%` }} />
        </span>
      )}
      {(detail || protein) && (
        <p className="m-0 flex flex-wrap justify-between gap-x-3 text-sm text-muted">
          {detail && <span>{detail}</span>}
          {/* sin `ml-auto`: si baja de renglón queda a la izquierda */}
          {protein && <span>{`Proteínas: ${protein.atLeast ? 'al menos ' : ''}${formatInt(protein.grams)} g`}</span>}
        </p>
      )}
      {link && (
        <p className="m-0 flex flex-wrap justify-between gap-x-3 text-sm">
          {link.lead && <span className="text-muted">{link.lead}</span>}
          <span className="ml-auto font-semibold text-accent">{link.label}</span>
        </p>
      )}
      {day !== today && <span className="sr-only">Ver tu objetivo</span>}
    </Link>
  )
}
