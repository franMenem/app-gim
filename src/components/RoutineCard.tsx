/** The routine in use, with its days and what can be done to it. */
import { useEffect, useId, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useRepos } from '../data/ReposProvider'
import { exportRoutineCsv } from '../domain/csv/export'
import type { Routine, RoutineTree } from '../domain/types'
import { dayLabel, formatShortDate, plural } from '../lib/format'
import { shareOrDownload } from '../lib/share'

/** Safe file name: without the characters that iOS and the other systems do not allow. */
const safeFileName = (name: string) => name.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'rutina'

export function RoutineCard({ tree, only }: { tree: RoutineTree; only: boolean }) {
  const { routines } = useRepos()
  const { routine, days } = tree
  const items = days.reduce((sum, d) => sum + d.items.length, 0)
  const [more, setMore] = useState(false)
  const [status, setStatus] = useState<string>()
  const moreId = useId()

  // The file is built before the tap: Safari only opens the share sheet if asked within the tap.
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

  const duration = routine.durationWeeks

  return (
    <section aria-label="Rutina en uso" className="flex flex-col gap-4 rounded-[20px] bg-surface p-5">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="self-start rounded-full bg-donebg px-2.5 py-0.5 text-xs font-semibold text-done">En uso</span>
        <h2 className="m-0 mt-1.5 break-words font-display text-[28px] font-bold leading-[1.1]">{routine.name}</h2>
        <span className="text-[15px] text-muted">
          {duration !== undefined && `${plural(duration, 'semana', 'semanas')} · `}{plural(items, 'ejercicio', 'ejercicios')}
        </span>
      </div>

      <ul aria-label="Días" className="m-0 flex list-none flex-wrap gap-1.5 p-0">
        {days.map((day) => (
          // no `overflow-hidden` here: the chip would stop having its text as minimum width
          <li key={day.id} className="max-w-full flex-1 rounded-[10px] bg-surface2 px-2 py-2 text-center">
            <span aria-hidden="true" className="block truncate text-[15px] font-bold">{dayLabel(day.name)}</span>
            <span className="sr-only">{day.name}</span>
          </li>
        ))}
      </ul>

      <div className="flex gap-2">
        <Link to="/rutina" className="flex h-12 flex-1 items-center justify-center rounded-xl bg-accent text-[15px] font-bold text-onaccent">
          Ver y editar
        </Link>
        <button
          type="button"
          aria-label="Más opciones"
          aria-expanded={more}
          aria-controls={more ? moreId : undefined}
          onClick={() => setMore((shown) => !shown)}
          className="flex h-12 w-12 flex-none items-center justify-center rounded-xl border border-line2"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01" /></svg>
        </button>
      </div>

      {more && (
        <div id={moreId} className="flex flex-col gap-3">
          <DurationField key={routine.id} routine={routine} onSave={(weeks) => routines.setDuration(routine.id, weeks)} />
          <button type="button" onClick={exportCsv} className="flex h-11 items-center justify-center gap-1.5 rounded-[10px] border border-line2 text-sm font-semibold">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v12M7 11l5 5 5-5M4 20h16" /></svg>
            Exportar CSV
          </button>
          {status && <p role="status" className="m-0 break-words text-sm text-muted">{status}</p>}
          <p className="m-0 text-sm text-muted">Importada el {formatShortDate(routine.createdAt)}</p>
          <p className="m-0 text-sm text-muted">Para borrarla, primero {only ? 'agregá otra' : 'usá otra rutina'}.</p>
        </div>
      )}
    </section>
  )
}

/** `undefined` if empty (no duration) and `NaN` if it is not a whole number of weeks, 1 or more. */
function parseWeeks(text: string): number | undefined {
  const trimmed = text.trim()
  if (trimmed === '') return undefined
  return /^\d+$/.test(trimmed) && Number(trimmed) >= 1 ? Number(trimmed) : NaN
}

function DurationField({ routine, onSave }: { routine: Routine; onSave: (weeks: number | undefined) => Promise<void> }) {
  const saved = routine.durationWeeks
  /** What is being typed; `null` = the field shows what is saved. */
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const text = draft ?? String(saved ?? '')

  // When what is saved catches up with what was typed, the field follows it again; if they differ, what was typed is
  // kept.
  useEffect(() => setDraft((d) => (d !== null && parseWeeks(d) === saved ? null : d)), [saved])

  async function commit(event?: FormEvent) {
    event?.preventDefault()
    // Everything that was typed is saved, without comparing it with `saved`: there may be an earlier save still on its
    // way.
    if (draft === null) return
    const weeks = parseWeeks(draft)
    if (Number.isNaN(weeks)) return setError(true)
    setError(false)
    try {
      await onSave(weeks)
      setSaveError(false)
      // If nothing changed, the effect above does not run: it is released here.
      if (weeks === saved) setDraft((d) => (d === draft ? null : d))
    } catch {
      setSaveError(true)
    }
  }

  return (
    <form onSubmit={commit} className="flex flex-col gap-1">
      <label className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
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
