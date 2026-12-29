import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { HistoryChart } from '../../components/HistoryChart'
import { MaxSheet, ROUGH_ESTIMATE } from '../../components/MaxSheet'
import { MaxList } from '../../components/MaxList'
import { useActiveTree, useDoneInstead, useExerciseLogs, useExerciseMaxes } from '../../data/hooks'
import { summarizeHistory, type SessionSummary } from '../../domain/history'
import { estimatePoints, proposalFor, type Estimate } from '../../domain/rm'
import { planWeek } from '../../domain/schedule'
import { exerciseKey, formatWeight } from '../../domain/text'
import type { ExerciseMax, SetLog } from '../../domain/types'
import { formatDayMonth, formatShortDate } from '../../lib/format'

const sectionTitle = 'm-0 font-display text-[15px] font-semibold uppercase tracking-[0.09em] text-muted'

const amountOf = (l: SetLog): string | undefined =>
  l.durationSeconds !== undefined ? `${l.durationSeconds} s` : l.reps !== undefined ? String(l.reps) : undefined

/** "72,5 kg × 5" con el peso más alto de la sesión y las repeticiones más altas hechas con ese peso. */
function headline(session: SessionSummary): string {
  const top = session.topWeightKg
  const pool = top === undefined ? session.sets : session.sets.filter((s) => s.weightKg === top)
  const best = (pick: (l: SetLog) => number | undefined) => {
    const values = pool.flatMap((l) => (pick(l) === undefined ? [] : [pick(l)!]))
    return values.length ? Math.max(...values) : undefined
  }
  const reps = best((l) => l.reps)
  const seconds = best((l) => l.durationSeconds)
  const amount = reps !== undefined ? `${reps}` : seconds !== undefined ? `${seconds} s` : undefined
  if (top === undefined) return amount === undefined ? '–' : reps !== undefined ? `${amount} reps` : amount
  return amount === undefined ? `${formatWeight(top)} kg` : `${formatWeight(top)} kg × ${amount}`
}

/** "75 kg · 5 5 5 5"; si cambió el peso entre series: "72,5 kg · 5 5; 70 kg · 6". */
function describeSets(sets: SetLog[]): string {
  const segments: Array<{ weight?: number; amounts: string[] }> = []
  for (const set of sets) {
    const last = segments[segments.length - 1]
    const amount = amountOf(set) ?? '–'
    if (last && last.weight === set.weightKg) last.amounts.push(amount)
    else segments.push({ weight: set.weightKg, amounts: [amount] })
  }
  return segments
    .map((s) => `${s.weight !== undefined ? `${formatWeight(s.weight)} kg · ` : ''}${s.amounts.join(s.amounts.some((a) => a.endsWith(' s')) ? ' · ' : ' ')}`)
    .join('; ')
}

/** El vigente, de dónde salió y, si las series dan para más, la propuesta. */
function MaxCard({ current, proposal, onOpen }: { current?: ExerciseMax; proposal?: Estimate; onOpen: (estimate?: Estimate) => void }) {
  const outline = 'flex h-11 flex-none items-center rounded-xl border border-line2 px-4 text-sm font-semibold'
  return (
    <section aria-label="Tu RM" className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-3.5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <span className="text-[13px] text-muted">Tu RM</span>
          {current ? (
            <>
              <span className="font-display text-[40px] font-bold leading-[1.1] tabular-nums">{`${formatWeight(current.weightKg)} kg`}</span>
              <span className="text-sm text-muted">{`Desde el ${formatDayMonth(current.setAt)} · ${current.source === 'estimated' ? 'estimado' : 'a mano'}`}</span>
            </>
          ) : (
            <span className="text-[15px]">Todavía no cargaste tu RM</span>
          )}
        </div>
        {/* sin RM, "Cargar RM" trae el estimado; "Cambiar" trae el vigente */}
        <button type="button" onClick={() => onOpen(current ? undefined : proposal)} className={outline}>
          {current ? 'Cambiar' : 'Cargar RM'}
        </button>
      </div>
      {proposal && (
        <div className="flex flex-col gap-2 border-t border-line pt-3">
          <p className="m-0 text-[15px] text-soft">
            {`Con tu serie de ${formatWeight(proposal.weightKg)} kg × ${proposal.reps} del ${formatShortDate(proposal.doneAt)}, tu RM sería de ${formatWeight(proposal.kg)} kg.`}
          </p>
          {proposal.rough && <p className="m-0 text-sm text-warn">{ROUGH_ESTIMATE}</p>}
          <button type="button" onClick={() => onOpen(proposal)} className="h-12 rounded-xl bg-accent text-base font-bold text-onaccent">
            {`Usar ${formatWeight(proposal.kg)} kg`}
          </button>
        </div>
      )}
    </section>
  )
}

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

