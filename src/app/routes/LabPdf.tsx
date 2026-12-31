/** Read a lab report from a PDF: what happens between choosing the file and the full entry form. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { box } from '../../components/accountStyles'
import { DraftCard } from '../../components/labs/DraftCard'
import { draftPath } from '../../components/labs/draft'
import { clearPicked, peekPicked, usePdfPicker } from '../../components/labs/pdfPicker'
import { ScreenHeader } from '../../components/ScreenHeader'
import { cancelButton, primaryButton, secondButton } from '../../components/Sheet'
import { useOpenSession, useToday } from '../../data/hooks'
import type { LabDraft } from '../../data/repositories'
import { useRepos } from '../../data/ReposProvider'
import { formatDayWords } from '../../domain/labs/format'
import { draftFromPdf, readPdfReport, type PdfReading, type SexChoice } from '../../domain/labs/pdf'
import { PdfTextError, readPdfText, type PdfTextErrorCode } from '../../lib/pdfText'
import { applyUpdate, findUpdate, useUpdateState } from '../../lib/pwa'
import { DOUBLE_TAP_MS } from '../../lib/touch'

type Failure = { message: string; offer?: 'update' | 'reload' }
type Phase =
  | { name: 'loading' }
  | { name: 'draft'; draft: LabDraft }
  | { name: 'idle' }
  | { name: 'reading' }
  | { name: 'sex'; reading: PdfReading }
  | { name: 'duplicate'; draft: LabDraft }
  | { name: 'error'; failure: Failure }

const UNKNOWN = 'No reconozco este informe, así que no cargué nada. Podés cargarlo a mano.'
const SCANNED = 'Este PDF es una imagen y la app no la puede leer. Podés cargarlo a mano.'
const OFFLINE = 'Para leer un PDF necesitás señal.'
const notOpened = (reason: string) => `No se pudo abrir este archivo. ${reason}`

const MESSAGES: Record<Exclude<PdfTextErrorCode, 'cancelled' | 'download'>, string> = {
  scanned: SCANNED,
  offline: OFFLINE,
  password: 'Este PDF tiene contraseña. Guardalo sin contraseña y probá de nuevo.',
  invalid: notOpened('No es un PDF o está dañado.'),
  'too-large': notOpened('Pesa más de 10 MB.'),
  'too-many-pages': notOpened('Tiene más de 20 páginas.'),
  timeout: notOpened('Tardó más de 30 segundos en leerse.'),
  unsupported: 'Para leer un PDF necesitás iOS 18 o posterior.',
}

const SEXES: Array<[SexChoice, string]> = [['hombres', 'Hombres'], ['mujeres', 'Mujeres'], ['ninguno', 'No comparar esas']]
const question = 'm-0 mt-6 text-lg font-bold outline-none'

export function LabPdf() {
  const { labs } = useRepos()
  const navigate = useNavigate()
  const fromList = !!(useLocation().state as { fromList?: boolean } | null)?.fromList
  const today = useToday()
  /** It is released as soon as it has been read. */
  const file = useRef(peekPicked())
  const [attempt, setAttempt] = useState(0)
  const [phase, setPhase] = useState<Phase>(() => ({ name: file.current ? 'reading' : 'loading' }))
  /** State of the reading in progress: cancelling or leaving cuts it off, and whatever arrives later is ignored. */
  const running = useRef(new AbortController())
  const downloads = useRef(0)
  const choosing = useRef(false)
  const askedAt = useRef(0)

  const fail = (failure: Failure) => setPhase({ name: 'error', failure })

  /** Saves the draft and moves on to the entry form. One that has appeared meanwhile is not overwritten. */
  async function open(draft: LabDraft, signal: AbortSignal) {
    const pending = await labs.draft()
    if (signal.aborted) return
    if (pending && pending.report !== 'gone') return setPhase({ name: 'draft', draft: pending.draft })
    await labs.saveDraft(draft)
    if (!signal.aborted) return navigate('/analisis/nuevo', { replace: true })
    // it was cancelled while saving: it is removed, unless it is already another one
    const saved = await labs.draft()
    if (JSON.stringify(saved?.draft) === JSON.stringify(draft)) await labs.discardDraft()
  }

  async function prepare(reading: PdfReading, sex: SexChoice, signal: AbortSignal) {
    const reports = await labs.list()
    if (signal.aborted) return
    const last = reports.filter((report) => report.source === 'pdf').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
    const draft: LabDraft = { ...draftFromPdf(reading, sex), ...(last?.lab ? { lab: last.lab } : {}) }
    if (reports.some((report) => report.day === draft.day)) {
      askedAt.current = Date.now()
      return setPhase({ name: 'duplicate', draft })
    }
    await open(draft, signal)
  }

  async function downloadFailure(signal: AbortSignal) {
    const again = ++downloads.current > 1
    const newer = await findUpdate()
    if (signal.aborted) return
    if (newer) return fail({ message: 'Hay una versión nueva. Actualizá la app para leer el PDF.', offer: 'update' })
    if (navigator.onLine === false) return fail({ message: OFFLINE })
    fail({ message: 'No se pudo bajar el lector. Probá de nuevo.', ...(again ? { offer: 'reload' as const } : {}) })
  }

  async function read(signal: AbortSignal) {
    const pending = await labs.draft()
    if (signal.aborted) return
    if (pending && pending.report !== 'gone') {
      file.current = undefined
      return setPhase({ name: 'draft', draft: pending.draft })
    }
    const picked = file.current
    if (!picked) return setPhase({ name: 'idle' })
    setPhase({ name: 'reading' })
    let pages
    try {
      pages = await readPdfText(picked, { signal })
    } catch (error) {
      if (signal.aborted) return
      file.current = undefined
      const code = error instanceof PdfTextError ? error.code : 'invalid'
      if (code === 'download') return downloadFailure(signal)
      if (code !== 'cancelled') fail({ message: MESSAGES[code] })
      return
    }
    if (signal.aborted) return
    file.current = undefined
    downloads.current = 0
    let result
    try {
      result = readPdfReport(pages, { today })
    } catch {
      return fail({ message: UNKNOWN })
    }
    if (!result.ok) return fail({ message: result.reason === 'no-text' ? SCANNED : UNKNOWN })
    if (result.reading.needsSex) return setPhase({ name: 'sex', reading: result.reading })
    await prepare(result.reading, 'ninguno', signal)
  }

  /** Nothing that fails here carries data from the file into a log. */
  const guarded = (work: Promise<unknown>, signal: AbortSignal) =>
    void work.catch(() => {
      if (!signal.aborted) fail({ message: 'No se pudo guardar. Probá de nuevo.' })
    })

  useEffect(() => clearPicked(), [])
  useEffect(() => {
    const controller = new AbortController()
    running.current = controller
    choosing.current = false
    guarded(read(controller.signal), controller.signal)
    return () => controller.abort()
  }, [attempt])

  const picker = usePdfPicker((next) => {
    file.current = next
    setPhase({ name: 'reading' })
    setAttempt((n) => n + 1)
  })

  const cancel = () => {
    running.current.abort()
    if (fromList) navigate(-1)
    else navigate('/analisis', { replace: true })
  }
  const byHand = () => navigate('/analisis/nuevo', { replace: true })
  /** A single answer per question, even if tapped twice. */
  const answer = (work: (signal: AbortSignal) => Promise<unknown>) => {
    if (choosing.current) return
    choosing.current = true
    const { signal } = running.current
    guarded(work(signal).finally(() => (choosing.current = false)), signal)
  }
  // each screen takes the focus, so the screen reader reads it
  const focus = useCallback((element: HTMLElement | null) => element?.focus({ preventScroll: true }), [])

  let body: ReactNode = null
  if (phase.name === 'draft') {
    body = (
      <DraftCard
        draft={phase.draft}
        onResume={() => navigate(draftPath(phase.draft), { replace: true })}
        onDiscard={() => void labs.discardDraft().then(() => setPhase({ name: 'idle' }))}
      />
    )
  } else if (phase.name === 'idle') {
    body = (
      <>
        <p ref={focus} tabIndex={-1} className={question}>Elegí el PDF que te dio el laboratorio.</p>
        <button type="button" onClick={picker.open} className={primaryButton}>Elegir el PDF</button>
        <button type="button" onClick={byHand} className={secondButton}>Cargar a mano</button>
      </>
    )
  } else if (phase.name === 'reading') {
    body = (
      <>
        <div className="flex flex-1 flex-col items-center justify-center gap-6">
          <div aria-hidden="true" className="h-[88px] w-[88px] animate-spin rounded-full border-8 border-line2 border-t-accent motion-reduce:animate-none" />
          <p key="reading" ref={focus} tabIndex={-1} role="status" className="m-0 text-lg font-bold outline-none">Leyendo el PDF…</p>
        </div>
        <button type="button" onClick={cancel} className={secondButton}>Cancelar</button>
      </>
    )
  } else if (phase.name === 'sex') {
    body = (
      <>
        <p key="sex" ref={focus} tabIndex={-1} className={question}>
          Este informe trae referencias para hombres y para mujeres. ¿Con cuáles comparo?
        </p>
        <div className="flex flex-col gap-3">
          {SEXES.map(([sex, label]) => (
            <button key={sex} type="button" onClick={() => answer((signal) => prepare(phase.reading, sex, signal))} className={secondButton}>{label}</button>
          ))}
        </div>
        <button type="button" onClick={cancel} className={`${cancelButton} mt-auto flex-none`}>Cancelar</button>
      </>
    )
  } else if (phase.name === 'duplicate') {
    body = (
      <div className={`${box} gap-3`}>
        <p key="duplicate" ref={focus} tabIndex={-1} className="m-0 text-lg font-bold outline-none">
          {`Ya tenés un análisis del ${formatDayWords(phase.draft.day!, today)}. ¿Cargo este también?`}
        </p>
        <button type="button" onClick={() => { if (Date.now() - askedAt.current >= DOUBLE_TAP_MS) answer((signal) => open(phase.draft, signal)) }} className={primaryButton}>Cargar este también</button>
        <button type="button" onClick={cancel} className={secondButton}>Cancelar</button>
      </div>
    )
  } else if (phase.name === 'error') {
    body = <Problem key={attempt} failure={phase.failure} focus={focus} onPick={picker.open} onByHand={byHand} />
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-[480px] flex-col gap-4 px-5 pb-10 pt-6">
      <ScreenHeader title="Cargar análisis" back="/analisis" backLabel="Volver a Análisis" pop={fromList} />
      {body}
      {picker.input}
    </main>
  )
}

