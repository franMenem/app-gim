/** Carrera: los kilómetros de la semana, el ritmo de cada tipo de salida y todas las anotadas. */
import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { AddRunLink } from '../../components/AddRunLink'
import { HistoryChart } from '../../components/HistoryChart'
import { ScreenHeader } from '../../components/ScreenHeader'
import { useExerciseNames, useRuns, useToday } from '../../data/hooks'
import { paceOf, runSummary, weekText, weekTotals } from '../../domain/run'
import { formatShortDate, parseDay } from '../../lib/format'

const sectionTitle = 'm-0 font-display text-[15px] font-semibold uppercase tracking-[0.09em] text-muted'

export function Runs() {
  const runs = useRuns()
  const names = useExerciseNames()
  const today = useToday()
  const location = useLocation()
  const [picked, setPicked] = useState<string>()
  const notice = (location.state as { notice?: string } | null)?.notice

  const header = <ScreenHeader title="Carrera" back="/progreso" backLabel="Volver" pop={location.key !== 'default'} />
  if (!runs || !names) {
    return (
      <main className="mx-auto max-w-[480px] px-4 pb-10 pt-6">
        {header}
        <p aria-busy="true" className="m-0 text-muted">Cargando…</p>
      </main>
    )
  }

  // vienen de la más reciente a la más vieja: el primero de cada nombre es el que se muestra
  const chips = new Map<string, string>()
  for (const run of runs) {
    const key = names.keyOf(run.name)
    if (!chips.has(key)) chips.set(key, names.show(run.name))
  }
  const selected = picked !== undefined && chips.has(picked) ? picked : chips.keys().next().value
  const points = runs
    .filter((r) => names.keyOf(r.name) === selected)
    .flatMap((r) => {
      const pace = paceOf(r)
      // `new Date(day)` la tomaría en UTC y mostraría el día anterior
      return pace === undefined ? [] : [{ date: parseDay(r.day).toISOString(), value: pace, unit: 'pace' as const }]
    })
    .reverse()
  const week = weekTotals(runs, today)

  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-4 px-4 pb-10 pt-6">
      {header}
      {notice && <p role="status" className="m-0 rounded-xl bg-warnbg px-3.5 py-3 text-[15px] font-semibold text-warn">{notice}</p>}
      {runs.length > 0 && <p className="m-0 font-semibold">{`Esta semana ${weekText(week.current)} · La anterior ${weekText(week.previous)}`}</p>}
      <AddRunLink />
      {runs.length === 0 ? (
        <p className="m-0 rounded-2xl border border-line bg-surface p-4 text-muted">Todavía no anotaste ninguna carrera.</p>
      ) : (
        <>
          <div role="group" aria-label="Nombres" className="flex flex-wrap gap-2">
            {[...chips].map(([key, name]) => (
              <button
                key={key}
                type="button"
                aria-pressed={key === selected}
                onClick={() => setPicked(key)}
                className={`min-h-11 rounded-full border px-3.5 text-[15px] font-semibold [overflow-wrap:anywhere] ${key === selected ? 'border-accent bg-accent text-onaccent' : 'border-line2 text-soft'}`}
              >
                {name}
              </button>
            ))}
          </div>
          {points.length > 1 && <HistoryChart points={points} title="Ritmo por salida (más abajo es más rápido)" />}
          <section className="flex flex-col gap-2">
            <h2 className={sectionTitle}>Salidas</h2>
            <ul aria-label="Salidas" className="m-0 flex list-none flex-col divide-y divide-line rounded-2xl border border-line bg-surface p-0 text-[15px]">
              {runs.map((run) => (
                <li key={run.id}>
                  <Link to={`/correr/${run.id}`} className="flex min-h-14 items-center gap-3 px-3.5 py-2.5">
                    <span className="w-[88px] flex-none text-soft">{formatShortDate(parseDay(run.day))}</span>
                    <span className="min-w-0 flex-1 font-semibold tabular-nums">{runSummary(run)}</span>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none text-muted"><path d="M9 6l6 6-6 6" /></svg>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </main>
  )
}
