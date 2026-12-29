import { useLayoutEffect, useRef, useState } from 'react'
import { useDietDays } from '../data/dietHooks'
import { useCustomFoods } from '../data/foodHooks'
import { FOODS } from '../data/foods'
import { useRepos } from '../data/ReposProvider'
import { dietDayFor, hasFood, optionsOf, toNoted, type DietChoice } from '../domain/food/diet'
import { foodOptions } from '../domain/food/search'
import { MEALS, type Meal } from '../domain/food/totals'
import type { DietItem, FoodEntry, FoodMark } from '../domain/types'
import { openMeals } from './dietView'
import { SAVE_FAILED } from './useDietAction'

const CHOICE = 'dietaElegida'
/** Después de anotar desde la guía, los botones no responden este rato: un toque doble no anota otra cosa. */
const LOCK_MS = 600

/** Lo elegido a mano, por fecha. Sin almacenamiento vale mientras la pantalla está abierta. */
function storedChoices(): Record<string, DietChoice> {
  try {
    return JSON.parse(localStorage.getItem(CHOICE) ?? '{}') as Record<string, DietChoice>
  } catch {
    return {}
  }
}

/** La dieta como guía del día que se está viendo. */
export function useDietGuide(day: string, entries: FoodEntry[] | undefined, marks: FoodMark[] | undefined) {
  const { food } = useRepos()
  const days = useDietDays()
  const customs = useCustomFoods()
  const [choices, setChoices] = useState(storedChoices)
  const [, redraw] = useState(0)
  const [failed, setFailed] = useState<{ day: string; meal: Meal }>()
  // la tarjeta del día conserva el alto que tenía antes del primer toque: si se achica, los botones no suben
  const card = useRef<HTMLDivElement>(null)
  const [held, setHeld] = useState<{ day: string; height: number }>()
  const locked = useRef(0)
  const anchor = useRef<{ element: HTMLElement; top: number }>()

  useLayoutEffect(() => {
    const kept = anchor.current
    if (!kept || Date.now() > locked.current || !kept.element.isConnected) return
    const moved = kept.element.getBoundingClientRect().top - kept.top
    if (moved) window.scrollBy(0, moved)
  }, [entries, marks])

  const dietDay = days && dietDayFor(days, day, choices[day])
  // espera los alimentos propios: no muestra la copia y después el valor nuevo
  const foods = customs && foodOptions(FOODS, customs)
  const ready = dietDay && foods && entries && marks ? { dietDay, foods, entries, marks } : undefined
  const open = ready && openMeals(`${day}|${ready.dietDay.id}`, () => new Map(MEALS.map(({ id }) => [
    id,
    optionsOf(ready.dietDay, id).length === 0 || ![...ready.entries, ...ready.marks].some((n) => n.meal === id),
  ])))

  async function note(meal: Meal, items: DietItem[], from: HTMLElement) {
    if (!foods || Date.now() < locked.current) return
    locked.current = Date.now() + LOCK_MS
    anchor.current = { element: from, top: from.getBoundingClientRect().top }
    if (card.current && held?.day !== day) setHeld({ day, height: card.current.offsetHeight })
    setFailed(undefined)
    try {
      await food.addNoted(toNoted(items, day, meal, foods))
    } catch {
      locked.current = 0
      setFailed({ day, meal })
    }
  }

  return {
    days,
    dietDay,
    hasDiet: days !== undefined && hasFood(days),
    choice: choices[day],
    choose(choice: DietChoice) {
      const next = { ...storedChoices(), ...choices, [day]: choice }
      try {
        localStorage.setItem(CHOICE, JSON.stringify(next))
      } catch {
        // queda en memoria
      }
      setChoices(next)
    },
    card,
    cardHeight: held?.day === day ? held.height : undefined,
    failure: (meal: Meal) => (failed?.day === day && failed.meal === meal ? SAVE_FAILED : undefined),
    anyOpen: ready !== undefined && MEALS.some(({ id }) => open!.get(id) && optionsOf(ready.dietDay, id).length > 0),
    /** Lo que necesita el bloque de una comida; `undefined` si no tiene nada cargado. */
    meal(meal: Meal) {
      if (!ready) return undefined
      const options = optionsOf(ready.dietDay, meal)
      if (options.length === 0) return undefined
      return {
        meal,
        day,
        dietId: ready.dietDay.id,
        options,
        foods: ready.foods,
        entries: ready.entries,
        marks: ready.marks,
        open: open!.get(meal) ?? true,
        onToggle() {
          open!.set(meal, !(open!.get(meal) ?? true))
          redraw((n) => n + 1)
        },
        onNote: (items: DietItem[], from: HTMLElement) => void note(meal, items, from),
      }
    },
  }
}
