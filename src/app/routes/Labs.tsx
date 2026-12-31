/** "Análisis": the list by date, the unfinished entry and deleting them all. */
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { box, warnBox } from '../../components/accountStyles'
import { DraftCard } from '../../components/labs/DraftCard'
import { draftPath } from '../../components/labs/draft'
import { setPicked, usePdfPicker } from '../../components/labs/pdfPicker'
import { PRIVACY, REJECTED } from '../../components/labs/texts'
import { ListCard } from '../../components/ListCard'
import { ScreenHeader } from '../../components/ScreenHeader'
import { cancelButton, primaryButton, secondButton, Sheet } from '../../components/Sheet'
import { useAccount } from '../../data/CloudProvider'
import { useBlockedLabReports, useCloudStatus, useLabDraft, useLabReports } from '../../data/hooks'
import { LabRemoveAllError } from '../../data/labs/errors'
import { useRepos } from '../../data/ReposProvider'
import { formatDay } from '../../domain/labs/format'
import { summarize } from '../../domain/labs/status'
import type { LabReport } from '../../domain/labs/types'
import { plural } from '../../lib/format'
import { DOUBLE_TAP_MS } from '../../lib/touch'

export function Labs() {
  const { labs } = useRepos()
  const navigate = useNavigate()
  const reports = useLabReports()
  const pending = useLabDraft()
  const rejected = useBlockedLabReports()
  const draft = pending && pending.report !== 'gone' ? pending.draft : undefined
  const openPdf = () => navigate('/analisis/pdf', { state: { fromList: true } })
  const picker = usePdfPicker((file) => {
    setPicked(file)
    openPdf()
  })

  return (
    <main className="mx-auto flex min-h-dvh max-w-[480px] flex-col gap-5 px-5 pb-10 pt-6">
      <ScreenHeader title="Análisis" back="/cuenta" backLabel="Volver a Cuenta" pop={false} />
      {reports && pending !== undefined && (
        <>
          {draft && <DraftCard draft={draft} onResume={() => navigate(draftPath(draft))} onDiscard={() => void labs.discardDraft()} />}
          {reports.length === 0 ? (
            <p className="m-0 text-soft">Todavía no cargaste ningún análisis.</p>
          ) : (
            <ListCard>
              {reports.map((report) => <Row key={report.id} report={report} rejected={!!rejected?.has(report.id)} />)}
            </ListCard>
          )}
          <div className="flex flex-col gap-2">
            {/* with an unfinished entry you first choose what to do with it, and only then the file */}
            <button type="button" onClick={draft ? openPdf : picker.open} className={primaryButton}>Cargar desde un PDF</button>
            <button type="button" onClick={() => navigate('/analisis/nuevo', { state: { fresh: !!draft } })} className={secondButton}>Cargar a mano</button>
            {picker.input}
          </div>
          <div className={`flex flex-col gap-2 ${reports.length > 0 ? 'mt-auto pt-6' : ''}`}>
            {reports.length > 0 && <RemoveAll count={reports.length} hasDraft={!!draft} />}
            <p className="m-0 text-sm text-muted">{PRIVACY}</p>
          </div>
        </>
      )}
    </main>
  )
}

function Row({ report, rejected }: { report: LabReport; rejected: boolean }) {
  const { outside, compare, noRef, hasAlert } = summarize(report.results)
  const counts = [`${outside} fuera de rango`, `${compare} para comparar`, ...(noRef ? [`${noRef} sin referencia`] : [])]
  return (
    <li>
      <Link to={`/analisis/${report.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 text-fg">
        <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5 [overflow-wrap:anywhere]">
          <span className="font-semibold">{[formatDay(report.day), report.lab].filter(Boolean).join(' · ')}</span>
          <span className="text-sm text-muted">{counts.join(' · ')}</span>
          {hasAlert && <span className="rounded-full border border-powerline bg-powerbg px-2.5 py-0.5 text-sm font-bold text-power">Aviso del laboratorio</span>}
          {rejected && <span className="text-sm font-semibold text-warn">{REJECTED}</span>}
        </span>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none text-muted">
          <path d="M9 5l7 7-7 7" />
        </svg>
      </Link>
    </li>
  )
}

/** `navigator.onLine` only guarantees the "no": with a doubtful signal the sync decides. */
function useOnline() {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  return online
}

function RemoveAll({ count, hasDraft }: { count: number; hasDraft: boolean }) {
  const { labs } = useRepos()
  const { syncNow } = useAccount()
  const online = useOnline()
  const status = useCloudStatus()
  const [asking, setAsking] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [error, setError] = useState<string>()
  const askedAt = useRef(0)
  const busy = useRef(false)

  async function remove() {
    if (busy.current || Date.now() - askedAt.current < DOUBLE_TAP_MS) return
    busy.current = true
    setRemoving(true)
    try {
      await labs.removeAll(syncNow)
    } catch (failure) {
      setError(failure instanceof LabRemoveAllError ? failure.message : 'No se pudo borrar. Probá de nuevo.')
    }
    busy.current = false
    setRemoving(false)
    setAsking(false)
  }

  if (!online || status?.problem === 'offline') {
    return <p className={box + ' m-0 text-sm text-soft'}>Para borrar todos tus análisis hace falta señal.</p>
  }

  return (
    <>
      {error && <p role="alert" className={warnBox}>{error}</p>}
      <button
        type="button"
        onClick={() => { setError(undefined); askedAt.current = Date.now(); setAsking(true) }}
        className="min-h-11 text-sm font-semibold text-warn"
      >
        Borrar todos mis análisis
      </button>
      {asking && (
        <Sheet
          label="¿Borrar todos tus análisis?"
          title="¿Borrar todos tus análisis?"
          onClose={() => { if (!busy.current) setAsking(false) }}
          footer={
            <>
              <button type="button" disabled={removing} onClick={() => void remove()} className="flex min-h-14 flex-none items-center justify-center rounded-xl bg-warn px-3 text-[17px] font-bold text-onaccent disabled:opacity-40">
                {removing ? 'Borrando…' : 'Borrar todos'}
              </button>
              <button type="button" disabled={removing} onClick={() => setAsking(false)} className={cancelButton}>Cancelar</button>
            </>
          }
        >
          <p className="m-0">
            {`Se ${count === 1 ? 'borra' : 'borran'} ${plural(count, 'análisis', 'análisis')}${hasDraft ? ' y la carga sin terminar' : ''} de este teléfono, de tu cuenta y de tus otros dispositivos cuando se conecten. No se puede deshacer.`}
          </p>
          <p className="m-0 text-sm text-muted">
            No llega a los respaldos que hayas descargado ni a los análisis que otro teléfono cargó y todavía no subió. Las copias de seguridad de la base pueden conservarlos un tiempo.
          </p>
        </Sheet>
      )}
    </>
  )
}
