import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Avatar } from '../../components/Avatar'
import { FETCHING_TEXT, NEW_VERSION_TEXT, NO_ACCESS_TEXT, NOT_FETCHED_TEXT, rejectedText } from '../../components/cloudTexts'
import { OpenSessionNote } from '../../components/OpenSessionNote'
import { RoutineCard } from '../../components/RoutineCard'
import { useAccount } from '../../data/CloudProvider'
import { useRepos } from '../../data/ReposProvider'
import {
  useActiveTree, useCloudStatus, useDayCounts, useFinishedSessions, useFirstSync, useOpenSession, useRoutines,
} from '../../data/hooks'
import type { Routine, Session } from '../../domain/types'
import { formatShortDate, plural } from '../../lib/format'

const BLOCKED_NOTE_ID = 'bloqueo-sesion'

export function Routines() {
  const { account } = useAccount()
  const status = useCloudStatus()
  const routines = useRoutines()
  const tree = useActiveTree()
  const open = useOpenSession()
  const finished = useFinishedSessions()
  const dayCounts = useDayCounts()
  const [activateError, setActivateError] = useState<string>()

  // Mientras la sesión abierta todavía carga, las acciones que la podrían romper quedan bloqueadas.
  const blocked = open !== null
  const list = routines ?? []
  const saved = list.filter((r) => !r.isActive)
  const active = tree?.routine.isActive ? tree : undefined

  // Solo lo que pide hacer algo: sin señal o con cambios sin subir se ve en Cuenta, porque se resuelve solo.
  const notices: string[] = []
  if (status?.connected) {
    if (status.problem === 'no_access') notices.push(NO_ACCESS_TEXT)
    if (status.problem === 'update_required') notices.push(NEW_VERSION_TEXT)
    if (status.blocked > 0) notices.push(rejectedText(status.blocked))
  }

  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-6 px-5 pb-24 pt-7">
      <header className="flex items-center justify-between gap-3">
        <h1 className="m-0 min-w-0 font-display text-[34px] font-bold leading-[1.05]">Mis rutinas</h1>
        {account && (
          <Link to="/cuenta" aria-label="Tu cuenta" className="flex-none rounded-full">
            <Avatar username={account.username} size="small" />
          </Link>
        )}
      </header>

      {notices.length > 0 && (
        <div className="flex flex-col gap-1 rounded-xl bg-warnbg px-3.5 pb-1 pt-3 text-sm font-semibold text-warn">
          {notices.map((text) => <p key={text} className="m-0">{text}</p>)}
          <AccountLink />
        </div>
      )}

      {open && <OpenSessionNote dayId={open.dayId} id={BLOCKED_NOTE_ID} />}

      {routines === undefined && <p className="m-0 text-sm text-muted">Cargando…</p>}
      {routines !== undefined && list.length === 0 && <NoRoutines linked={notices.length === 0} />}

      {active && <RoutineCard key={active.routine.id} tree={active} />}

      {saved.length > 0 && (
        <section aria-labelledby="guardadas-titulo" className="flex flex-col gap-1">
          <h2 id="guardadas-titulo" className="m-0 font-display text-[15px] font-semibold uppercase tracking-[0.09em] text-muted">Guardadas</h2>
          <ul className="m-0 flex list-none flex-col divide-y divide-line p-0">
            {saved.map((routine) => (
              <SavedRow
                key={routine.id}
                routine={routine}
                days={dayCounts && (dayCounts[routine.id] ?? 0)}
                sessions={finished}
                blocked={blocked}
                onError={setActivateError}
              />
            ))}
          </ul>
          {activateError && <p role="alert" className="m-0 text-sm font-semibold text-warn">{activateError}</p>}
        </section>
      )}

      <Link to="/rutinas/agregar" className="flex h-[52px] items-center justify-center gap-2 rounded-xl border border-line2 font-semibold text-accent">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        Agregar rutina
      </Link>
    </main>
  )
}

const AccountLink = () => (
  <Link to="/cuenta" className="flex min-h-11 items-center self-start text-sm font-semibold text-accent underline">Ver Cuenta</Link>
)

/** Sin rutinas en el teléfono. Antes de la primera sincronización, pueden estar en camino. */
function NoRoutines({ linked }: { linked: boolean }) {
  const firstSync = useFirstSync()
  if (firstSync === undefined) return <p className="m-0 text-sm text-muted">Cargando…</p>
  if (firstSync === 'waiting') return <p aria-busy="true" className="m-0 text-muted">{FETCHING_TEXT}</p>
  return (
    <div className="flex flex-col gap-2">
      <p className="m-0 text-muted">Todavía no tenés rutinas.</p>
      {firstSync === 'failed' && (
        <div className="flex flex-col rounded-xl bg-powerbg px-3.5 py-3 text-sm font-semibold text-power">
          <p className="m-0">{NOT_FETCHED_TEXT}</p>
          {linked && <AccountLink />}
        </div>
      )}
    </div>
  )
}

function SavedRow({ routine, days, sessions, blocked, onError }: {
  routine: Routine
  days: number | undefined
  sessions: Session[] | undefined
  blocked: boolean
  onError: (message: string | undefined) => void
}) {
  const { routines } = useRepos()
  const mine = (sessions ?? []).filter((s) => s.routineId === routine.id && s.finishedAt)
  const lastUse = mine.reduce<string | undefined>((max, s) => (max === undefined || s.finishedAt! > max ? s.finishedAt : max), undefined)
  const use = lastUse ? `Usada hasta el ${formatShortDate(lastUse)} · ${plural(mine.length, 'sesión', 'sesiones')}` : 'Todavía sin usar'

  async function activate() {
    try {
      await routines.activate(routine.id)
      onError(undefined)
    } catch {
      onError('No se pudo activar la rutina')
    }
  }

  return (
    <li className="flex items-center gap-3 py-3.5">
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="break-words font-semibold">{routine.name}</span>
        <span className="text-sm text-muted">{days === undefined ? use : `${plural(days, 'día', 'días')} · ${use}`}</span>
      </span>
      <button
        type="button"
        aria-label={`Usar ${routine.name}`}
        disabled={blocked}
        aria-describedby={blocked ? BLOCKED_NOTE_ID : undefined}
        onClick={() => void activate()}
        className="h-11 flex-none rounded-[10px] border border-line2 px-3.5 text-sm font-semibold disabled:opacity-40"
      >
        Usar
      </button>
    </li>
  )
}
