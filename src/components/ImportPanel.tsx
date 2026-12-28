import { useRef, useState, type ChangeEvent } from 'react'
import { Link } from 'react-router-dom'
import { useRepos } from '../data/ReposProvider'
import { parseRoutineCsv, type CsvError } from '../domain/csv/parse'
import type { RoutineDraft } from '../domain/types'
import { defaultRoutineName, plural } from '../lib/format'
import { BROKEN_ACCENTS_MESSAGE, readCsvFile } from '../lib/readCsvFile'

type Chosen =
  | { fileName: string; errors: CsvError[] }
  | { fileName: string; draft: RoutineDraft; warnings: string[] }

const DURATION_ERROR = 'La duración tiene que ser un número entero de semanas, 1 o más.'

/** Duración en semanas: vacío = sin duración; si no es un entero ≥ 1, `invalid`. */
function parseWeeks(text: string): { weeks?: number; invalid?: boolean } {
  const trimmed = text.trim()
  if (trimmed === '') return {}
  if (!/^\d+$/.test(trimmed) || Number(trimmed) < 1) return { invalid: true }
  return { weeks: Number(trimmed) }
}

export function ImportPanel({ blocked, blockedNoteId }: { blocked: boolean; blockedNoteId?: string }) {
  const { routines } = useRepos()
  const fileInput = useRef<HTMLInputElement>(null)
  const [chosen, setChosen] = useState<Chosen>()
  const [name, setName] = useState('')
  const [weeksText, setWeeksText] = useState('')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string }>()

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return
    setMessage(undefined)
    let text: string
    try {
      text = await readCsvFile(file)
    } catch (error) {
      const message = error instanceof Error && error.message === BROKEN_ACCENTS_MESSAGE ? BROKEN_ACCENTS_MESSAGE : 'No se pudo leer el archivo.'
      setChosen({ fileName: file.name, errors: [{ message }] })
      return
    } finally {
      input.value = '' // permite volver a elegir el mismo archivo después de corregirlo
    }
    const result = parseRoutineCsv(text)
    if (result.ok) {
      setChosen({ fileName: file.name, draft: result.draft, warnings: result.warnings })
      setName(defaultRoutineName(file.name))
      setWeeksText('')
    } else {
      setChosen({ fileName: file.name, errors: result.errors })
    }
  }

  async function save(draft: RoutineDraft, weeks: number | undefined) {
    if (saving || blocked) return
    setSaving(true)
    try {
      await routines.importDraft(draft, name.trim(), weeks)
      setChosen(undefined)
      setMessage({ kind: 'ok', text: 'Rutina guardada. Ya está en uso.' })
    } catch {
      setMessage({ kind: 'error', text: 'No se pudo guardar la rutina. Probá de nuevo.' })
    } finally {
      setSaving(false)
    }
  }

  const parsedWeeks = parseWeeks(weeksText)

  return (
    <section className="flex flex-col gap-2.5" aria-labelledby="importar-titulo">
      <div className="flex flex-col items-center gap-3 rounded-[20px] bg-surface px-6 pb-6 pt-9 text-center">
        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none stroke-accent">
          <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />
        </svg>
        <h2 id="importar-titulo" className="m-0 mt-1 text-[19px] font-bold">Elegí el archivo de tu rutina</h2>
        <p className="m-0 text-[15px] text-muted">Es un .csv con una fila por ejercicio. Antes de guardarla te muestro cómo queda.</p>
        <button
          type="button"
          disabled={blocked}
          aria-describedby={blocked ? blockedNoteId : undefined}
          onClick={() => fileInput.current?.click()}
          className="mt-3 flex h-[52px] w-full items-center justify-center rounded-xl bg-accent font-bold text-onaccent disabled:opacity-40"
        >
          Elegir archivo
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".csv,text/csv"
          aria-label="Archivo CSV de la rutina"
          disabled={blocked}
          onChange={onFile}
          className="hidden"
          tabIndex={-1}
        />
      </div>

      {message && (
        <div role="status" className={`flex flex-col rounded-xl px-3.5 py-3 text-sm font-semibold ${message.kind === 'ok' ? 'bg-donebg text-done' : 'bg-warnbg text-warn'}`}>
          <span>{message.text}</span>
          {message.kind === 'ok' && (
            <Link to="/rutinas" className="flex min-h-11 items-center self-start text-accent underline">Ver mis rutinas</Link>
          )}
        </div>
      )}

      {chosen && 'errors' in chosen && (
        <div role="alert" className="flex flex-col gap-2 break-words rounded-2xl bg-warnbg p-3.5">
          <span className="flex items-center gap-2 font-bold text-warn">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none">
              <path d="M12 4l9 16H3z" />
              <path d="M12 10v4M12 17h.01" />
            </svg>
            <span className="min-w-0 break-words">{chosen.fileName} tiene {plural(chosen.errors.length, 'error', 'errores')}</span>
          </span>
          {chosen.errors.map((error, i) => (
            <span key={i} className="text-sm text-warn/90">{error.message}</span>
          ))}
          <span className="text-[13px] text-warn/70">Corregí el archivo y volvé a elegirlo. No se guardó nada.</span>
        </div>
      )}

      {chosen && 'draft' in chosen && (
        <Preview
          chosen={chosen}
          name={name}
          onName={setName}
          weeksText={weeksText}
          onWeeks={setWeeksText}
          weeksInvalid={parsedWeeks.invalid === true}
          canSave={!blocked && !saving && name.trim() !== '' && !parsedWeeks.invalid}
          onSave={() => save(chosen.draft, parsedWeeks.weeks)}
          onDiscard={() => setChosen(undefined)}
        />
      )}
    </section>
  )
}

