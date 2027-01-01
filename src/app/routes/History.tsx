import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { FormerNames } from '../../components/FormerNames'
import { HistoryChart } from '../../components/HistoryChart'
import { MaxSheet, ROUGH_ESTIMATE } from '../../components/MaxSheet'
import { MaxList } from '../../components/MaxList'
import { Switch } from '../../components/Switch'
import { useRepos } from '../../data/ReposProvider'
import { useActiveTree, useBody, useDoneInstead, useExerciseLogs, useExerciseMaxes, useExerciseNames, useRoutineWeek } from '../../data/hooks'
import { rmLine, rmOf, type BodyInfo, type Rm } from '../../domain/bodyweight'
import { DONE_WITHOUT_VALUES, haveNoValues, headline, summarizeHistory } from '../../domain/history'
import { offersMax } from '../../domain/progress'
import { estimatePoints, proposalFor, type Estimate } from '../../domain/rm'
import { exerciseKey, formatWeight } from '../../domain/text'
import type { SetLog } from '../../domain/types'
import { formatDayMonth, formatShortDate } from '../../lib/format'

const sectionTitle = 'm-0 font-display text-[15px] font-semibold uppercase tracking-[0.09em] text-muted'

const amountOf = (l: SetLog): string | undefined =>
  l.durationSeconds !== undefined ? `${l.durationSeconds} s` : l.reps !== undefined ? String(l.reps) : undefined

