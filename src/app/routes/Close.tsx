import { useRef, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { MaxProposals } from '../../components/MaxProposals'
import { Stepper } from '../../components/Stepper'
import { useRepos } from '../../data/ReposProvider'
import { useExerciseNames, useInjuries, useOpenSession, useRoutineWeek, useSessionLogs, useSessionTree } from '../../data/hooks'
import type { RoutineItem } from '../../domain/types'
import { minutesSince, plural } from '../../lib/format'

const MAX_LISTED = 3

function listNames(names: string[]): string {
  if (names.length <= MAX_LISTED) return names.join(', ')
  return `${names.slice(0, MAX_LISTED).join(', ')} y ${names.length - MAX_LISTED} más`
}

export function Close() {
  const { sessions, meta } = useRepos()
  const navigate = useNavigate()
  const session = useOpenSession()
  const tree = useSessionTree(session)
  const week = useRoutineWeek(tree)
  const logs = useSessionLogs(session?.id)
  const names = useExerciseNames()
  const finishing = useRef(false)
  /** La sesión que se está cerrando: las respuestas son de esa y de ninguna otra. */
  const closingId = useRef<string>()
  const injuries = useInjuries()
  const [pains, setPains] = useState<Record<string, number>>({})
  const [notes, setNotes] = useState('')
  const [failed, setFailed] = useState(false)
  const [discardFailed, setDiscardFailed] = useState(false)

  const loading = (
    <main className="mx-auto max-w-[480px] px-4 pb-24 pt-6">
      <p aria-busy="true" className="m-0 text-muted">Cargando…</p>
    </main>
  )
  if (tree === undefined || session === undefined) return loading
  const day = session ? tree?.days.find((d) => d.id === session.dayId) : undefined
  if (session === null || !day) return <Navigate to="/" replace />
  // la sincronización puede dejar abierta otra sesión: no se la cierra con lo que se estaba respondiendo
  closingId.current ??= session.id
  if (closingId.current !== session.id) return <Navigate to="/" replace />
  if (logs === undefined || week === undefined || names === undefined || injuries === undefined) return loading

  const done = new Set(logs.flatMap((l) => (l.itemId === undefined ? [] : [`${l.itemId}#${l.setNumber}`])))
  const isDone = (item: RoutineItem) => Array.from({ length: item.sets }, (_, i) => i + 1).every((n) => done.has(`${item.id}#${n}`))
  const pending = day.items.filter((i) => !isDone(i))
  const swaps = day.items.flatMap((i) => {
    const to = session.overrides.swaps[i.id]
    // tras juntar dos nombres, el cambio elegido puede ser el mismo ejercicio
    return to && names.keyOf(to) !== names.keyOf(i.name) ? [{ from: i.name, to: names.show(to) }] : []
  })

  const summary = [
    swaps.length > 0 && `Cambiaste ${swaps.map((s) => `${s.from} por ${s.to}`).join(' y ')}.`,
    pending.length > 0 ? `Quedó sin hacer: ${listNames(pending.map((i) => i.name))}.` : 'Hiciste todos los ejercicios.',
  ].filter(Boolean).join(' ')

  const empty = logs.length === 0
  const asked = injuries.filter((i) => i.isActive)

  async function discard() {
    if (finishing.current) return
    finishing.current = true
    setDiscardFailed(false)
    try {
      await sessions.discard(session!.id)
      await meta.set('restEndAt', undefined)
      await meta.set('restFor', undefined)
      navigate('/', { replace: true })
    } catch {
      finishing.current = false
      setDiscardFailed(true)
    }
  }

  async function finish(closing: { pains?: Record<string, number>; notes?: string }) {
    if (finishing.current) return
    finishing.current = true
    setFailed(false)
    try {
      await sessions.finish(session!.id, closing)
      await meta.set('restEndAt', undefined)
      await meta.set('restFor', undefined)
      navigate('/', { replace: true })
    } catch {
      finishing.current = false
      setFailed(true)
    }
  }

  const stat = 'flex flex-col gap-0.5 rounded-[14px] border border-line bg-surface p-3'
  const statValue = 'font-display text-[28px] font-bold tabular-nums'

  return (
    <main className="mx-auto flex min-h-dvh max-w-[480px] flex-col gap-5 px-4 py-6">
      <div className="flex items-start gap-2">
        <Link to={`/dia/${session.dayId}`} aria-label="Volver al día" className="-ml-2 flex h-11 w-11 flex-none items-center justify-center rounded-xl text-fg">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
        </Link>
        <div className="flex min-w-0 flex-col gap-1">
          <span className="font-display text-sm font-semibold uppercase tracking-[0.08em] text-done">Sesión terminada</span>
          <h1 className="m-0 line-clamp-2 font-display text-[34px] font-bold leading-[1.05]">{day.title ? `${day.name} · ${day.title}` : day.name}</h1>
        </div>
      </div>

      <ul aria-label="Resumen de la sesión" className="m-0 grid list-none grid-cols-3 gap-2 p-0">
        <li className={stat}><span className={statValue}>{minutesSince(session.startedAt, new Date())}</span><span className="text-[13px] text-muted">minutos</span></li>
        <li className={stat}><span className={statValue}>{day.items.length - pending.length}/{day.items.length}</span><span className="text-[13px] text-muted">ejercicios</span></li>
        <li className={stat}>
          <span className={statValue}>{swaps.length}</span>
          <span className="text-[13px] text-muted">{plural(swaps.length, 'cambio', 'cambios').replace(/^\d+ /, '')}</span>
        </li>
      </ul>
      <p className="m-0 -mt-2 text-sm text-muted [overflow-wrap:anywhere]">{summary}</p>

      {!empty && <MaxProposals items={day.items} logs={logs} week={week?.week} />}

      {empty ? (
        <section className="flex flex-col gap-1 rounded-2xl border border-line bg-surface p-4">
          <h2 className="m-0 text-lg font-bold">No registraste ninguna serie</h2>
          <span className="text-sm text-muted">Una sesión sin series no se guarda. Podés descartarla o volver al día.</span>
        </section>
      ) : (
        <section className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4">
          {asked.length > 0 && (
            <>
              <div className="flex flex-col gap-0.5">
                <h2 className="m-0 text-lg font-bold">¿Cómo quedaron las lesiones?</h2>
                <span className="text-sm text-muted">Opcional. 0 es nada, 10 es el peor dolor.</span>
              </div>
              {asked.map((injury, index) => (
                <div key={injury.id} className={index > 0 ? 'border-t border-line pt-4' : undefined}>
                  <Stepper label={injury.name} value={pains[injury.id]} onChange={(value) => setPains((all) => ({ ...all, [injury.id]: value }))} />
                </div>
              ))}
            </>
          )}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="session-note" className="text-[15px] font-semibold">Nota de la sesión</label>
            <textarea
              id="session-note"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Algo que quieras recordar para la próxima"
              className="w-full resize-none rounded-xl border border-line bg-ground p-3 text-base text-fg"
            />
          </div>
        </section>
      )}

      {failed && <p role="alert" className="m-0 text-sm font-semibold text-warn">No se pudo cerrar la sesión. Probá de nuevo.</p>}
      {discardFailed && <p role="alert" className="m-0 text-sm font-semibold text-warn">No se pudo descartar la sesión. Probá de nuevo.</p>}

      <div className="mt-auto flex flex-col gap-2">
        {empty ? (
          <button type="button" onClick={() => void discard()} className="h-14 rounded-xl bg-accent text-[17px] font-bold text-onaccent">
            Descartar sesión
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => finish({
                pains: Object.fromEntries(asked.flatMap((i) => (pains[i.id] === undefined ? [] : [[i.id, pains[i.id]]]))),
                ...(notes.trim() ? { notes: notes.trim() } : {}),
              })}
              className="h-14 rounded-xl bg-accent text-[17px] font-bold text-onaccent"
            >
              Guardar y terminar
            </button>
            {asked.length > 0 && (
              <button type="button" onClick={() => finish({})} className="h-12 font-semibold text-soft">
                Terminar sin responder
              </button>
            )}
          </>
        )}
      </div>
    </main>
  )
}
