import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { DayCard } from '../../components/food/DayCard'
import { MealCard } from '../../components/food/MealCard'
import { PlannedRows } from '../../components/food/PlannedRows'
import { FETCHING_TEXT } from '../../components/cloudTexts'
import { NotFetchedNotice } from '../../components/NotFetchedNotice'
import { useDietNote, useDietSync } from '../../data/dietHooks'
import { useDayEntries, useDayMarks, useGoals, useHasEntries } from '../../data/foodHooks'
import { useFirstSync } from '../../data/hooks'
import { addDays, dayTitle } from '../../domain/food/days'
import { goalFor } from '../../domain/food/goal'
import { byMeal, MEALS } from '../../domain/food/totals'
import { useShownDay } from '../foodDay'
import { CALORIES_PATH, DIET_NOTES_PATH, DIET_PATH, dayPath, nextStep } from '../foodPaths'
import { useDietGuide } from '../useDietGuide'

export function Food() {
  const { day, today } = useShownDay()
  const entries = useDayEntries(day)
  const goals = useGoals()
  const marks = useDayMarks(day)
  const guide = useDietGuide(day, entries, marks)
  const note = useDietNote()
  const dietSync = useDietSync()
  const hasEntries = useHasEntries()
  const firstSync = useFirstSync()
  const navigate = useNavigate()

  // with something logged there is no need to know how the first sync is going
  const sync = hasEntries ? 'done' : hasEntries === false ? firstSync : undefined
  const loaded = entries && goals && marks && sync ? { entries, goals, marks, sync } : undefined
  // not read yet, the four meals look the same: logging is possible
  const groups = loaded ? byMeal(loaded.entries) : MEALS.map(({ id, label }) => ({ meal: id, label, entries: [] }))
  const unknown = (loaded?.marks ?? []).filter((mark) => !MEALS.some(({ id }) => id === mark.meal))
  if (unknown.length > 0 && !groups.some((group) => group.meal === 'other')) groups.push({ meal: 'other', label: 'Otras', entries: [] })
  const hasNotes = Boolean(note?.text.trim())
  // it is chosen only if there is something to choose from: two or more, or none for this date
  const chooser = guide.hasDiet && guide.days && (guide.days.length >= 2 || !guide.dietDay) ? guide.days : undefined
  // a goal already saved here is not hidden while waiting; another day not yet fetched would say "No anotaste nada"
  const card = loaded && (loaded.sync !== 'waiting' || (day === today && goalFor(loaded.goals, day) !== undefined))
  const show = (other: string) => navigate(dayPath(other, today), { replace: true })

  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-4 px-4 pb-24 pt-6" style={guide.anyOpen ? { minHeight: 'calc(100dvh + 120px)' } : undefined}>
      <header className="flex flex-wrap items-center justify-between gap-x-1 gap-y-1">
        <h1 className="m-0 font-display text-[28px] font-bold leading-[1.05]">Comida</h1>
        <div className="ml-auto flex items-center">
          <ArrowButton label="Día anterior" onClick={() => show(addDays(day, -1))}>
            <path d="M15 5l-7 7 7 7" />
          </ArrowButton>
          {/* fixed width: the arrows do not shift on changing day */}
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

      {card && (
        <div ref={guide.card} className="flex flex-col" style={{ minHeight: guide.cardHeight }}>
          <DayCard entries={loaded.entries} goals={loaded.goals} day={day} today={today} marks={loaded.marks.length} />
        </div>
      )}
      {(!loaded || loaded.sync === 'waiting') && (
        <p aria-busy="true" className="m-0 rounded-2xl border border-line bg-surface p-4 text-muted">
          {loaded ? FETCHING_TEXT : 'Cargando…'}
        </p>
      )}
      {loaded?.sync === 'failed' && <NotFetchedNotice />}

      {chooser ? (
        <div className="flex flex-wrap items-center gap-x-2 text-sm">
          <label htmlFor="your-diet" className="font-semibold text-soft">Tu dieta:</label>
          <select
            id="your-diet"
            value={guide.choice === 'none' ? 'none' : guide.dietDay?.id ?? ''}
            onChange={(e) => guide.choose(e.target.value)}
            className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-surface px-2 text-[17px] text-fg"
          >
            <option value="" disabled>elegir</option>
            {chooser.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            <option value="none">{day === today ? 'Ninguno hoy' : 'Ninguno este día'}</option>
          </select>
          {hasNotes && <Link to={DIET_NOTES_PATH} state={nextStep(null)} className="flex min-h-11 items-center font-semibold text-accent">Pautas</Link>}
        </div>
      ) : hasNotes && (
        <Link to={DIET_NOTES_PATH} state={nextStep(null)} className="flex min-h-11 items-center gap-1 text-sm font-semibold text-accent">
          Pautas de tu dieta<span aria-hidden="true">›</span>
        </Link>
      )}

      {groups.map((group) => {
        const planned = group.meal === 'other' ? undefined : guide.meal(group.meal)
        const own = (loaded?.marks ?? []).filter((mark) => (group.meal === 'other' ? unknown.includes(mark) : mark.meal === group.meal))
        const failure = group.meal === 'other' ? undefined : guide.failure(group.meal)
        return (
          <MealCard key={group.meal} group={group} day={day} marks={own}>
            {planned && <PlannedRows {...planned} />}
            {failure && <p role="alert" className="m-0 px-3.5 pb-2 text-sm font-semibold text-warn">{failure}</p>}
          </MealCard>
        )
      })}

      {loaded && loaded.sync !== 'waiting' && loaded.entries.length === 0 && loaded.marks.length === 0 && (
        <p className="m-0 text-sm text-muted">Tocá el + de una comida para anotar lo que comiste.</p>
      )}

      {guide.days && (guide.hasDiet || (dietSync && dietSync !== 'waiting')) && (
        <Link to={DIET_PATH} state={nextStep(null)} className="flex min-h-11 items-center justify-center font-semibold text-accent">
          {guide.hasDiet ? 'Editar tu dieta' : 'Cargar tu dieta'}
        </Link>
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