type ProblemProps = { failure: Failure; focus(element: HTMLElement | null): void; onPick(): void; onByHand(): void }

/** "Actualizar" and reloading reload the page: with an open workout they are not offered. */
function Problem({ failure: { message, offer }, focus, onPick, onByHand }: ProblemProps) {
  const session = useOpenSession()
  const update = useUpdateState()
  const free = session === null
  let text = message
  if (offer === 'update' && session) text = 'Terminá el entrenamiento y actualizá la app.'
  else if (offer === 'update' && update === 'failed') text = 'No se pudo. Cerrá la app y volvé a abrirla.'

  return (
    <div className={`${box} gap-3`}>
      <p ref={focus} tabIndex={-1} role="alert" className="m-0 text-lg font-bold outline-none">{text}</p>
      {offer === 'update' && free && (
        <button type="button" disabled={update === 'applying'} onClick={applyUpdate} className={primaryButton}>
          {update === 'applying' ? 'Actualizando…' : 'Actualizar'}
        </button>
      )}
      {offer === 'reload' && free && <button type="button" onClick={() => location.reload()} className={primaryButton}>Recargar la app</button>}
      {offer !== 'update' && (
        <button type="button" onClick={onPick} className={offer === 'reload' && free ? secondButton : primaryButton}>Elegir otro</button>
      )}
      <button type="button" onClick={onByHand} className={secondButton}>Cargar a mano</button>
    </div>
  )
}
