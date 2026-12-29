import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { DayCard } from '../../components/food/DayCard'
import { MealCard } from '../../components/food/MealCard'
import { FETCHING_TEXT } from '../../components/cloudTexts'
import { NotFetchedNotice } from '../../components/NotFetchedNotice'
import { useDayEntries, useGoals, useHasEntries } from '../../data/foodHooks'
import { useFirstSync } from '../../data/hooks'
import { addDays, dayTitle } from '../../domain/food/days'
import { goalFor } from '../../domain/food/goal'
import { byMeal, MEALS } from '../../domain/food/totals'
import { useShownDay } from '../foodDay'
import { CALORIES_PATH, dayPath, nextStep } from '../foodPaths'

export function Food() {
  const { day, today } = useShownDay()
  const entries = useDayEntries(day)
  const goals = useGoals()
  const hasEntries = useHasEntries()
  const firstSync = useFirstSync()
  const navigate = useNavigate()

  // con algo anotado no hace falta saber cómo va la primera sincronización
  const sync = hasEntries ? 'done' : hasEntries === false ? firstSync : undefined
  const loaded = entries && goals && sync ? { entries, goals, sync } : undefined
  // sin leer todavía, las cuatro comidas están igual: se puede anotar
  const groups = loaded ? byMeal(loaded.entries) : MEALS.map(({ id, label }) => ({ meal: id, label, entries: [] }))
  // un objetivo ya guardado acá no se tapa esperando; otro día sin traer diría "No anotaste nada"
  const card = loaded && (loaded.sync !== 'waiting' || (day === today && goalFor(loaded.goals, day) !== undefined))
  const show = (other: string) => navigate(dayPath(other, today), { replace: true })

  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-4 px-4 pb-24 pt-6">
      <header className="flex flex-wrap items-center justify-between gap-x-1 gap-y-1">
        <h1 className="m-0 font-display text-[28px] font-bold leading-[1.05]">Comida</h1>
        <div className="ml-auto flex items-center">
          <ArrowButton label="Día anterior" onClick={() => show(addDays(day, -1))}>
            <path d="M15 5l-7 7 7 7" />
          </ArrowButton>
          {/* ancho fijo: las flechas no se corren al cambiar de día */}
          <span aria-live="polite" className="min-w-[76px] whitespace-nowrap text-center text-[15px] font-semibold">{dayTitle(day, today)}</span>
          <ArrowButton label="Día siguiente" disabled={day === today} onClick={() => show(addDays(day, 1))}>
            <path d="M9 5l7 7-7 7" />
          </ArrowButton>
          <Link
            to={CALORIES_PATH}
            state={nextStep(null)}
            aria-label="Ver tus calorías por día"
            className="flex h-11 w-11 flex-none items-center justify-center rounded-xl border border-line bg-surface text-fg"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 20v-7M12 20V5M18 20v-10" />
            </svg>
          </Link>
        </div>
      </header>

      {card && <DayCard entries={loaded.entries} goals={loaded.goals} day={day} today={today} />}
      {(!loaded || loaded.sync === 'waiting') && (
        <p aria-busy="true" className="m-0 rounded-2xl border border-line bg-surface p-4 text-muted">
          {loaded ? FETCHING_TEXT : 'Cargando…'}
        </p>
      )}
      {loaded?.sync === 'failed' && <NotFetchedNotice />}

      {groups.map((group) => (
        <MealCard key={group.meal} group={group} day={day} />
      ))}

      {loaded && loaded.sync !== 'waiting' && loaded.entries.length === 0 && (
        <p className="m-0 text-sm text-muted">Tocá el + de una comida para anotar lo que comiste.</p>
      )}
    </main>
  )
}

function ArrowButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-11 w-11 flex-none items-center justify-center text-fg disabled:text-line2"
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {children}
      </svg>
    </button>
  )
}
