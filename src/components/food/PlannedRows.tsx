import { useId } from 'react'
import { Link } from 'react-router-dom'
import { linePath, nextStep, plannedAmountPath } from '../../app/foodPaths'
import { isNoted } from '../../domain/food/diet'
import type { FoodOption } from '../../domain/food/search'
import type { Meal } from '../../domain/food/totals'
import type { DietItem, DietOption, FoodEntry, FoodMark } from '../../domain/types'
import { plannedLine } from './planned'

type Props = {
  meal: Meal
  day: string
  dietId: string
  options: DietOption[]
  foods: FoodOption[]
  entries: FoodEntry[]
  marks: FoodMark[]
  open: boolean
  onToggle(): void
  /** `from` es lo que se tocó: sirve para que no se corra al dibujarse lo anotado. */
  onNote(items: DietItem[], from: HTMLElement): void
}

/** "De tu dieta": las opciones de una comida, para anotar lo que se comió. Lo planeado no suma a ningún total. */
export function PlannedRows({ meal, day, dietId, options, foods, entries, marks, open, onToggle, onNote }: Props) {
  const panel = useId()
  const several = options.length > 1
  const noted = (item: DietItem) => isNoted(item, meal, entries, marks)

  return (
    <div className="border-t border-line px-3.5 pb-1.5">
      <button type="button" aria-expanded={open} aria-controls={open ? panel : undefined} onClick={onToggle} className="flex h-11 w-full items-center justify-between text-sm font-semibold text-soft">
        De tu dieta
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={open ? 'M5 15l7-7 7 7' : 'M5 9l7 7 7-7'} />
        </svg>
      </button>
      {open && (
        <div id={panel} className="flex flex-col gap-2">
          {options.map((option, index) => {
            const pending = option.items.filter((item) => !noted(item))
            const title = several && `Opción ${index + 1}${option.name ? `: ${option.name}` : ''}`
            return (
              <div key={option.id} data-anchor className="flex flex-col">
                <div className="flex flex-wrap items-center justify-between gap-x-2">
                  {title && <h3 className="m-0 min-w-0 flex-1 break-words text-[15px] font-bold">{title}</h3>}
                  {option.items.length > 1 && (
                    <button
                      type="button"
                      disabled={pending.length === 0}
                      onClick={(e) => onNote(pending, e.currentTarget.closest('[data-anchor]') as HTMLElement)}
                      className="ml-auto min-h-11 flex-none rounded-lg px-2 text-sm font-semibold text-accent disabled:opacity-40"
                    >
                      {several ? 'Anotar opción' : 'Anotar todo'}
                    </button>
                  )}
                </div>
                <ul className="m-0 flex list-none flex-col p-0">
                  {option.items.map((item) => {
                    const { name, amount, kcal } = plannedLine(item, foods)
                    const done = noted(item)
                    const text = (
                      <>
                        <span className="min-w-0 flex-1 break-words">
                          {name}
                          {amount && <span className="text-muted">{` · ${amount}`}</span>}
                        </span>
                        {kcal !== undefined && !done && <span className="flex-none tabular-nums text-muted">{kcal}</span>}
                      </>
                    )
                    return (
                      <li key={item.id} data-anchor className="flex min-h-11 items-center gap-1 text-[15px]">
                        {done ? (
                          <>
                            <span className="flex min-w-0 flex-1 items-center gap-3">{text}</span>
                            <span className="flex-none text-sm font-semibold text-done">Anotado</span>
                          </>
                        ) : (
                          <>
                            <Link
                              to={item.foodId === undefined ? linePath(day, meal, dietId, item.id) : plannedAmountPath(day, meal, item.foodId, dietId, item.id)}
                              state={nextStep(null)}
                              className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-fg"
                            >
                              {text}
                            </Link>
                            <button
                              type="button"
                              aria-label={`Anotar ${name}`}
                              onClick={(e) => onNote([item], e.currentTarget.closest('li') as HTMLElement)}
                              className="flex h-11 w-11 flex-none items-center justify-center text-accent"
                            >
                              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                                <circle cx="12" cy="12" r="9" />
                                <path d="M12 8v8M8 12h8" />
                              </svg>
                            </button>
                          </>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
