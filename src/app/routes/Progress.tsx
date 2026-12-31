import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { FETCHING_TEXT } from '../../components/cloudTexts'
import { useActiveTree, useAllLogs, useBody, useCurrentMaxes, useExerciseNames, useFirstSync, useRuns, useToday } from '../../data/hooks'
import { headline } from '../../domain/history'
import { progressGroups, type ProgressRow } from '../../domain/progress'
import { weekText, weekTotals } from '../../domain/run'
import { formatWeight } from '../../domain/text'
import { formatDayMonth, formatShortDate, plural } from '../../lib/format'

const sectionTitle = 'm-0 font-display text-[15px] font-semibold uppercase tracking-[0.09em] text-muted'
const listClass = 'm-0 flex list-none flex-col divide-y divide-line rounded-2xl border border-line bg-surface p-0'
const EMPTY = 'Cuando anotes pesos en tus series, acá vas a ver cómo progresa cada ejercicio.'
const HIDDEN_ID = 'no-weights'

function changeText({ diffKg, since }: NonNullable<ProgressRow['change']>): string {
  const date = formatDayMonth(since)
  if (diffKg === 0) return `Igual que el ${date}`
  return `${diffKg > 0 ? '+' : '−'}${formatWeight(Math.abs(diffKg))} kg desde el ${date}`
}

/** `unread`: without being able to read the profile, entering a 1RM is not offered. */
function Row({ row, unread }: { row: ProgressRow; unread: boolean }) {
  return (
    <li>
      <Link to={`/historial/${encodeURIComponent(row.key)}`} state={{ name: row.name }} className="flex min-h-16 items-center gap-2.5 px-3.5 py-3">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="break-words font-semibold leading-tight">{row.name}</span>
          <span className="text-sm text-muted">
            {row.last ? `${headline(row.last)} · ${formatShortDate(row.last.date)}` : 'Todavía no lo hiciste'}
          </span>
          {row.change && (
            <span className={`text-sm font-semibold ${row.change.diffKg > 0 ? 'text-done' : 'text-muted'}`}>{changeText(row.change)}</span>
          )}
        </span>
        {row.maxKg === undefined ? (
          !unread && row.offersMax && <span className="flex-none text-sm font-semibold text-accent">Cargar RM</span>
        ) : (
          <span className="flex-none whitespace-nowrap">
            <span className="text-xs font-semibold text-muted">RM</span>{' '}
            <span className="font-display text-2xl font-bold tabular-nums">{`${formatWeight(row.maxKg)} kg`}</span>
          </span>
        )}
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none text-muted"><path d="M9 6l6 6-6 6" /></svg>
      </Link>
    </li>
  )
}

/** With some run logged: the week, and the way into "Carrera". */
function RunsCard() {
  const runs = useRuns()
  const today = useToday()
  if (!runs?.length) return null
  return (
    <Link to="/correr" className="flex min-h-16 items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-3.5 py-3 font-semibold">
      <span>{`Carrera · ${weekText(weekTotals(runs, today).current)} esta semana`}</span>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none text-muted"><path d="M9 6l6 6-6 6" /></svg>
    </Link>
  )
}

function Group({ id, title, rows, unread }: { id: string; title: string; rows: ProgressRow[]; unread: boolean }) {
  if (!rows.length) return null
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className={sectionTitle}>{title}</h2>
      <ul className={listClass}>{rows.map((row) => <Row key={row.key} row={row} unread={unread} />)}</ul>
    </section>
  )
}

export function Progress() {
  const tree = useActiveTree()
  const logs = useAllLogs()
  const maxes = useCurrentMaxes()
  const names = useExerciseNames()
  const body = useBody()
  const firstSync = useFirstSync()
  const [showHidden, setShowHidden] = useState(false)
  const groups = useMemo(
    () => (tree === undefined || !logs || !maxes || !names || !body ? undefined : progressGroups(tree, logs, maxes, new Date(), names, body.of)),
    [tree, logs, maxes, names, body],
  )

  const empty = groups !== undefined && !groups.inRoutine.length && !groups.others.length
  // with the account just signed in, empty may mean that nothing has been downloaded yet
  const waiting = empty && (firstSync === undefined || firstSync === 'waiting')
  const hidden = groups?.withoutWeights ?? []
  const unread = body?.of('').body === 'unknown'
  return (
    <div className="mx-auto max-w-[480px] pb-24">
      <header className="flex flex-col gap-0.5 border-b border-line bg-bar px-4 pb-3 pt-6">
        <h1 className="m-0 font-display text-[30px] font-bold leading-[1.05]">Progreso</h1>
        <span className="text-sm text-muted">Pesos y RM de cada ejercicio</span>
      </header>

      <main className="flex flex-col gap-5 px-4 pt-4">
        <RunsCard />
        {!groups || waiting ? (
          <p aria-busy="true" className="m-0 text-muted">{groups && firstSync ? FETCHING_TEXT : 'Cargando…'}</p>
        ) : (
          <>
            {empty && <p className="m-0 rounded-2xl border border-line bg-surface p-4 text-muted">{EMPTY}</p>}
            <Group id="progress-routine" title="En tu rutina" rows={groups.inRoutine} unread={unread} />
            <Group id="progress-others" title={tree ? 'Otros que hiciste' : 'Tus ejercicios'} rows={groups.others} unread={unread} />
          </>
        )}

        {!waiting && hidden.length > 0 && (
          <section className="flex flex-col gap-2">
            <button
              type="button"
              aria-expanded={showHidden}
              aria-controls={showHidden ? HIDDEN_ID : undefined}
              onClick={() => setShowHidden((v) => !v)}
              className="flex min-h-[52px] items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-3.5 text-left font-semibold"
            >
              <span>{`Sin pesos todavía · ${plural(hidden.length, 'ejercicio', 'ejercicios')}`}</span>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`flex-none text-muted ${showHidden ? 'rotate-180' : ''}`}><path d="M6 9l6 6 6-6" /></svg>
            </button>
            {showHidden && <ul id={HIDDEN_ID} className={listClass}>{hidden.map((row) => <Row key={row.key} row={row} unread={unread} />)}</ul>}
          </section>
        )}
      </main>
    </div>
  )
}
