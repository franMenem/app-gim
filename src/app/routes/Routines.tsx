import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AccountPanel } from '../../components/AccountPanel'
import { BackupPanel } from '../../components/BackupPanel'
import { ImportPanel } from '../../components/ImportPanel'
import { OpenSessionNote } from '../../components/OpenSessionNote'
import { useRepos } from '../../data/ReposProvider'
import { useActiveTree, useFinishedSessions, useOpenSession, useRoutines } from '../../data/hooks'
import { CSV_COLUMNS } from '../../domain/csv/columns'
import { exportRoutineCsv } from '../../domain/csv/export'
import type { Routine, RoutineTree, Session } from '../../domain/types'
import { formatShortDate, plural } from '../../lib/format'
import { shareOrDownload } from '../../lib/share'
import exampleCsv from '../../assets/ejemplo-rutina.csv?raw'

const BLOCKED_NOTE_ID = 'bloqueo-sesion'

const sectionTitle = 'font-display text-[15px] font-semibold uppercase tracking-[0.09em] text-muted'
const outlineButton =
  'flex h-11 items-center justify-center gap-1.5 rounded-[10px] border border-line bg-transparent text-sm font-semibold text-fg disabled:opacity-40'

/** Nombre de archivo seguro: sin los caracteres que iOS y los otros sistemas no admiten. */
const safeFileName = (name: string) => name.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'rutina'

export function Routines() {
  const routines = useRoutines()
  const tree = useActiveTree()
  const open = useOpenSession()
  const finished = useFinishedSessions()

  // Mientras la sesión abierta todavía carga, las acciones que la podrían romper quedan bloqueadas.
  const blocked = open !== null
  const list = routines ?? []
  const previous = list.filter((r) => !r.isActive)
  const active = tree?.routine.isActive ? tree : undefined
  const [activateError, setActivateError] = useState<string>()

  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-5 px-4 pb-24 pt-6">
      <h1 className="m-0 font-display text-3xl font-bold leading-[1.05]">Mis rutinas</h1>

      {open && <OpenSessionNote dayId={open.dayId} id={BLOCKED_NOTE_ID} />}

      {routines === undefined && <p className="m-0 text-sm text-muted">Cargando…</p>}
      {routines !== undefined && list.length === 0 && (
        <p className="m-0 text-muted">Todavía no tenés rutinas.</p>
      )}

      {active && <ActiveCard tree={active} />}

      {previous.length > 0 && (
        <section aria-labelledby="anteriores-titulo" className="flex flex-col gap-2">
          <h2 id="anteriores-titulo" className={`m-0 ${sectionTitle}`}>Anteriores</h2>
          <ul className="m-0 flex list-none flex-col rounded-[14px] border border-line bg-surface p-0">
            {previous.map((routine, i) => (
              <PreviousRow key={routine.id} routine={routine} sessions={finished} blocked={blocked} first={i === 0} onError={setActivateError} />
            ))}
          </ul>
          {activateError && <p role="alert" className="m-0 text-sm font-semibold text-warn">{activateError}</p>}
        </section>
      )}

      <ImportPanel blocked={blocked} blockedNoteId={open ? BLOCKED_NOTE_ID : undefined} />
      <FormatCard />
      <AccountPanel />
      <BackupPanel blocked={blocked} blockedNoteId={open ? BLOCKED_NOTE_ID : undefined} />
    </main>
  )
}

