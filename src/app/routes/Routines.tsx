import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { warnBox } from '../../components/accountStyles'
import { Avatar } from '../../components/Avatar'
import { FETCHING_TEXT, NEW_VERSION_TEXT, NO_ACCESS_TEXT, NOT_FETCHED_TEXT, rejectedText } from '../../components/cloudTexts'
import { OpenSessionNote } from '../../components/OpenSessionNote'
import { RoutineCard } from '../../components/RoutineCard'
import { cancelButton, Sheet } from '../../components/Sheet'
import { OpenSessionError } from '../../data/backupService'
import { useAccount } from '../../data/CloudProvider'
import { useRepos } from '../../data/ReposProvider'
import {
  useActiveTree, useCloudStatus, useDayCounts, useFinishedSessions, useFirstSync, useOpenSession, useRoutines,
} from '../../data/hooks'
import type { Routine, Session } from '../../domain/types'
import { formatShortDate, plural } from '../../lib/format'
import { DOUBLE_TAP_MS } from '../../lib/touch'

const BLOCKED_NOTE_ID = 'session-block'

/** The last thing that happened, under the title. One at a time. */
type Message = { used: Routine } | { removed: string } | { error: string }
/** The routine about to be deleted, as it looked when its trash button was tapped. */
type Asking = { id: string; name: string; line: string; opener: HTMLButtonElement }

export function Routines() {
  const { account } = useAccount()
  const status = useCloudStatus()
  const routines = useRoutines()
  const tree = useActiveTree()
  const open = useOpenSession()
  const finished = useFinishedSessions()
  const dayCounts = useDayCounts()
  const repo = useRepos().routines
  const [message, setMessage] = useState<Message>()
  const [asking, setAsking] = useState<Asking>()
  const title = useRef<HTMLHeadingElement>(null)
  // when "Usar" finished or the sheet was closed; 0 = taps go through
  const [shieldedAt, setShieldedAt] = useState(0)

  useEffect(() => {
    if (!shieldedAt) return
    const timer = setTimeout(() => setShieldedAt(0), DOUBLE_TAP_MS)
    return () => clearTimeout(timer)
  }, [shieldedAt])

  const focusTitle = () => title.current?.focus({ preventScroll: true })

  function fail(error: string) {
    setMessage({ error })
    window.scrollTo(0, 0)
  }

  async function activate(routine: Routine) {
    setMessage(undefined)
    try {
      await repo.activate(routine.id)
      setMessage({ used: routine })
      window.scrollTo(0, 0)
      focusTitle()
    } catch {
      fail('No se pudo activar la rutina')
    }
    setShieldedAt(Date.now())
  }

  function ask(routine: Asking) {
    setMessage(undefined)
    setAsking(routine)
  }

  function closeSheet() {
    setAsking(undefined)
    setShieldedAt(Date.now())
  }

  function cancel({ opener }: Asking) {
    closeSheet()
    if (opener.isConnected && !opener.disabled) opener.focus({ preventScroll: true })
    else focusTitle()
  }

  async function remove({ id, name }: Asking) {
    try {
      if ((await repo.removeSaved(id)) === 'active') fail('Esa rutina ahora está en uso. Usá otra antes de borrarla.')
      else setMessage({ removed: name })
    } catch (error) {
      // with an open session its notice is already at the top
      if (error instanceof OpenSessionError) window.scrollTo(0, 0)
      else fail('No se pudo borrar la rutina. Probá de nuevo.')
    }
    closeSheet()
    focusTitle()
  }

  // While the open session is still loading, the actions that could break it stay locked.
  const blocked = open !== null
  const list = routines ?? []
  const saved = list.filter((r) => !r.isActive)
  const active = tree?.routine.isActive ? tree : undefined
  const used = message && 'used' in message && message.used.id === active?.routine.id ? message.used : undefined
  const removed = message && 'removed' in message ? message.removed : undefined

  // Only what asks for something to be done: offline or with changes not uploaded is seen in "Cuenta", as it solves
  // itself.
  const notices: string[] = []
  if (status?.connected) {
    if (status.problem === 'no_access') notices.push(NO_ACCESS_TEXT)
    if (status.problem === 'update_required') notices.push(NEW_VERSION_TEXT)
    if (status.blocked > 0) notices.push(rejectedText(status.blocked))
  }

  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-6 px-5 pb-24 pt-7">
      <header className="flex items-center justify-between gap-3">
        <h1 ref={title} tabIndex={-1} className="m-0 min-w-0 outline-none font-display text-[34px] font-bold leading-[1.05]">Mis rutinas</h1>
        {account && (
          <Link to="/cuenta" aria-label="Tu cuenta" className="flex-none rounded-full">
            <Avatar username={account.username} size="small" />
          </Link>
        )}
      </header>

      {/* always there: that way the screen reader announces the text when it appears */}
      <p role="status" className={used ? 'm-0 rounded-xl bg-donebg px-3.5 py-3 text-[15px] font-semibold text-done [overflow-wrap:anywhere]' : 'sr-only'}>
        {used && `Ahora usás ${used.name}.`}
        {removed !== undefined && `Borraste ${removed}`}
      </p>
      {message && 'error' in message && <p role="alert" className={warnBox}>{message.error}</p>}

      {notices.length > 0 && (
        <div className="flex flex-col gap-1 rounded-xl bg-warnbg px-3.5 pb-1 pt-3 text-sm font-semibold text-warn">
          {notices.map((text) => <p key={text} className="m-0">{text}</p>)}
          <AccountLink />
        </div>
      )}

      {open && <OpenSessionNote dayId={open.dayId} id={BLOCKED_NOTE_ID} />}

      {routines === undefined && <p className="m-0 text-sm text-muted">Cargando…</p>}
      {routines !== undefined && list.length === 0 && <NoRoutines linked={notices.length === 0} />}

      {active && <RoutineCard key={active.routine.id} tree={active} only={list.length === 1} />}

      {saved.length > 0 && (
        <section aria-labelledby="saved-title" className="flex flex-col gap-1">
          <h2 id="saved-title" className="m-0 font-display text-[15px] font-semibold uppercase tracking-[0.09em] text-muted">Guardadas</h2>
          <ul className="m-0 flex list-none flex-col divide-y divide-line p-0">
            {saved.map((routine) => (
              <SavedRow
                key={routine.id}
                routine={routine}
                days={dayCounts && (dayCounts[routine.id] ?? 0)}
                sessions={finished}
                blocked={blocked}
                onUse={() => void activate(routine)}
                onDelete={ask}
              />
            ))}
          </ul>
        </section>
      )}

      <Link to="/rutinas/agregar" className="flex h-[52px] items-center justify-center gap-2 rounded-xl border border-line2 font-semibold text-accent">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        Agregar rutina
      </Link>

      {asking && <DeleteSheet routine={asking} onCancel={() => cancel(asking)} onConfirm={() => remove(asking)} />}
      {/* the second tap of a double tap would fall on whatever ended up under the finger: another routine or the
          menu */}
      {shieldedAt > 0 && <div aria-hidden="true" data-testid="touch-shield" className="fixed inset-0 z-40" />}
    </main>
  )
}