/** "75 kg · 5 5 5 5"; if the weight changed between sets: "72,5 kg · 5 5; 70 kg · 6". */
function describeSets(sets: SetLog[]): string {
  if (haveNoValues(sets)) return DONE_WITHOUT_VALUES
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

/** The current one, where it came from and, if the sets support a higher one, the proposal. */
function MaxCard({ rm, info, needsWeight, proposal, onOpen }: {
  rm: Rm; info: BodyInfo; needsWeight: boolean; proposal?: Estimate; onOpen: (estimate?: Estimate, review?: boolean) => void
}) {
  const current = rm.max
  const line = rmLine(rm)
  const outline = 'flex h-11 flex-none items-center rounded-xl border border-line2 px-4 text-sm font-semibold'
  if (rm.unknown) {
    return (
      <section aria-label="Tu RM" className="flex flex-col rounded-2xl border border-line bg-surface p-3.5">
        <span className="text-[13px] text-muted">Tu RM</span>
        <span className="text-[15px] font-semibold text-warn">No se pudo leer tu perfil: no puedo calcular tu RM.</span>
      </section>
    )
  }
  if (info.body === 'unknown' && !current) {
    return (
      <section aria-label="Tu RM" className="flex flex-col rounded-2xl border border-line bg-surface p-3.5">
        <span className="text-[13px] text-muted">Tu RM</span>
        <span className="text-[15px] font-semibold text-warn">No se pudo leer tu perfil: por ahora no se puede cargar tu RM.</span>
      </section>
    )
  }
  return (
    <section aria-label="Tu RM" className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-3.5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <span className="text-[13px] text-muted">Tu RM</span>
          {current ? (
            <>
              <span className="font-display text-[40px] font-bold leading-[1.1] tabular-nums">
                {`${formatWeight(rm.addedKg!)} kg${info.marked ? ' de lastre' : ''}`}
              </span>
              {line && <span className="text-sm text-soft">{line}</span>}
              {rm.missingKg !== undefined && <span className="text-sm font-semibold text-warn">{`Te faltarían ${formatWeight(rm.missingKg)} kg de ayuda.`}</span>}
              {rm.old && <span className="text-sm text-soft">Este RM es solo del lastre: no cuenta tu peso.</span>}
              <span className="text-sm text-muted">{`Desde el ${formatDayMonth(current.setAt)} · ${current.source === 'estimated' ? 'estimado' : 'a mano'}`}</span>
            </>
          ) : (
            <span className="text-[15px]">Todavía no cargaste tu RM</span>
          )}
          {needsWeight && <span className="text-sm text-soft">Cargá tu peso para contar tu cuerpo.</span>}
        </div>
        {/* without a 1RM, "Cargar RM" brings the estimate; "Cambiar" brings the current one and "Revisar", the one
            that counted added weight only */}
        <button type="button" onClick={() => onOpen(current ? undefined : proposal, rm.old)} className={outline}>
          {!current ? 'Cargar RM' : rm.old ? 'Revisar' : 'Cambiar'}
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

/** Mark the exercise as a bodyweight one. */
function BodyweightSwitch({ name, marked }: { name: string; marked: boolean }) {
  const { profile } = useRepos()
  const [failed, setFailed] = useState(false)
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-3">
        <span className="font-semibold">Con peso corporal</span>
        <Switch
          label="Con peso corporal"
          checked={marked}
          onClick={() => {
            setFailed(false)
            profile.setMarked(name, !marked).catch(() => setFailed(true))
          }}
        />
      </div>
      <p className="m-0 text-sm text-muted">
        Para dominadas y fondos: anotás solo el lastre y la app suma tu peso. No sirve para los que mueven solo parte del cuerpo, como flexiones o remo invertido.
      </p>
      {failed && <p role="alert" className="m-0 text-sm font-semibold text-warn">No se pudo guardar el cambio. Probá de nuevo.</p>}
    </div>
  )
}

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

export function History() {
  const { exerciseKey: key = '' } = useParams() // the router already decodes the route segment
  // with `key` each exercise starts from scratch: the previous one's data is not seen while the new one loads
  return <HistoryOf key={key} exerciseKey={key} />
}

function HistoryOf({ exerciseKey: key }: { exerciseKey: string }) {
  const location = useLocation()
  const navigate = useNavigate()
  const logs = useExerciseLogs(key)
  const names = useExerciseNames()
  const bodyData = useBody()

  const maxes = useExerciseMaxes(key)
  const tree = useActiveTree()
  const week = useRoutineWeek(tree)?.week
  const [chart, setChart] = useState<'weight' | 'max'>('weight')
  const [sheet, setSheet] = useState<{ estimate?: Estimate; review?: boolean }>()

  const latest = logs?.reduce<SetLog | undefined>((a, l) => (!a || l.doneAt >= a.doneAt ? l : a), undefined)
  const fromState = (location.state as { name?: unknown } | null)?.name
  const recorded = latest?.exerciseName ?? maxes?.[0]?.exerciseName ?? (typeof fromState === 'string' && fromState !== '' ? fromState : capitalized(key))
  const name = names?.displayName(key) ?? recorded
  const instead = useDoneInstead(logs === undefined || maxes === undefined || !names ? undefined : name)

  // with the routine not read it is unknown whether the exercise has a 1RM
  if (logs === undefined || maxes === undefined || names === undefined || bodyData === undefined || tree === undefined) {
    return (
      <main className="mx-auto max-w-[480px] px-4 pb-24 pt-6">
        <p aria-busy="true" className="m-0 text-muted">Cargando…</p>
      </main>
    )
  }

  const summary = summarizeHistory(logs, new Date())
  const count = summary.sessions.length
  const monthAgo = summary.monthAgo && summary.monthAgo.sessionId !== summary.last?.sessionId ? summary.monthAgo : undefined
  const current = maxes?.[0]
  const info = bodyData.of(name)
  const rm = rmOf(current, info.body)
  const former = names.formerNames(key)
  const proposal = proposalFor(logs, current, new Date(), info.body)
  const estimates = estimatePoints(logs, info.body)
  const showEstimates = chart === 'max' && estimates.length > 0
  const targetLoads = (tree?.days ?? []).flatMap((d) => d.items).filter((i) => names.keyOf(i.name) === names.keyOf(key)).map((i) => i.targetLoad)
  // what could not be read is still reported on the card
  const showMax = info.body === 'unknown' || offersMax({ hasMax: current !== undefined, marked: info.marked, targetLoads, logs })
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
        {/* without being able to read the 1RMs it is unknown whether there is one: nothing is said or offered */}
        {info.body !== 'unknown' && <BodyweightSwitch name={name} marked={info.marked} />}
        {maxes && showMax && (
          <MaxCard
            rm={rm}
            info={info}
            needsWeight={info.marked && bodyData.weights.length === 0}
            proposal={proposal}
            onOpen={(estimate, review) => setSheet({ estimate, review })}
          />
        )}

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
                title={showEstimates ? 'RM estimado por sesión' : info.marked && summary.points[0].unit === 'kg' ? 'Lastre por sesión' : undefined}
                // with a 1RM of added weight only, the points count the body and the line does not: they are not
                // compared
                reference={showEstimates && rm.max && !rm.old ? { value: rm.addedKg!, label: `Tu RM ${formatWeight(rm.addedKg!)}` } : undefined}
                header={estimates.length > 0 ? <div className="grid grid-cols-2 gap-2">{tab('weight', 'Peso')}{tab('max', 'RM estimado')}</div> : undefined}
              >
                {showEstimates && (
                  <div className="flex flex-col gap-1 text-sm text-muted">
                    {typeof info.body === 'object' && (
                      <p className="m-0">
                        {info.body.since === undefined
                          ? `Con tu peso de hoy (${formatWeight(info.body.nowKg)} kg).`
                          : `Con tu último peso (${formatWeight(info.body.nowKg)} kg, del ${formatDayMonth(`${info.body.since}T12:00:00`)}).`}
                      </p>
                    )}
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

        {maxes && maxes.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className={sectionTitle}>Tus RM</h2>
            <MaxList maxes={maxes} marked={info.marked} body={info.body} />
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

        {former.length > 0 && <FormerNames names={former} />}
      </main>

      {sheet && (
        <MaxSheet
          exerciseName={name}
          currentKg={rm.addedKg}
          bodyweight={info.marked ? { weights: bodyData.weights, current, review: sheet.review, logs } : undefined}
          estimate={sheet.estimate}
          targetLoads={targetLoads}
          week={week}
          onClose={() => setSheet(undefined)}
        />
      )}
    </div>
  )
}