function ActiveCard({ tree }: { tree: RoutineTree }) {
  const { routines } = useRepos()
  const { routine } = tree
  const items = tree.days.reduce((sum, d) => sum + d.items.length, 0)
  const [status, setStatus] = useState<string>()

  // El archivo se arma antes del toque: Safari solo abre la hoja de compartir si se la pide dentro del toque.
  const file = useMemo(() => {
    try {
      return new File([exportRoutineCsv(tree)], `${safeFileName(routine.name)}.csv`, { type: 'text/csv' })
    } catch {
      return undefined
    }
  }, [tree, routine.name])

  function exportCsv() {
    setStatus(undefined)
    if (!file) return setStatus('No se pudo exportar la rutina. Probá de nuevo.')
    shareOrDownload(file).then(
      (outcome) => { if (outcome === 'downloaded') setStatus(`Se descargó ${file.name}`) },
      () => setStatus('No se pudo exportar la rutina. Probá de nuevo.'),
    )
  }

  return (
    <section aria-label="Rutina activa" className="flex flex-col gap-3 rounded-2xl border-2 border-accent bg-surface p-4">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="font-display text-[13px] font-semibold uppercase tracking-[0.08em] text-accent">Activa</span>
        <span className="text-lg font-bold">{routine.name}</span>
        <span className="text-sm text-muted">
          Importada el {formatShortDate(routine.createdAt)} · {plural(tree.days.length, 'día', 'días')} · {plural(items, 'ejercicio', 'ejercicios')}
        </span>
      </div>

      <DurationField key={routine.id} routine={routine} onSave={(weeks) => routines.setDuration(routine.id, weeks)} />

      <div className="grid grid-cols-2 gap-2">
        <Link to="/rutina" className={outlineButton}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z" /></svg>
          Editar
        </Link>
        <button type="button" onClick={exportCsv} className={outlineButton}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v12M7 11l5 5 5-5M4 20h16" /></svg>
          Exportar CSV
        </button>
      </div>
      {status && <p role="status" className="m-0 text-sm text-muted">{status}</p>}
    </section>
  )
}

/** `undefined` si está vacío (sin duración) y `NaN` si no es un número entero de semanas, 1 o más. */
function parseWeeks(text: string): number | undefined {
  const trimmed = text.trim()
  if (trimmed === '') return undefined
  return /^\d+$/.test(trimmed) && Number(trimmed) >= 1 ? Number(trimmed) : NaN
}

function DurationField({ routine, onSave }: { routine: Routine; onSave: (weeks: number | undefined) => Promise<void> }) {
  const saved = routine.durationWeeks
  /** Lo que se está escribiendo; `null` = el campo muestra lo guardado. */
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const text = draft ?? String(saved ?? '')

  // Cuando lo guardado alcanza a lo escrito, el campo vuelve a seguirlo; si no coincide, no se pisa lo escrito.
  useEffect(() => setDraft((d) => (d !== null && parseWeeks(d) === saved ? null : d)), [saved])

  async function commit(event?: FormEvent) {
    event?.preventDefault()
    // Se guarda todo lo que se haya escrito, sin compararlo con `saved`: puede haber un guardado anterior en camino.
    if (draft === null) return
    const weeks = parseWeeks(draft)
    if (Number.isNaN(weeks)) return setError(true)
    setError(false)
    try {
      await onSave(weeks)
      setSaveError(false)
      // Si no cambió nada, el efecto de arriba no corre: se suelta acá.
      if (weeks === saved) setDraft((d) => (d === draft ? null : d))
    } catch {
      setSaveError(true)
    }
  }

  return (
    <form onSubmit={commit} className="flex flex-col gap-1">
      <label className="flex items-center justify-between gap-3 text-sm">
        <span className="text-muted">Duración</span>
        <span className="flex items-center gap-2">
          <input
            aria-label="Duración en semanas"
            value={text}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => void commit()}
            inputMode="numeric"
            placeholder="Sin duración"
            aria-invalid={error}
            className="h-11 w-28 rounded-[10px] border border-line bg-ground px-3 text-right text-base text-fg"
          />
          <span className="w-14 text-muted">{text.trim() === '1' ? 'semana' : 'semanas'}</span>
        </span>
      </label>
      {error && <p className="m-0 text-right text-sm text-warn">Poné un número entero de semanas, 1 o más.</p>}
      {saveError && <p role="alert" className="m-0 text-right text-sm text-warn">No se pudo guardar la duración</p>}
    </form>
  )
}