function Preview(props: {
  chosen: { fileName: string; draft: RoutineDraft; warnings: string[] }
  name: string; onName: (v: string) => void
  weeksText: string; onWeeks: (v: string) => void; weeksInvalid: boolean
  canSave: boolean; onSave: () => void; onDiscard: () => void
}) {
  const { draft, warnings } = props.chosen
  const blocksOf = (items: Array<{ block: string }>) => new Set(items.map((i) => i.block)).size
  const totalBlocks = draft.days.reduce((sum, d) => sum + blocksOf(d.items), 0)
  const totalItems = draft.days.reduce((sum, d) => sum + d.items.length, 0)

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4">
      <div className="flex flex-col gap-0.5">
        <span className="font-display text-[13px] font-semibold uppercase tracking-[0.08em] text-accent">Vista previa</span>
        <span className="text-lg font-bold">
          {plural(draft.days.length, 'día', 'días')} · {plural(totalBlocks, 'bloque', 'bloques')} · {plural(totalItems, 'ejercicio', 'ejercicios')}
        </span>
      </div>

      <ul className="flex flex-col text-sm">
        {draft.days.map((day, i) => (
          <li key={i} className={`flex justify-between gap-3 py-1.5 ${i > 0 ? 'border-t border-line' : ''}`}>
            <span className="min-w-0 break-words font-semibold">{day.title ? `${day.name} · ${day.title}` : day.name}</span>
            <span className="shrink-0 text-muted">{plural(day.items.length, 'ejercicio', 'ejercicios')}</span>
          </li>
        ))}
      </ul>

      {warnings.map((warning) => (
        <p key={warning} className="m-0 break-words text-[13px] text-muted">{warning}</p>
      ))}

      <label className="flex flex-col gap-1.5 text-[15px] font-semibold">
        Nombre de la rutina
        <input
          value={props.name}
          onChange={(e) => props.onName(e.target.value)}
          className="h-12 rounded-xl border border-line bg-ground px-3 text-base font-normal text-fg"
        />
      </label>

      <label className="flex flex-col gap-1.5 text-[15px] font-semibold">
        Duración en semanas (opcional)
        <input
          value={props.weeksText}
          onChange={(e) => props.onWeeks(e.target.value)}
          inputMode="numeric"
          placeholder="Sin duración"
          aria-invalid={props.weeksInvalid}
          className="h-12 rounded-xl border border-line bg-ground px-3 text-base font-normal text-fg"
        />
      </label>
      {props.weeksInvalid && <p className="m-0 text-sm text-warn">{DURATION_ERROR}</p>}

      <p className="m-0 text-[13px] text-muted">Al guardarla queda en uso.</p>
      <div className="flex flex-col gap-2">
        <button
          type="button"
          disabled={!props.canSave}
          onClick={props.onSave}
          className="h-14 rounded-xl bg-accent text-[17px] font-bold text-onaccent disabled:opacity-40"
        >
          Guardar rutina
        </button>
        <button type="button" onClick={props.onDiscard} className="h-12 font-semibold text-soft">
          Descartar
        </button>
      </div>
    </div>
  )
}
