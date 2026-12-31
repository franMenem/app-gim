import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { OpenSessionNote } from '../../components/OpenSessionNote'
import { RenameSheet } from '../../components/RenameSheet'
import { useRepos } from '../../data/ReposProvider'
import type { ItemEdit, RenameQuestion } from '../../data/repositories'
import { useActiveTree, useOpenSession } from '../../data/hooks'
import { groupOptions, regroup, REST_PRESETS, type GroupChoice, type Regroup } from '../../domain/editing'
import { stepsNotice } from '../../domain/load'
import { MAX, middleCut } from '../../domain/optionLabels'
import type { Alternative, RoutineDay, RoutineItem } from '../../domain/types'

const MAX_SETS = 99
/** Value of `:itemId` when the editor is opened to add an exercise; nothing is saved until "Guardar cambios". */
const NEW_ITEM = 'nuevo'

/** "20 s", "90 s", "2 min": the quick buttons use seconds up to 90 and minutes from 2. */
const presetLabel = (seconds: number) => (seconds < 120 ? `${seconds} s` : `${seconds / 60} min`)

const labelClass = 'text-sm font-semibold text-soft'
const inputClass = 'box-border h-12 w-full rounded-xl border border-line bg-surface px-3.5 text-base text-fg aria-[invalid=true]:border-warn'
const errorClass = 'm-0 text-sm text-warn'

type RestMode = 'none' | 'other' | number
type Errors = { name?: string; reps?: string; rest?: string }
type Pending = { fields: RoutineItem; edit: ItemEdit; toPosition?: number }

function Page({ children }: { children: ReactNode }) {
  return <main className="mx-auto flex max-w-[480px] flex-col gap-4 px-4 pb-24 pt-6">{children}</main>
}

export function EditItem() {
  const { itemId } = useParams()
  const [search] = useSearchParams()
  const tree = useActiveTree()
  const open = useOpenSession()

  if (tree === undefined || open === undefined) {
    return <Page><p aria-busy="true" className="m-0 text-muted">Cargando…</p></Page>
  }
  if (open !== null) {
    return (
      <Page>
        <h1 className="m-0 font-display text-3xl font-bold leading-[1.05]">Editar ejercicio</h1>
        <OpenSessionNote dayId={open.dayId} />
        <Link to="/rutina" className="flex h-12 items-center justify-center font-semibold text-soft">Volver a la rutina</Link>
      </Page>
    )
  }

  if (itemId === NEW_ITEM) {
    const newDay = tree?.days.find((d) => d.id === search.get('dia'))
    if (!newDay) {
      return (
        <Page>
          <h1 className="m-0 font-display text-3xl font-bold leading-[1.05]">No encontramos ese día</h1>
          <p className="m-0 text-muted">Puede que ya no esté en la rutina.</p>
          <Link to="/rutina" className="flex h-14 items-center justify-center rounded-xl bg-accent text-lg font-bold text-onaccent">Volver a la rutina</Link>
        </Page>
      )
    }
    return <EditForm key={`nuevo-${newDay.id}`} item={blankItem(newDay)} day={newDay} isNew />
  }

  const day = tree?.days.find((d) => d.items.some((i) => i.id === itemId))
  const item = day?.items.find((i) => i.id === itemId)
  if (!day || !item) {
    return (
      <Page>
        <h1 className="m-0 font-display text-3xl font-bold leading-[1.05]">No encontramos ese ejercicio</h1>
        <p className="m-0 text-muted">Puede que ya lo hayas quitado de la rutina.</p>
        <Link to="/rutina" className="flex h-14 items-center justify-center rounded-xl bg-accent text-lg font-bold text-onaccent">Volver a la rutina</Link>
      </Page>
    )
  }
  return <EditForm key={item.id} item={item} day={day} />
}

/**
 * Blank exercise for "new" mode: it goes at the end of the day, in the last block. It does not exist in the database
 * yet.
 */
function blankItem(day: RoutineDay & { items: RoutineItem[] }): RoutineItem {
  const last = day.items.reduce<RoutineItem | undefined>((max, i) => (!max || i.position > max.position ? i : max), undefined)
  const stamp = new Date().toISOString()
  return {
    id: NEW_ITEM, dayId: day.id, position: day.items.length, block: last?.block ?? 'Ejercicios', name: '', sets: 3, reps: '10',
    alternatives: [], createdAt: stamp, updatedAt: stamp,
  }
}

