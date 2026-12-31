import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { DietPending } from '../../components/food/DietPending'
import { FoodPage } from '../../components/food/FoodPage'
import { NotFetchedNotice } from '../../components/NotFetchedNotice'
import { ScreenHeader } from '../../components/ScreenHeader'
import { useDietNote, useDietSync } from '../../data/dietHooks'
import { useRepos } from '../../data/ReposProvider'
import { NOTES_MAX } from '../../domain/food/diet'
import { stepsBack } from '../foodPaths'
import { useDietAction } from '../useDietAction'
import { useDraft } from '../useDraft'

/** The guidelines: free text that the app shows and does not interpret. */
export function DietNotes() {
  const { state } = useLocation()
  const note = useDietNote()
  const sync = useDietSync()
  const [editing, setEditing] = useState(false)
  const pending = note === undefined || !sync || sync === 'waiting'
  const header = <ScreenHeader title="Pautas" back="/comida" backLabel="Volver" pop={stepsBack(state) > 0} />

  if (pending) return <FoodPage>{header}<DietPending loading={note === undefined || !sync} /></FoodPage>
  return (
    <FoodPage>
      {header}
      {sync === 'failed' && <NotFetchedNotice />}
      {editing ? (
        <Editor stored={note?.text ?? ''} onDone={() => setEditing(false)} />
      ) : (
        <>
          {note?.text ? <p className="m-0 whitespace-pre-wrap break-words">{note.text}</p> : <p className="m-0 text-muted">Escribí o pegá las pautas de tu dieta.</p>}
          <button type="button" onClick={() => setEditing(true)} className="mt-auto flex h-12 items-center justify-center rounded-xl border border-line bg-surface font-semibold text-accent">
            Editar
          </button>
        </>
      )}
    </FoodPage>
  )
}

function Editor({ stored, onDone }: { stored: string; onDone(): void }) {
  const { diet } = useRepos()
  const { failure, run } = useDietAction()
  const field = useDraft(stored, async (text) => {
    if (!(await run(() => diet.setNote(text)))) throw new Error('sin guardar')
  })
  return (
    <>
      <textarea
        aria-label="Pautas"
        autoFocus
        value={field.value}
        maxLength={NOTES_MAX}
        onChange={(e) => field.change(e.target.value)}
        // if it could not be saved, the field stays open with what was typed and the notice
        onBlur={() => void field.commit().then((saved) => saved && onDone())}
        className="box-border min-h-[50dvh] w-full flex-1 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[17px] text-fg focus:border-accent"
      />
      {failure && <p role="alert" className="m-0 text-sm font-semibold text-warn">{failure}</p>}
    </>
  )
}
