import { useId } from 'react'
import { Link } from 'react-router-dom'
import { addPath, entryPath, nextStep } from '../../app/foodPaths'
import { unitsText } from '../../domain/food/amount'
import { formatAmount, formatInt } from '../../domain/food/numbers'
import { dayTotals, entryKcal, type MealGroup } from '../../domain/food/totals'
import type { FoodEntry } from '../../domain/types'

const amountText = ({ units, unitName, grams, measure }: FoodEntry): string =>
  units !== undefined && unitName ? unitsText(units, unitName) : `${formatAmount(grams)} ${measure}`

/** Una comida del día: su total, lo anotado y "+". En "Otras" no se agrega. */
export function MealCard({ group: { meal, label, entries }, day }: { group: MealGroup; day: string }) {
  const titleId = useId()

  return (
    <section aria-labelledby={titleId} className="rounded-2xl border border-line bg-surface">
      <div className="flex min-h-14 items-center gap-2 pl-3.5 pr-1.5">
        <h2 id={titleId} className="m-0 min-w-0 flex-1 font-display text-xl font-bold">{label}</h2>
        {entries.length > 0 && <span className="text-[15px] font-semibold">{formatInt(dayTotals(entries).kcal)} kcal</span>}
        {meal !== 'other' ? (
          <Link to={addPath(day, meal)} state={nextStep(null)} aria-label={`Agregar a ${label.toLowerCase()}`} className="flex h-11 w-11 flex-none items-center justify-center text-accent">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </Link>
        ) : (
          <span className="w-2" />
        )}
      </div>
      {entries.length > 0 && (
        <ul className="m-0 flex list-none flex-col p-0 pb-2">
          {entries.map((entry) => (
            <li key={entry.id}>
              <Link to={entryPath(entry.id)} state={nextStep(null)} className="flex min-h-11 items-center gap-3 px-3.5 py-1.5 text-[15px] text-fg">
                <span className="min-w-0 flex-1 break-words">
                  {entry.name}
                  <span className="text-muted">
                    {' · '}
                    <span className="whitespace-nowrap">{amountText(entry)}</span>
                  </span>
                </span>
                <span className="flex-none">{formatInt(entryKcal(entry))}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