function initialRest(restSeconds: number | undefined): { mode: RestMode; text: string } {
  if (restSeconds === undefined) return { mode: 'none', text: '' }
  return REST_PRESETS.includes(restSeconds) ? { mode: restSeconds, text: '' } : { mode: 'other', text: String(restSeconds) }
}

/** Help text about what this exercise's rest means within its group. */
function restHelp(item: RoutineItem, dayItems: RoutineItem[]): string | undefined {
  if (!item.groupKey) return undefined
  const sorted = [...dayItems].sort((a, b) => a.position - b.position)
  const members = sorted.filter((i) => i.groupKey === item.groupKey && i.block === item.block)
  const index = members.findIndex((m) => m.id === item.id)
  if (members.length < 2 || index === -1) return undefined
  const kind = members.length === 2 ? 'del par' : 'de la superserie'
  if (index === 0) return `Es el primero ${kind}: este descanso es el paso al ${members[1].name}.`
  if (index === members.length - 1) return `Es el último ${kind}: este descanso es el de la vuelta.`
  return undefined
}

function EditForm({ item, day, isNew = false }: { item: RoutineItem; day: RoutineDay & { items: RoutineItem[] }; isNew?: boolean }) {
  const { routines } = useRepos()
  const navigate = useNavigate()
  const saving = useRef(false)
  /** What the editor was opened with: whatever is not touched stays as it is stored at the moment of saving. */
  const [openedWith] = useState(() => ({ name: item.name, alternatives: item.alternatives }))
  /** The rename question, with what was going to be saved. */
  const [renaming, setRenaming] = useState<{ question: RenameQuestion; pending: Pending }>()

  const [name, setName] = useState(item.name)
  const [sets, setSets] = useState(item.sets)
  const [reps, setReps] = useState(item.reps)
  const [tempo, setTempo] = useState(item.tempo ?? '')
  const [group, setGroup] = useState(item.groupKey ? `group:${item.groupKey}` : 'loose')
  const [targetLoad, setTargetLoad] = useState(item.targetLoad ?? '')
  const [rest, setRest] = useState(() => initialRest(item.restSeconds))
  const [notes, setNotes] = useState(item.notes ?? '')
  const [alternatives, setAlternatives] = useState<Alternative[]>(item.alternatives)
  const [draft, setDraft] = useState<{ name: string; note: string; error?: string }>()
  const [errors, setErrors] = useState<Errors>({})
  const [saveFailed, setSaveFailed] = useState(false)
  const [confirmingRemoval, setConfirmingRemoval] = useState(false)

  // in new mode the exercise is not yet among those of the day: it is added at the end to reason about the groups
  const dayItems = isNew ? [...day.items, item] : day.items
  const options = groupOptions(dayItems, item.id)
  // a group that the exercise already has but that no longer exists in the day cannot be left without an option
  if (!options.some((o) => o.value === group)) {
    const label = `Grupo ${group.slice('group:'.length)}`
    options.unshift({ value: group, label, short: middleCut(label, MAX) })
  }
  const chosen = options.find((o) => o.value === group)!
  // at 320 px not even a `MAX`-character one fits: a group's text always goes in full below
  const showsFull = group.startsWith('group:')

  function clearError(field: keyof Errors) {
    setErrors((prev) => ({ ...prev, [field]: undefined }))
  }

  function chooseRest(mode: RestMode) {
    clearError('rest')
    setRest((prev) => (prev.mode === mode ? { mode: 'none', text: prev.text } : { ...prev, mode }))
  }

  function addAlternative() {
    if (!draft) return
    const altName = draft.name.trim()
    const note = draft.note.trim()
    if (!altName) return setDraft({ ...draft, error: 'Poné el nombre de la alternativa' })
    if (altName.includes('|') || altName.includes('::') || note.includes('|')) {
      return setDraft({ ...draft, error: 'El nombre no puede llevar "|" ni "::"' })
    }
    setAlternatives((prev) => [...prev, note ? { name: altName, note } : { name: altName }])
    setDraft(undefined)
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (saving.current) return
    const found: Errors = {}
    if (!name.trim()) found.name = 'Poné un nombre'
    else if (name !== openedWith.name && (name.includes('|') || name.includes('::'))) found.name = 'El nombre no puede llevar "|" ni "::"'
    if (!reps.trim()) found.reps = 'Poné las repeticiones'
    let restSeconds: number | undefined
    if (rest.mode === 'other') {
      const text = rest.text.trim()
      if (text !== '' && !/^\d+$/.test(text)) found.rest = 'Poné los segundos como un número entero'
      else if (text !== '') restSeconds = Number(text)
    } else if (rest.mode !== 'none') restSeconds = rest.mode
    setErrors(found)
    if (Object.keys(found).length > 0) return

    saving.current = true
    setSaveFailed(false)
    try {
      const choice: GroupChoice = group === 'loose' ? { kind: 'loose' } : group === 'new' ? { kind: 'new' } : { kind: 'group', key: group.slice('group:'.length) }
      const unchanged = group === (item.groupKey ? `group:${item.groupKey}` : 'loose')
      const placement: Regroup = unchanged ? { groupKey: item.groupKey, block: item.block } : regroup(dayItems, item.id, choice)

      const { tempo: _t, targetLoad: _l, restSeconds: _r, groupKey: _g, notes: _n, ...base } = item
      const fields = {
        ...base,
        name: name.trim(),
        sets,
        reps: reps.trim(),
        block: placement.block,
        alternatives,
        ...(tempo.trim() ? { tempo: tempo.trim() } : {}),
        ...(targetLoad.trim() ? { targetLoad: targetLoad.trim() } : {}),
        ...(restSeconds !== undefined ? { restSeconds } : {}),
        ...(placement.groupKey ? { groupKey: placement.groupKey } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      }
      if (isNew) {
        const { id: _id, dayId: _day, position: _position, createdAt: _c, updatedAt: _u, ...draft } = fields
        await routines.addItem(day.id, draft, placement.toPosition ?? day.items.length)
        navigate('/rutina', { replace: true })
      } else {
        await write({
          fields,
          toPosition: placement.toPosition,
          edit: {
            ...(name !== openedWith.name ? { name: { openedWith: openedWith.name } } : {}),
            keepAlternatives: alternatives === openedWith.alternatives,
          },
        })
      }
    } catch {
      setSaveFailed(true)
    } finally {
      saving.current = false
    }
  }

  /** Saves an exercise that already exists, or opens the question if it was renamed. */
  async function write(pending: Pending, same?: NonNullable<NonNullable<ItemEdit['name']>['answer']>): Promise<void> {
    const { fields, edit, toPosition } = pending
    const result = await routines.updateItem(fields, same && edit.name ? { ...edit, name: { ...edit.name, answer: same } } : edit)
    // what was answered is no longer valid: what has to be asked is checked again
    if (result.status === 'changed') return write(pending)
    if (result.status === 'question') return setRenaming({ question: result.question, pending })
    setRenaming(undefined)
    if (toPosition !== undefined) await routines.moveItem(item.id, toPosition)
    navigate('/rutina', { replace: true })
  }

  async function answer(same: boolean) {
    if (saving.current || !renaming) return
    saving.current = true
    try {
      await write(renaming.pending, { kind: renaming.question.kind, same, current: renaming.question.current })
    } catch {
      setRenaming(undefined)
      setSaveFailed(true)
    } finally {
      saving.current = false
    }
  }

  async function remove() {
    try {
      await routines.removeItem(item.id)
      navigate('/rutina', { replace: true })
    } catch {
      setConfirmingRemoval(false)
      setSaveFailed(true)
    }
  }

  const loadNotices = stepsNotice(targetLoad, sets)
  const help = rest.mode === 'none' || (rest.mode === 'other' && rest.text.trim() === '') ? 'Sin cronómetro' : restHelp(item, dayItems)

  return (
    <form onSubmit={save} noValidate className="mx-auto flex min-h-dvh max-w-[480px] flex-col">
      <header className="flex items-center gap-2.5 border-b border-line bg-bar p-4">
        <Link
          to="/rutina"
          replace
          aria-label="Volver sin guardar"
          className="flex h-11 w-11 flex-none items-center justify-center rounded-xl text-fg"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </Link>
        <div className="flex min-w-0 flex-1 flex-col">
          <h1 className="m-0 font-display text-2xl font-bold leading-[1.1]">{isNew ? 'Nuevo ejercicio' : 'Editar ejercicio'}</h1>
          <span className="truncate text-sm text-muted">{day.name} · {item.block}</span>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-4 p-4 pb-8">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="ed-name" className={labelClass}>Nombre</label>
          <input
            id="ed-name"
            value={name}
            placeholder={isNew ? 'Nombre del ejercicio' : undefined}
            onChange={(e) => { setName(e.target.value); clearError('name') }}
            aria-invalid={errors.name !== undefined}
            aria-describedby={errors.name ? 'ed-name-error' : undefined}
            className={inputClass}
          />
          {errors.name && <p id="ed-name-error" className={errorClass}>{errors.name}</p>}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <span id="ed-series" className={labelClass}>Series</span>
            <div role="group" aria-labelledby="ed-series" className="flex h-12 items-center rounded-xl border border-line bg-surface">
              <button
                type="button"
                aria-label="Una serie menos"
                disabled={sets <= 1}
                onClick={() => setSets((n) => Math.max(1, n - 1))}
                className="flex h-[46px] w-12 items-center justify-center disabled:opacity-40"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14" /></svg>
              </button>
              <span aria-live="polite" className="flex-1 text-center font-display text-[22px] font-bold tabular-nums">{sets}</span>
              <button
                type="button"
                aria-label="Una serie más"
                disabled={sets >= MAX_SETS}
                onClick={() => setSets((n) => Math.min(MAX_SETS, n + 1))}
                className="flex h-[46px] w-12 items-center justify-center disabled:opacity-40"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
              </button>
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="ed-reps" className={labelClass}>Repeticiones</label>
            <input
              id="ed-reps"
              value={reps}
              onChange={(e) => { setReps(e.target.value); clearError('reps') }}
              aria-invalid={errors.reps !== undefined}
              aria-describedby={errors.reps ? 'ed-reps-error' : undefined}
              className={inputClass}
            />
          </div>
          {errors.reps && <p id="ed-reps-error" className={`${errorClass} col-span-2 -mt-2`}>{errors.reps}</p>}
          <div className="col-span-2 flex flex-col gap-1.5">
            <label htmlFor="ed-tempo" className={labelClass}>Tempo</label>
            <input id="ed-tempo" value={tempo} onChange={(e) => setTempo(e.target.value)} className={inputClass} />
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor="ed-group" className={labelClass}>Superserie</label>
          <div className="relative">
            {/* in WebKit a long text sticks out of the select and widens the page; clipping the select itself does not
                affect the focus ring */}
            <select
              id="ed-group"
              value={group}
              onChange={(e) => setGroup(e.target.value)}
              aria-describedby={showsFull ? 'ed-group-full' : undefined}
              className={`${inputClass} appearance-none overflow-hidden pr-11`}
            >
              {options.map((o) => <option key={o.value} value={o.value}>{o.short}</option>)}
            </select>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-muted"><path d="M6 9l6 6 6-6" /></svg>
          </div>
          {showsFull && <p id="ed-group-full" className="m-0 text-sm [overflow-wrap:anywhere]">{chosen.label}</p>}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="ed-load" className={labelClass}>Carga objetivo</label>
          <input
            id="ed-load"
            value={targetLoad}
            onChange={(e) => setTargetLoad(e.target.value)}
            aria-describedby={loadNotices.length ? 'ed-load-help ed-load-warnings' : 'ed-load-help'}
            className={inputClass}
          />
          <span id="ed-load-help" className="text-[13px] text-muted">Puede ser un porcentaje de tu RM: 75%, 70/75/80% (uno por serie) o Sem 1-2: 70% · Sem 3-4: 75%. La semana se elige en Rutina.</span>
          {/* always mounted so that notices get announced; when empty, the margin takes away its space */}
          <div id="ed-load-warnings" aria-live="polite" className="flex flex-col gap-1 empty:-mt-1.5">
            {loadNotices.map((notice) => <p key={notice} className="m-0 text-[13px] font-semibold text-warn">{notice}</p>)}
          </div>
        </div>

        <div role="group" aria-labelledby="ed-rest" className="flex flex-col gap-2">
          <span id="ed-rest" className={labelClass}>Descanso después de este ejercicio</span>
          <div className="flex flex-wrap gap-2">
            {[...REST_PRESETS, 'other' as const].map((mode) => {
              const pressed = rest.mode === mode
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={pressed}
                  onClick={() => chooseRest(mode)}
                  className={`h-11 rounded-full px-3.5 font-semibold ${pressed ? 'bg-accent font-bold text-onaccent' : 'border border-line'}`}
                >
                  {mode === 'other' ? 'Otro' : presetLabel(mode)}
                </button>
              )
            })}
          </div>
          {rest.mode === 'other' && (
            <input
              aria-label="Descanso en segundos"
              inputMode="numeric"
              placeholder="Segundos"
              value={rest.text}
              onChange={(e) => { setRest({ mode: 'other', text: e.target.value }); clearError('rest') }}
              aria-invalid={errors.rest !== undefined}
              className={inputClass}
            />
          )}
          {errors.rest && <p className={errorClass}>{errors.rest}</p>}
          {help && <span className="text-[13px] text-muted">{help}</span>}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="ed-note" className={labelClass}>Nota técnica</label>
          <textarea
            id="ed-note"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="box-border w-full resize-none rounded-xl border border-line bg-surface px-3.5 py-3 text-base text-fg"
          />
        </div>

        <section aria-labelledby="ed-alternatives" className="flex flex-col gap-2">
          <h2 id="ed-alternatives" className={`m-0 ${labelClass}`}>Alternativas</h2>
          <ul className="m-0 flex list-none flex-col rounded-xl border border-line bg-surface p-0">
            {alternatives.map((alt, index) => (
              <li key={`${alt.name}-${index}`} className="flex min-h-[52px] items-center gap-2 border-b border-line py-1.5 pl-3.5 pr-1">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span>{alt.name}</span>
                  {alt.note && <span className="text-[13px] text-muted">{alt.note}</span>}
                </span>
                <button
                  type="button"
                  aria-label={`Quitar ${alt.name}`}
                  onClick={() => setAlternatives((prev) => prev.filter((_, i) => i !== index))}
                  className="flex h-11 w-11 flex-none items-center justify-center text-muted"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              </li>
            ))}
            <li className="flex flex-col">
              {draft ? (
                <div className="flex flex-col gap-2 p-3">
                  <input
                    aria-label="Nombre de la alternativa"
                    placeholder="Nombre"
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value, error: undefined })}
                    aria-invalid={draft.error !== undefined}
                    className={inputClass}
                  />
                  <input
                    aria-label="Nota de la alternativa (opcional)"
                    placeholder="Nota (opcional), por ejemplo cuándo usarla"
                    value={draft.note}
                    onChange={(e) => setDraft({ ...draft, note: e.target.value, error: undefined })}
                    className={inputClass}
                  />
                  {draft.error && <p role="alert" className={errorClass}>{draft.error}</p>}
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => setDraft(undefined)} className="h-12 rounded-xl border border-line font-semibold">Cancelar</button>
                    <button type="button" onClick={addAlternative} className="h-12 rounded-xl bg-accent font-bold text-onaccent">Agregar</button>
                  </div>
                </div>
              ) : (
                <button type="button" onClick={() => setDraft({ name: '', note: '' })} className="flex min-h-[52px] items-center gap-2 px-3.5 font-semibold text-accent">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
                  Agregar alternativa
                </button>
              )}
            </li>
          </ul>
        </section>

        {isNew ? null : confirmingRemoval ? (
          <div role="alertdialog" aria-label="Confirmar que se quita el ejercicio" className="flex flex-col gap-3 rounded-2xl bg-warnbg p-4">
            <p className="m-0 font-semibold text-warn">¿Quitar "{item.name}" de la rutina?</p>
            <p className="m-0 text-sm text-warn/80">Las series que ya registraste con este ejercicio se conservan en el historial.</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setConfirmingRemoval(false)} className="h-12 rounded-xl border border-line font-semibold text-fg">No, dejarlo</button>
              <button type="button" onClick={() => void remove()} className="h-12 rounded-xl bg-warn font-bold text-ground">Sí, quitar</button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirmingRemoval(true)} className="h-12 font-semibold text-warn">
            Quitar este ejercicio de la rutina
          </button>
        )}
      </div>

      <div className="sticky bottom-0 flex flex-col gap-2 border-t border-line bg-bar px-4 pb-5 pt-3">
        {saveFailed && <p role="alert" className="m-0 text-sm font-semibold text-warn">No se pudo guardar. Probá de nuevo.</p>}
        <button type="submit" className="flex h-14 items-center justify-center rounded-xl bg-accent text-[17px] font-bold text-onaccent">
          Guardar cambios
        </button>
      </div>
      {renaming && (
        <RenameSheet
          // a new question starts from scratch: the tap that answered the previous one does not answer this one
          key={renaming.question.kind}
          question={renaming.question}
          routineId={day.routineId}
          onAnswer={(same) => void answer(same)}
          onClose={() => setRenaming(undefined)}
        />
      )}
    </form>
  )
}
