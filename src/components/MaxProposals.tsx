import { useRef, useState } from 'react'
import { useBody, useExerciseNames, useReadableMaxes, useToday } from '../data/hooks'
import { useRepos } from '../data/ReposProvider'
import { cleanKg, isStale, weightOn } from '../domain/bodyweight'
import { loadEffects } from '../domain/load'
import { SlashBreaks } from './SlashBreaks'
import { closingProposals, type ClosingProposal } from '../domain/rm'
import { formatWeight } from '../domain/text'
import type { RoutineItem, SetLog } from '../domain/types'
import { formatDayMonth } from '../lib/format'
import { DOUBLE_TAP_MS } from '../lib/touch'
import { ProposalWeight } from './ProposalWeight'

/** `savedId` es la fila que se creó acá; sin ella, es una propuesta que se deshizo. */
type Answer = { proposal: ClosingProposal; savedId?: string; dismissed?: boolean }

const SAVE_FAILED = 'No se pudo guardar el RM. Probá de nuevo.'
const UNDO_FAILED = 'No se pudo deshacer. Probá de nuevo.'

/** "¿Actualizás tu RM?" al terminar la sesión. Nada se guarda sin que se toque "Actualizar". */
export function MaxProposals({ items, logs, week }: { items: RoutineItem[]; logs: SetLog[]; week?: number }) {
  const { maxes } = useRepos()
  const current = useReadableMaxes()
  const names = useExerciseNames()
  const body = useBody()
  const today = useToday()
  const [answers, setAnswers] = useState(() => new Map<string, Answer>())
  const [errors, setErrors] = useState(() => new Map<string, string>())
  // un toque doble no crea dos filas
  const busy = useRef(new Set<string>())
  /** El orden en que aparecieron: al aceptar una, ninguna cambia de lugar. */
  const order = useRef<string[]>([])
  const seen = useRef(new Map<string, ClosingProposal>())
  /** Las que esperaban el peso de hoy cuando se cargó: si dejan de corresponder, lo dicen en vez de irse. */
  const [weighed, setWeighed] = useState<ReadonlySet<string>>(() => new Set())
  const lastAnswer = useRef<{ key: string; at: number }>()

  if (!current || !names || !body) return null
  const live = new Map(closingProposals({ items, logs, maxes: current, now: new Date(), names, bodyOf: body.of }).map((p) => [p.key, p]))
  for (const [key, proposal] of live) {
    if (!order.current.includes(key)) order.current.push(key)
    seen.current.set(key, proposal)
  }

  const cards = order.current.flatMap((key) => {
    const answer = answers.get(key)
    if (answer?.dismissed) return []
    // lo aceptado deja de proponerse: se muestra lo que se veía al tocar
    const proposal = answer?.savedId ? answer.proposal : (live.get(key) ?? answer?.proposal)
    if (proposal) return [{ proposal, savedId: answer?.savedId, gone: false }]
    return weighed.has(key) ? [{ proposal: seen.current.get(key)!, savedId: undefined, gone: true }] : []
  })
  if (!cards.length) return null
  // el peso con el que se calculan las propuestas que cuentan el cuerpo; si es viejo, antes de aceptarlas se pide el de hoy
  const used = weightOn(body.weights, today)
  const stale = !!used && isStale(used, today)
  const weightText = used && (used.day === today
    ? `Con tu peso de hoy: ${formatWeight(used.kg)} kg.`
    : `Con tu peso de ${formatWeight(used.kg)} kg, del ${formatDayMonth(`${used.day}T12:00:00`)}.`)

  const answer = (key: string, value: Answer) => {
    lastAnswer.current = { key, at: Date.now() }
    setAnswers((prev) => new Map(prev).set(key, value))
  }
  // al contestar una, las de abajo se corren: el segundo toque de un toque doble no puede contestar otra
  const moved = (key: string) => {
    const last = lastAnswer.current
    return !!last && last.key !== key && Date.now() - last.at < DOUBLE_TAP_MS
  }
  const setError = (key: string, text: string) => setErrors((prev) => new Map(prev).set(key, text))

  async function once(key: string, failure: string, operation: () => Promise<void>) {
    if (busy.current.has(key)) return
    busy.current.add(key)
    setError(key, '')
    try {
      await operation()
    } catch {
      setError(key, failure)
    } finally {
      busy.current.delete(key)
    }
  }

  const accept = (proposal: ClosingProposal) => once(proposal.key, SAVE_FAILED, async () => {
    const row = await maxes.add({ exerciseName: proposal.name, weightKg: proposal.estimate.kg, source: 'estimated', countsBody: !!proposal.body })
    answer(proposal.key, { proposal, savedId: row.id })
  })
  const undo = (proposal: ClosingProposal, id: string) => once(proposal.key, UNDO_FAILED, async () => {
    await maxes.remove(id)
    answer(proposal.key, { proposal })
  })

  return (
    <section aria-labelledby="closing-rm" className="flex flex-col gap-2">
      <h2 id="closing-rm" className="m-0 font-display text-[15px] font-semibold uppercase tracking-[0.09em] text-muted">¿Actualizás tu RM?</h2>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {cards.map(({ proposal, savedId, gone }) => {
          const { key, name, estimate } = proposal
          // el lastre de hoy y, contando el cuerpo, sobre qué se van a calcular los porcentajes
          const before = proposal.rm ? proposal.rm.addedKg : proposal.current?.weightKg
          const base = proposal.rm ? proposal.rm.base : proposal.current?.weightKg
          const after = proposal.body
            ? { totalKg: cleanKg(estimate.kg + proposal.body.nowKg), bodyKg: proposal.body.nowKg }
            : estimate.kg
          const error = errors.get(key)
          const needsWeight = stale && !!proposal.body
          return (
            <li key={key} aria-label={name} className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-3.5">
              {gone ? (
                <>
                  <span className="break-words font-bold">{name}</span>
                  <p aria-live="polite" className="m-0 text-sm text-soft">Con tu peso de hoy ya no hay un RM nuevo para proponer.</p>
                </>
              ) : savedId ? (
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-col">
                    <span className="break-words font-bold">{name}</span>
                    <span aria-live="polite" className="text-sm font-semibold text-done">{`RM actualizado a ${formatWeight(estimate.kg)} kg`}</span>
                  </div>
                  <button type="button" onClick={() => { if (!moved(key)) void undo(proposal, savedId) }} className="h-11 flex-none px-2 text-sm font-semibold text-accent">Deshacer</button>
                </div>
              ) : (
                <>
                  <span className="break-words font-bold">{name}</span>
                  <div className="flex flex-col">
                    <span className="font-display text-[32px] font-bold leading-[1.1] tabular-nums">
                      {`${before === undefined ? '' : `${formatWeight(before)} → `}${formatWeight(estimate.kg)} kg`}
                    </span>
                    <span className="text-sm text-muted">{`Estimado con ${formatWeight(estimate.weightKg)} kg × ${estimate.reps}`}</span>
                  </div>
                  {loadEffects(proposal.targetLoads, week, base, after).map((line) => (
                    <p key={line} className="m-0 min-w-0 text-[15px] font-semibold"><SlashBreaks text={line} /></p>
                  ))}
                  {proposal.body && !needsWeight && <p className="m-0 text-sm text-soft">{weightText}</p>}
                  {needsWeight && (
                    // lo que aparece al guardarlo queda bajo el dedo: se ignoran los toques de un instante
                    <ProposalWeight used={used!} weights={body.weights} today={today} onSaved={() => {
                      lastAnswer.current = { key: '', at: Date.now() }
                      // el peso es uno solo: puede sacar la propuesta de cualquiera de las que cuentan el cuerpo
                      setWeighed(new Set(cards.filter((c) => c.proposal.body).map((c) => c.proposal.key)))
                    }} />
                  )}
                  <div className={`grid gap-2 ${needsWeight ? 'grid-cols-1' : 'grid-cols-2'}`}>
                    {!needsWeight && <button type="button" onClick={() => { if (!moved(key)) void accept(proposal) }} className="h-11 rounded-xl border border-accent font-bold text-accent">Actualizar</button>}
                    <button type="button" onClick={() => { if (!moved(key)) answer(key, { proposal, dismissed: true }) }} className="h-11 rounded-xl border border-line2 font-semibold">Ahora no</button>
                  </div>
                </>
              )}
              {error && <p role="alert" className="m-0 text-sm font-semibold text-warn">{error}</p>}
            </li>
          )
        })}
      </ul>
      <p className="m-0 text-sm text-muted">Los kilos de tu rutina cambian solo si actualizás.</p>
    </section>
  )
}