export function History() {
  const { exerciseKey: key = '' } = useParams() // el router ya decodifica el segmento de la ruta
  // con `key` cada ejercicio arranca de cero: no se ven los datos del anterior mientras carga el nuevo
  return <HistoryOf key={key} exerciseKey={key} />
}

function HistoryOf({ exerciseKey: key }: { exerciseKey: string }) {
  const location = useLocation()
  const navigate = useNavigate()
  const logs = useExerciseLogs(key)

  const maxes = useExerciseMaxes(key)
  const tree = useActiveTree()
  const [chart, setChart] = useState<'weight' | 'max'>('weight')
  const [sheet, setSheet] = useState<{ estimate?: Estimate }>()

  const latest = logs?.reduce<SetLog | undefined>((a, l) => (!a || l.doneAt >= a.doneAt ? l : a), undefined)
  const fromState = (location.state as { name?: unknown } | null)?.name
  const name = latest?.exerciseName ?? maxes?.[0]?.exerciseName ?? (typeof fromState === 'string' && fromState !== '' ? fromState : capitalized(key))
  const instead = useDoneInstead(logs === undefined || maxes === undefined ? undefined : name)

  if (logs === undefined || maxes === undefined) {
    return (
      <main className="mx-auto max-w-[480px] px-4 pb-24 pt-6">
        <p aria-busy="true" className="m-0 text-muted">Cargando…</p>
      </main>
    )
  }

  const summary = summarizeHistory(logs, new Date())
  const count = summary.sessions.length
  const monthAgo = summary.monthAgo && summary.monthAgo.sessionId !== summary.last?.sessionId ? summary.monthAgo : undefined
  const current = maxes[0]
  const proposal = proposalFor(logs, current, new Date())
  const estimates = estimatePoints(logs)
  const showEstimates = chart === 'max' && estimates.length > 0
  const targetLoads = (tree?.days ?? []).flatMap((d) => d.items).filter((i) => exerciseKey(i.name) === key).map((i) => i.targetLoad)
  const week = tree ? planWeek(tree.routine, new Date())?.week : undefined
  const tab = (value: 'weight' | 'max', text: string) => {
    const active = (value === 'max') === showEstimates
    return (
      <button
        type="button"
        aria-pressed={active}
        onClick={() => setChart(value)}
        className={`h-11 rounded-xl border text-sm font-bold ${active ? 'border-accent bg-accent text-onaccent' : 'border-line text-soft'}`}
      >
        {text}
      </button>
    )
  }
  const back = () => (location.key !== 'default' ? navigate(-1) : navigate('/'))

  return (
    <div className="mx-auto flex min-h-dvh max-w-[480px] flex-col">
      <header className="flex items-center gap-2.5 border-b border-line bg-bar px-4 py-4">
        <button type="button" aria-label="Volver" onClick={back} className="flex h-11 w-11 flex-none items-center justify-center rounded-xl text-fg">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <div className="flex min-w-0 flex-1 flex-col">
          <h1 className="m-0 line-clamp-2 font-display text-[26px] font-bold leading-[1.1]">{name}</h1>
          <span className="text-sm text-muted">Historial · {count} {count === 1 ? 'sesión' : 'sesiones'}</span>
        </div>
      </header>

      <main className="flex flex-1 flex-col gap-3.5 px-4 py-4">
        <MaxCard current={current} proposal={proposal} onOpen={(estimate) => setSheet({ estimate })} />

        {count === 0 ? (
          <p className="m-0 rounded-2xl border border-line bg-surface p-4 text-muted">Todavía no registraste este ejercicio.</p>
        ) : (
          <>
            <div className={`grid gap-2 ${monthAgo ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {summary.last && (
                <div className="flex flex-col gap-0.5 rounded-[14px] border border-line bg-surface p-3">
                  <span className="text-[13px] text-muted">Última vez · {formatShortDate(summary.last.date)}</span>
                  <span className="font-display text-[26px] font-bold tabular-nums">{headline(summary.last)}</span>
                </div>
              )}
              {monthAgo && (
                <div className="flex flex-col gap-0.5 rounded-[14px] border border-line bg-surface p-3">
                  <span className="text-[13px] text-muted">Hace un mes · {formatShortDate(monthAgo.date)}</span>
                  <span className="font-display text-[26px] font-bold tabular-nums">{headline(monthAgo)}</span>
                </div>
              )}
            </div>

            {summary.points.length > 0 && (
              <HistoryChart
                points={showEstimates ? estimates : summary.points}
                title={showEstimates ? 'RM estimado por sesión' : undefined}
                reference={showEstimates && current ? { value: current.weightKg, label: `Tu RM ${formatWeight(current.weightKg)}` } : undefined}
                header={estimates.length > 0 ? <div className="grid grid-cols-2 gap-2">{tab('weight', 'Peso')}{tab('max', 'RM estimado')}</div> : undefined}
              >
                {showEstimates && (
                  <div className="flex flex-col gap-1 text-sm text-muted">
                    <p className="m-0">Si en la serie te sobraban repeticiones, tu RM real es más alto.</p>
                    {estimates.some((p) => p.rough) && <p className="m-0">{ROUGH_ESTIMATE}</p>}
                  </div>
                )}
              </HistoryChart>
            )}

            <section className="flex flex-col gap-2">
              <h2 className={sectionTitle}>Sesiones</h2>
              <ul aria-label="Sesiones" className="m-0 flex list-none flex-col rounded-[14px] border border-line bg-surface p-0 text-[15px]">
                {summary.sessions.map((session, i) => (
                  <li key={session.sessionId} className={`flex justify-between gap-3 px-3.5 py-[11px] ${i > 0 ? 'border-t border-line' : ''}`}>
                    <span className="shrink-0 text-soft">{formatShortDate(session.date)}</span>
                    <span className="text-right font-semibold tabular-nums">{describeSets(session.sets)}</span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}

        {maxes.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className={sectionTitle}>Tus RM</h2>
            <MaxList maxes={maxes} />
          </section>
        )}

        {(instead ?? []).map((alt) => (
          <button
            key={alt.name}
            type="button"
            onClick={() => navigate(`/historial/${encodeURIComponent(exerciseKey(alt.name))}`, { state: { name: alt.name } })}
            className="flex min-h-12 items-center gap-2.5 rounded-xl border border-line px-3.5 text-left"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 7h11l-3-3M17 17H6l3 3" /></svg>
            <span className="flex-1 text-sm font-semibold">En su lugar hiciste {alt.name} {alt.count} {alt.count === 1 ? 'vez' : 'veces'}</span>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#9AA8B6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
          </button>
        ))}
      </main>

      {sheet && (
        <MaxSheet
          exerciseName={name}
          currentKg={current?.weightKg}
          estimate={sheet.estimate}
          targetLoads={targetLoads}
          week={week}
          onClose={() => setSheet(undefined)}
        />
      )}
    </div>
  )
}
