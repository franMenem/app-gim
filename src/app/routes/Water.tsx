import { useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { FoodPage } from '../../components/food/FoodPage'
import { SAVE_FAILED, sectionTitle } from '../../components/reminderStyles'
import { ScreenHeader } from '../../components/ScreenHeader'
import { WaterBar } from '../../components/water/WaterBar'
import { WaterCard } from '../../components/water/WaterCard'
import { useToday } from '../../data/hooks'
import { useRepos } from '../../data/ReposProvider'
import { useWaterBetween, useWaterGoals } from '../../data/waterHooks'
import { addDays, dayTitle } from '../../domain/food/days'
import { formatInt } from '../../domain/food/numbers'
import type { WaterLog } from '../../domain/types'
import { byTime, HISTORY_DAYS, waterHistory } from '../../domain/water'
import { formatTime } from '../../lib/format'
import { DOUBLE_TAP_MS } from '../../lib/touch'
import { nextStep, stepsBack } from '../foodPaths'
import { WATER_SETTINGS_PATH } from '../waterPaths'

export function Water() {
  const today = useToday()
  const { state } = useLocation()
  const logs = useWaterBetween(addDays(today, -HISTORY_DAYS), today)
  const goals = useWaterGoals()

  return (
    <FoodPage>
      <div className="flex items-center justify-between gap-2">
        <ScreenHeader title="Agua" back="/" backLabel="Volver a Hoy" pop={stepsBack(state) > 0} />
        <Link
          to={WATER_SETTINGS_PATH}
          state={nextStep(state)}
          aria-label="Ajustes de agua"
          className="flex h-11 w-11 flex-none items-center justify-center rounded-xl border border-line bg-surface text-fg"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M4 8h9M19 8h1M4 16h1M11 16h9M16 5v6M8 13v6" />
          </svg>
        </Link>
      </div>
      <WaterCard />
      {logs && goals ? <History logs={logs} goals={goals} today={today} /> : <p aria-busy="true" className="m-0 text-muted">Cargando…</p>}
    </FoodPage>
  )
}

function History({ logs, goals, today }: { logs: WaterLog[]; goals: Parameters<typeof waterHistory>[1]; today: string }) {
  const todays = logs.filter((l) => l.day === today).sort(byTime)
  const { days, average } = waterHistory(logs, goals, today)
  const past = days.some((d) => d.ml !== undefined)

  return (
    <>
      {todays.length > 0 && <Today logs={todays} />}
      {!past && (
        <p className="m-0 text-sm text-muted">
          {todays.length > 0 ? 'Todavía no hay días anteriores.' : 'Cuando anotes agua, acá vas a ver cómo viene.'}
        </p>
      )}
      {past && (
        <section aria-label="Últimos 14 días" className="flex flex-col gap-2">
          <h2 className={sectionTitle}>Últimos 14 días</h2>
          <ul className="m-0 flex list-none flex-col rounded-2xl border border-line bg-surface p-0">
            {days.map(({ day, ml, goal }, i) => (
              <li key={day} className={`flex min-h-11 items-center gap-3 px-3.5 py-2 ${i > 0 ? 'border-t border-line' : ''}`}>
                <span className="w-24 flex-none text-sm">{dayTitle(day, today)}</span>
                {ml === undefined ? (
                  <span className="text-sm text-muted">Sin anotar</span>
                ) : (
                  <span className="w-20 flex-none font-semibold">{formatInt(ml)} ml</span>
                )}
                {ml !== undefined && goal !== undefined && <WaterBar ml={ml} goal={goal} className="min-w-0 flex-1" />}
              </li>
            ))}
          </ul>
          <p className="m-0 text-sm text-muted">
            {average
              ? `Promedio de los 7 días anteriores: ${formatInt(average.ml)} ml · ${average.logged} de 7 días anotados`
              : 'Todavía no hay días para promediar.'}
          </p>
        </section>
      )}
    </>
  )
}

/** Today's entries, from first to last. Deleting asks for a second tap, and that of a double tap does not count. */
function Today({ logs }: { logs: WaterLog[] }) {
  const repo = useRepos().water
  const [confirming, setConfirming] = useState<string>()
  const askedAt = useRef(0)
  const [failed, setFailed] = useState(false)

  function remove(id: string) {
    if (confirming !== id) {
      askedAt.current = Date.now()
      return setConfirming(id)
    }
    if (Date.now() - askedAt.current < DOUBLE_TAP_MS) return
    setConfirming(undefined)
    setFailed(false)
    repo.remove(id).catch(() => setFailed(true))
  }

  return (
    <section aria-label="Hoy" className="flex flex-col gap-2">
      <h2 className={sectionTitle}>Hoy</h2>
      <ul className="m-0 flex list-none flex-col rounded-2xl border border-line bg-surface p-0">
        {logs.map((log, i) => (
          <li key={log.id} className={`flex min-h-12 items-center gap-3 pl-3.5 ${i > 0 ? 'border-t border-line' : ''}`}>
            <span className="w-12 flex-none text-sm text-muted">{formatTime(log.createdAt)}</span>
            <span className="flex-1 font-semibold">{formatInt(log.ml)} ml</span>
            <button type="button" onClick={() => remove(log.id)} className="flex min-h-11 items-center px-3.5 text-right text-sm font-semibold text-warn">
              {confirming === log.id ? 'Tocá otra vez para borrar' : 'Borrar'}
              <span className="sr-only"> {formatInt(log.ml)} ml de las {formatTime(log.createdAt)}</span>
            </button>
          </li>
        ))}
      </ul>
      {failed && <p role="alert" className="m-0 text-sm font-semibold text-warn">{SAVE_FAILED}</p>}
    </section>
  )
}