const AccountLink = () => (
  <Link to="/cuenta" className="flex min-h-11 items-center self-start text-sm font-semibold text-accent underline">Ver Cuenta</Link>
)

/** No routines on the phone. Before the first sync, they may be on their way. */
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

function DeleteSheet({ routine, onCancel, onConfirm }: { routine: Asking; onCancel: () => void; onConfirm: () => Promise<void> }) {
  const [shownAt] = useState(() => Date.now())
  const busy = useRef(false)
  const [removing, setRemoving] = useState(false)
  const title = `¿Borrar "${routine.name}"?`
  // just opened or deleting, it takes no tap: a double tap on the trash button would close it
  const ignored = () => busy.current || Date.now() - shownAt < DOUBLE_TAP_MS
  const cancel = () => { if (!ignored()) onCancel() }

  function confirm() {
    if (ignored()) return
    busy.current = true
    setRemoving(true)
    void onConfirm()
  }

  return (
    <Sheet
      label={title}
      title={title}
      description={routine.line}
      longNames
      onClose={cancel}
      footer={
        <>
          <button type="button" disabled={removing} onClick={confirm} className="flex h-14 flex-none items-center justify-center rounded-xl bg-warn text-[17px] font-bold text-ground disabled:opacity-40">
            Sí, borrar
          </button>
          <button type="button" disabled={removing} onClick={cancel} className={`${cancelButton} disabled:opacity-40`}>Cancelar</button>
        </>
      }
    >
      <p className="m-0">Se borran sus días y ejercicios, también en tus otros dispositivos.</p>
      <p className="m-0 text-[15px] text-muted">Tus entrenamientos y el progreso de cada ejercicio quedan guardados. No se puede deshacer.</p>
    </Sheet>
  )
}

function SavedRow({ routine, days, sessions, blocked, onUse, onDelete }: {
  routine: Routine
  days: number | undefined
  sessions: Session[] | undefined
  blocked: boolean
  onUse: () => void
  onDelete: (asking: Asking) => void
}) {
  const lineId = useId()
  const mine = (sessions ?? []).filter((s) => s.routineId === routine.id && s.finishedAt)
  const lastUse = mine.reduce<string | undefined>((max, s) => (max === undefined || s.finishedAt! > max ? s.finishedAt : max), undefined)
  const use = lastUse ? `Usada hasta el ${formatShortDate(lastUse)} · ${plural(mine.length, 'sesión', 'sesiones')}` : 'Todavía sin usar'

  const line = days === undefined ? use : `${plural(days, 'día', 'días')} · ${use}`

  return (
    <li className="flex items-center gap-2 py-3.5">
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="break-words font-semibold">{routine.name}</span>
        <span id={lineId} className="text-sm text-muted">{line}</span>
      </span>
      <button
        type="button"
        aria-label={`Borrar ${routine.name}`}
        disabled={blocked}
        aria-describedby={blocked ? `${lineId} ${BLOCKED_NOTE_ID}` : lineId}
        onClick={(e) => onDelete({ id: routine.id, name: routine.name, line, opener: e.currentTarget })}
        className="flex h-11 w-11 flex-none items-center justify-center text-muted disabled:opacity-40"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" /></svg>
      </button>
      <button
        type="button"
        aria-label={`Usar ${routine.name}`}
        disabled={blocked}
        aria-describedby={blocked ? BLOCKED_NOTE_ID : undefined}
        onClick={onUse}
        className="h-11 flex-none rounded-[10px] border border-line2 px-3.5 text-sm font-semibold disabled:opacity-40"
      >
        Usar
      </button>
    </li>
  )
}
