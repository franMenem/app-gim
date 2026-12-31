import { useMemo, useState } from 'react'
import { ImportPanel } from '../../components/ImportPanel'
import { ListCard, ListRow } from '../../components/ListCard'
import { OpenSessionNote } from '../../components/OpenSessionNote'
import { ScreenHeader } from '../../components/ScreenHeader'
import { useOpenSession } from '../../data/hooks'
import { CSV_COLUMNS } from '../../domain/csv/columns'
import { shareOrDownload } from '../../lib/share'
import exampleCsv from '../../assets/example-routine.csv?raw'

const BLOCKED_NOTE_ID = 'session-block'

export function AddRoutine() {
  const open = useOpenSession()

  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-7 px-5 pb-10 pt-6">
      <ScreenHeader title="Agregar rutina" back="/rutinas" backLabel="Volver a Mis rutinas" />
      {open && <OpenSessionNote dayId={open.dayId} id={BLOCKED_NOTE_ID} />}
      {/* while the open session is loading (`undefined`), it is not possible either */}
      <ImportPanel blocked={open !== null} blockedNoteId={open ? BLOCKED_NOTE_ID : undefined} />
      <FormatHelp />
    </main>
  )
}

const EXAMPLE_FILE_NAME = 'ejemplo-rutina.csv'

function FormatHelp() {
  const [shown, setShown] = useState(false)
  const [exampleStatus, setExampleStatus] = useState<string>()
  // The example already comes inside the app (without requesting it over the network) and the file is built before the
  // tap.
  const exampleFile = useMemo(() => new File([exampleCsv], EXAMPLE_FILE_NAME, { type: 'text/csv' }), [])

  function downloadExample() {
    setExampleStatus(undefined)
    shareOrDownload(exampleFile).then(
      (outcome) => { if (outcome === 'downloaded') setExampleStatus(`Se descargó ${EXAMPLE_FILE_NAME}`) },
      () => setExampleStatus('No se pudo bajar el ejemplo. Probá de nuevo.'),
    )
  }

  return (
    <section aria-labelledby="format-title" className="flex flex-col gap-2.5">
      <h2 id="format-title" className="m-0 font-display text-[15px] font-semibold uppercase tracking-[0.09em] text-muted">¿No tenés el archivo?</h2>
      <ListCard>
        <ListRow label="Bajar un ejemplo" detail="Lo abrís, lo cambiás y lo subís" chevron onClick={downloadExample}>
          {exampleStatus && <p role="status" className="m-0 text-sm text-muted">{exampleStatus}</p>}
        </ListRow>
        <ListRow
          label="Cómo se arma el archivo"
          detail={`Las ${CSV_COLUMNS.length} columnas, explicadas`}
          chevron
          expanded={shown}
          onClick={() => setShown((v) => !v)}
        >
          {shown && (
            <ul className="m-0 flex list-none flex-col divide-y divide-line p-0 text-sm">
              {CSV_COLUMNS.map((column) => (
                <li key={column.name} className="flex flex-col gap-0.5 py-2">
                  <span className="flex items-baseline justify-between gap-3">
                    <code className="font-mono text-accent">{column.name}</code>
                    <span className="text-[13px] text-muted">{column.required ? 'obligatorio' : 'opcional'}</span>
                  </span>
                  <span className="text-soft">{column.description}</span>
                </li>
              ))}
            </ul>
          )}
        </ListRow>
      </ListCard>
    </section>
  )
}
