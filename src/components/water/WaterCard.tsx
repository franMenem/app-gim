import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { nextStep } from '../../app/foodPaths'
import { WATER_PATH, WATER_SETTINGS_PATH } from '../../app/waterPaths'
import { useFirstSync, useToday } from '../../data/hooks'
import { useRepos } from '../../data/ReposProvider'
import { useWaterDay, useWaterGoals } from '../../data/waterHooks'
import { localDay } from '../../domain/food/days'
import { formatInt } from '../../domain/food/numbers'
import { lastLog, sizesOf, totalMl, waterGoalFor } from '../../domain/water'
import { DOUBLE_TAP_MS } from '../../lib/touch'
import { FETCHING_TEXT } from '../cloudTexts'
import { SAVE_FAILED, sectionTitle } from '../reminderStyles'
import { WaterBar } from './WaterBar'

/**
 * Today's water: the total, the two add buttons and undo. `more` adds the way to `/agua`; with `fetchingShown` the
 * screen already says it is fetching the data and the card does not repeat it.
 */
export function WaterCard({ more, fetchingShown }: { more?: boolean; fetchingShown?: boolean }) {
  const repo = useRepos().water
  const today = useToday()
  const logs = useWaterDay(today)
  const goals = useWaterGoals()
  const firstSync = useFirstSync()
  // per button: the second tap of a double tap does not count, but glass and bottle in a row do
  const tapped = useRef<Record<string, number>>({})
  const [failed, setFailed] = useState(false)

  // not knowing how the first sync is going, "0 ml" could be that it has not arrived yet
  if (!logs || !goals || !firstSync) return null

  const goal = waterGoalFor(goals, today)
  const total = totalMl(logs)
  const last = lastLog(logs)
  const { glassMl, bottleMl } = sizesOf(goals)
  const fetching = firstSync === 'waiting' && logs.length === 0

  async function tap(button: string, save: () => Promise<unknown>) {
    if (Date.now() - (tapped.current[button] ?? 0) < DOUBLE_TAP_MS) return
    tapped.current[button] = Date.now()
    setFailed(false)
    try {
      await save()
    } catch {
      tapped.current[button] = 0 // nothing changed: it can be retried right away
      setFailed(true)
    }
  }

  // the day is read on tapping: past midnight it is not logged to yesterday's
  const add = (button: string, ml: number) => tap(button, () => repo.add(localDay(new Date()), ml))

  return (
    <section aria-labelledby="water-title" className="flex flex-col gap-2.5 rounded-2xl border border-line bg-surface p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 id="water-title" className={sectionTitle}>Agua</h2>
        {more && (
          <Link to={WATER_PATH} state={nextStep(null)} className="-my-2.5 flex min-h-11 items-center text-sm font-semibold text-accent">
            Ver más
          </Link>
        )}
      </div>
      <div aria-live="polite">
        {fetching ? (
          !fetchingShown && <p aria-busy="true" className="m-0 text-muted">{FETCHING_TEXT}</p>
        ) : (
          <p className="m-0">
            <span className="font-display text-4xl font-bold leading-none">{formatInt(total)} ml</span>{' '}
            <span className="text-soft">{goal === undefined ? 'hoy' : `de ${formatInt(goal)}`}</span>
          </p>
        )}
      </div>
      {goal !== undefined && !fetching && <WaterBar ml={total} goal={goal} />}
      {goal === undefined && !fetching && (
        <Link to={WATER_SETTINGS_PATH} state={nextStep(null)} className="-my-1 flex min-h-11 items-center self-start text-sm font-semibold text-accent underline">
          Poner un objetivo
        </Link>
      )}
      <div className="flex gap-2">
        <AddButton name="Vaso" label="un vaso" ml={glassMl} onClick={() => void add('glass', glassMl)} />
        <AddButton name="Botella" label="una botella" ml={bottleMl} onClick={() => void add('bottle', bottleMl)} />
      </div>
      {/* the space stays even if there is nothing to undo: otherwise what is below shifts and a second tap hits
          something else */}
      <div data-undo className="-mb-2 flex min-h-11 flex-col">
        {last && (
          <button
            type="button"
            onClick={() => void tap('undo', () => repo.remove(last.id))}
            className="flex min-h-11 items-center justify-center text-sm font-semibold text-soft"
          >
            Deshacer último: {formatInt(last.ml)} ml
          </button>
        )}
      </div>
      {failed && <p role="alert" className="m-0 text-sm font-semibold text-warn">{SAVE_FAILED}</p>}
    </section>
  )
}

function AddButton({ name, label, ml, onClick }: { name: string; label: string; ml: number; onClick(): void }) {
  return (
    <button
      type="button"
      aria-label={`Sumar ${label}, ${formatInt(ml)} ml`}
      onClick={onClick}
      className="flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center rounded-xl border border-line bg-ground leading-tight"
    >
      <span className="font-bold">+ {name}</span>
      <span className="text-sm text-muted">{formatInt(ml)} ml</span>
    </button>
  )
}