function PreviousRow({ routine, sessions, blocked, first, onError }: { routine: Routine; sessions: Session[] | undefined; blocked: boolean; first: boolean; onError: (message: string | undefined) => void }) {
  const { routines } = useRepos()
  const mine = (sessions ?? []).filter((s) => s.routineId === routine.id && s.finishedAt)
  const lastUse = mine.reduce<string | undefined>((max, s) => (max === undefined || s.finishedAt! > max ? s.finishedAt : max), undefined)

  async function activate() {
    try {
      await routines.activate(routine.id)
      onError(undefined)
    } catch {
      onError('No se pudo activar la rutina')
    }
  }

  return (
    <li className={`flex items-center gap-2.5 py-3 pl-3.5 pr-2.5 ${first ? '' : 'border-t border-line'}`}>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="font-semibold">{routine.name}</span>
        <span className="text-sm text-muted">
          {lastUse ? `Usada hasta el ${formatShortDate(lastUse)} · ${plural(mine.length, 'sesión', 'sesiones')}` : 'Todavía sin sesiones'}
        </span>
      </span>
      <button
        type="button"
        disabled={blocked}
        aria-describedby={blocked ? BLOCKED_NOTE_ID : undefined}
        onClick={() => void activate()}
        className="h-11 rounded-[10px] border border-line px-3 text-sm font-semibold disabled:opacity-40"
      >
        Activar
      </button>
    </li>
  )
}

const EXAMPLE_FILE_NAME = 'ejemplo-rutina.csv'

function FormatCard() {
  const [all, setAll] = useState(false)
  const [exampleStatus, setExampleStatus] = useState<string>()
  // El ejemplo ya viene dentro de la app (sin pedirlo por red) y el archivo se arma antes del toque.
  const exampleFile = useMemo(() => new File([exampleCsv], EXAMPLE_FILE_NAME, { type: 'text/csv' }), [])

  function downloadExample() {
    setExampleStatus(undefined)
    shareOrDownload(exampleFile).then(
      (outcome) => { if (outcome === 'downloaded') setExampleStatus(`Se descargó ${EXAMPLE_FILE_NAME}`) },
      () => setExampleStatus('No se pudo bajar el ejemplo. Probá de nuevo.'),
    )
  }
  const shown = all ? CSV_COLUMNS : CSV_COLUMNS.filter((c) => c.required || c.name === 'grupo' || c.name === 'alternativas')

  return (
    <section aria-labelledby="formato-titulo" className="flex flex-col gap-2.5 rounded-2xl border border-line bg-surface p-3.5">
      <div className="flex items-center justify-between gap-3">
        <h2 id="formato-titulo" className="m-0 text-[17px] font-bold">Formato del archivo</h2>
        <button type="button" onClick={downloadExample} className="flex h-11 items-center rounded-[10px] border border-line px-3 text-sm font-semibold text-fg">
          Bajar ejemplo
        </button>
      </div>
      {exampleStatus && <p role="status" className="m-0 text-sm text-muted">{exampleStatus}</p>}
      <ul className="m-0 flex list-none flex-col p-0 text-sm">
        {shown.map((column, i) => (
          <li key={column.name} className={`flex flex-col gap-0.5 py-2 ${i > 0 ? 'border-t border-line' : ''}`}>
            <span className="flex items-baseline justify-between gap-3">
              <code className="font-mono text-accent">{column.name}</code>
              <span className="text-[13px] text-muted">{column.required ? 'obligatorio' : 'opcional'}</span>
            </span>
            <span className="text-soft">{column.description}</span>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => setAll((v) => !v)} className="h-11 text-sm font-semibold text-accent">
        {all ? 'Ver menos' : `Ver las ${CSV_COLUMNS.length} columnas`}
      </button>
    </section>
  )
}
