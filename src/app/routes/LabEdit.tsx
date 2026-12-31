/** Cargar o editar un análisis: fecha, laboratorio y renglones, con borrador mientras se escribe. */
import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { box, outline, primary, warnBox } from '../../components/accountStyles'
import { DraftCard } from '../../components/labs/DraftCard'
import { PdfCard } from '../../components/labs/PdfCard'
import { byStudy, needsLook, removeRow } from '../../components/labs/pdfRows'
import { asResult, draftFrom, draftHasContent, draftPath, rowHasContent } from '../../components/labs/draft'
import { ResultSheet } from '../../components/labs/ResultSheet'
import { GONE, ISSUE_TEXT, sampleLabel } from '../../components/labs/texts'
import { ListCard } from '../../components/ListCard'
import { ScreenHeader } from '../../components/ScreenHeader'
import { cancelButton, primaryButton, Sheet } from '../../components/Sheet'
import { useLabReport, useLabReports, useToday } from '../../data/hooks'
import { LabChangedError, LabGoneError } from '../../data/labs/errors'
import type { LabDraft, LabDraftRow } from '../../data/repositories'
import { useRepos } from '../../data/ReposProvider'
import { checkReport, hasBlocking, type LabIssue } from '../../domain/labs/checks'
import { rowAmbiguity } from '../../domain/labs/ambiguity'
import { clearCopiedRanges, copyRows, isAsCopied, notListed, prepareResults, reportsToCopyFrom } from '../../domain/labs/copy'
import { formatDay, shownValue } from '../../domain/labs/format'
import { textKey } from '../../domain/labs/keys'
import { canonicalName, labCompare } from '../../domain/labs/units'
import { LAB_LIMITS, type LabReport } from '../../domain/labs/types'
import { newId } from '../../lib/id'
import { plural } from '../../lib/format'
import { DOUBLE_TAP_MS } from '../../lib/touch'

const field = 'flex min-w-0 flex-col gap-1.5 text-sm font-semibold text-soft'
const inputClass = 'w-full min-w-0 appearance-none rounded-xl border border-line bg-surface px-3 text-base font-semibold text-fg'
const sectionTitle = 'm-0 font-display text-[15px] font-semibold uppercase tracking-[0.09em] text-muted'
const FAILED = 'No se pudo guardar. Probá de nuevo.'

type State = { fresh?: boolean; fromDetail?: boolean } | null

export function LabEdit() {
  const { id } = useParams()
  const { pathname } = useLocation()
  return <Loader key={pathname} id={id} />
}

type ScreenProps = { id?: string; fromDetail?: boolean; gone?: boolean; children?: ReactNode }

/** El marco de la pantalla. Si lo que se editaba se borró, ya no hay análisis al que volver. */
function Screen({ id, fromDetail, gone, children }: ScreenProps) {
  const back = id && !gone ? `/analisis/${id}` : '/analisis'
  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-4 px-5 pb-10 pt-6">
      <ScreenHeader
        title={id ? 'Editar análisis' : 'Cargar análisis'}
        back={back}
        backLabel={back === '/analisis' ? 'Volver a Análisis' : 'Volver al análisis'}
        pop={!!fromDetail}
      />
      {children}
    </main>
  )
}

/** Lee el borrador una sola vez. Si es de otra carga, se elige antes: hay uno solo y escribir lo pisaría. */
function Loader({ id }: { id?: string }) {
  const { labs } = useRepos()
  const navigate = useNavigate()
  const state = useLocation().state as State
  const [start, setStart] = useState<{ initial?: LabDraft; other?: LabDraft }>()

  useEffect(() => {
    let live = true
    void labs.draft().then((found) => {
      if (!live) return
      const draft = found && found.report !== 'gone' ? found.draft : undefined
      const other = draft && (draft.reportId !== id || (!id && state?.fresh))
      setStart(other ? { other: draft } : { initial: draft })
    })
    return () => { live = false }
  }, [labs, id])

  if (!start) return <Screen id={id} fromDetail={state?.fromDetail} />
  const { other } = start
  if (other) {
    return (
      <Screen id={id} fromDetail={state?.fromDetail}>
        <DraftCard
          draft={other}
          onResume={() => {
            if (other.reportId === id) setStart({ initial: other })
            else navigate(draftPath(other), { replace: true })
          }}
          onDiscard={() => void labs.discardDraft().then(() => setStart({}))}
        />
      </Screen>
    )
  }
  return <Stored id={id} initial={start.initial} />
}

function Stored({ id, initial }: { id?: string; initial?: LabDraft }) {
  const report = useLabReport(id)
  const reports = useLabReports()
  const state = useLocation().state as State
  const [gone, setGone] = useState(false)
  if (report === undefined || !reports) return <Screen id={id} fromDetail={state?.fromDetail} />
  if (gone || (id && !report)) {
    return (
      <Screen id={id} gone>
        <p role="alert" className={warnBox}>{GONE}</p>
      </Screen>
    )
  }
  return <Editor id={id} report={report ?? undefined} reports={reports} initial={initial} onGone={() => setGone(true)} />
}

const Row = memo(function Row({ row, onOpen }: { row: LabDraftRow; onOpen(id: string): void }) {
  // sin esto, un "6.500" por aclarar se lee igual que un 6500
  const unclear = !!row.valueText?.trim() && !!rowAmbiguity(asResult(row))
  const detail = [sampleLabel(row.sample ?? 'sangre'), ...(row.refText ? [`Ref. ${row.refText}`] : []), ...(row.refFrom ? [row.refFrom] : [])].join(' · ')
  return (
    <li>
      <button type="button" data-row={row.id} onClick={() => onOpen(row.id)} className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left">
        <span className="flex min-w-0 flex-1 flex-col [overflow-wrap:anywhere]">
          <span className="font-semibold">{row.name || 'Sin nombre'}</span>
          <span className="text-sm text-muted">{detail}</span>
          {unclear && <span className="text-sm font-semibold text-power">Falta aclarar el número</span>}
          {needsLook(row) && <span className="text-sm font-semibold text-power">Para mirar</span>}
        </span>
        <span className={`max-w-[45%] text-right [overflow-wrap:anywhere] ${row.valueText ? 'font-semibold' : 'text-sm text-muted'}`}>
          {row.valueText ? [shownValue(row.valueText), row.unit].filter(Boolean).join(' ') : 'Sin valor'}
        </span>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none text-muted">
          <path d="M9 5l7 7-7 7" />
        </svg>
      </button>
    </li>
  )
})

type EditorProps = { id?: string; report?: LabReport; reports: LabReport[]; initial?: LabDraft; onGone(): void }

function Editor({ id, report, reports, initial, onGone }: EditorProps) {
  const { labs } = useRepos()
  const navigate = useNavigate()
  const fromDetail = !!(useLocation().state as State)?.fromDetail
  const today = useToday()
  const [form, setForm] = useState<LabDraft>(() => initial ?? (report ? draftFrom(report) : { source: 'manual', results: [] }))
  // lo último escrito, para lo que corre fuera del dibujo
  const latest = useRef(form)
  const dirty = useRef(initial !== undefined)
  const [sheet, setSheet] = useState<{ id: string; original?: LabDraftRow; before: LabDraft; wasDirty: boolean }>()
  /** Si se tocó algo en la hoja abierta. */
  const touched = useRef(false)
  const sheetClosedAt = useRef(0)
  const [blocking, setBlocking] = useState<LabIssue[]>([])
  const [review, setReview] = useState<{ warnings: LabIssue[]; empty: number }>()
  const reviewedAt = useRef(0)
  const [notice, setNotice] = useState<string>()
  /** Se vaciaron rangos y todavía no se frenó ningún guardado para que se vea. */
  const unseen = useRef(false)
  const noticeBox = useRef<HTMLParagraphElement>(null)
  const [stops, setStops] = useState(0)
  useEffect(() => noticeBox.current?.scrollIntoView?.({ block: 'center' }), [stops])
  const [error, setError] = useState<string>()
  /** Mientras se guarda o ya se salió: nada vuelve a escribir el borrador. */
  const closed = useRef(false)
  const [saving, setSaving] = useState(false)
  // cambió desde que empezó la edición
  const conflict = !!report && !saving && dirty.current && form.baseUpdatedAt !== report.updatedAt

  function change(next: LabDraft) {
    latest.current = next
    dirty.current = true
    setForm(next)
    setBlocking([])
    setError(undefined)
    if (closed.current) return
    if (!next.reportId && !draftHasContent(next)) return void labs.discardDraft()
    labs.saveDraft(next).catch((failure) => {
      if (failure instanceof LabGoneError) onGone()
      else setError('No se pudo guardar el borrador. No cierres la app hasta guardar el análisis.')
    })
  }

  // sin nada propio, se muestra lo que llegó de otro dispositivo
  useEffect(() => {
    if (!report || dirty.current || report.updatedAt === latest.current.baseUpdatedAt) return
    latest.current = draftFrom(report)
    setForm(latest.current)
  }, [report])

  /** Los rangos copiados de un laboratorio no sirven para otro. Devuelve si hubo que vaciar alguno. */
  function settleLab(): boolean {
    const { copied, copiedLab, lab, results } = latest.current
    if (!copied || textKey(copiedLab) === textKey(lab)) return false
    const cleared = clearCopiedRanges(results.map(asResult), copied)
    const { copiedFrom } = latest.current
    change({
      ...latest.current, results: cleared.results, copied: undefined, copiedLab: undefined,
      // lo vaciado por la app no es algo que haya escrito la persona
      ...(copiedFrom ? { copiedFrom: { ...copiedFrom, rows: clearCopiedRanges(copiedFrom.rows, copied).results } } : {}),
    })
    if (!cleared.changed) return false
    unseen.current = true
    setNotice(`Cambiaste el laboratorio: vacié las unidades y los rangos copiados de ${plural(cleared.changed, 'renglón', 'renglones')}.`)
    return true
  }
  useEffect(() => void settleLab(), [])

  const openRow = useRef<(rowId: string) => void>(() => {})
  openRow.current = (rowId) => {
    settleLab()
    touched.current = false
    const original = latest.current.results.find((row) => row.id === rowId)
    setSheet({ id: rowId, original, before: latest.current, wasDirty: dirty.current })
  }
  const open = useCallback((rowId: string) => openRow.current(rowId), [])

  const putRow = (row: LabDraftRow) => {
    const { results } = latest.current
    change({ ...latest.current, results: results.some((r) => r.id === row.id) ? results.map((r) => (r.id === row.id ? row : r)) : [...results, row] })
  }
  const dropRow = (rowId: string) => {
    if (latest.current.results.some((r) => r.id === rowId)) {
      change({ ...latest.current, results: removeRow(latest.current.results, rowId) })
    }
  }
  /** Deshace solo lo hecho en la hoja; lo que haya llegado de otro teléfono mientras tanto queda. */
  function cancelSheet() {
    const { id: rowId, original, before, wasDirty } = sheet!
    if (!touched.current) return
    if (wasDirty) return original ? putRow(original) : dropRow(rowId)
    latest.current = report ? draftFrom(report) : before
    dirty.current = false
    setForm(latest.current)
    setBlocking([])
    void labs.discardDraft()
  }
  const closeSheet = () => {
    sheetClosedAt.current = Date.now()
    setSheet(undefined)
  }

  const position = (results: LabDraftRow[]) =>
    ({ id, day: form.day ?? '', createdAt: report?.createdAt, lab: form.lab, results: results.map(asResult) })

  const editing = sheet && (form.results.find((row) => row.id === sheet.id) ?? { id: sheet.id })
  const nameKey = ({ name = '', sample = 'sangre' }: LabDraftRow) => textKey(canonicalName(name, sample))
  // solo los de ese nombre o sus equivalentes: con 150 renglones, controlar todos en cada tecla se nota
  const sheetIssues = editing
    ? checkReport(
        position([...form.results.filter((r) => r.id !== editing.id && nameKey(r) === nameKey(editing)), editing]),
        { today, reports, compare: labCompare },
      ).filter((found) => found.rowId === editing.id)
    : []

  async function commit() {
    if (closed.current) return
    closed.current = true
    setSaving(true)
    setReview(undefined)
    const { day, lab, note, source, results, baseUpdatedAt } = latest.current
    const data = { day: day!, lab, note, source, results: prepareResults(results.map(asResult)).results }
    try {
      const saved = id ? await labs.update(id, data, baseUpdatedAt!) : await labs.save(data)
      if (fromDetail) navigate(-1)
      else navigate(`/analisis/${saved.id}`, { replace: true })
    } catch (failure) {
      closed.current = false
      setSaving(false)
      if (failure instanceof LabGoneError) onGone()
      // si cambió, el aviso sale solo cuando llega el análisis nuevo
      else if (!(failure instanceof LabChangedError)) setError(FAILED)
    }
  }

  function save() {
    // el segundo toque de un toque doble en "Guardar" de la hoja cae acá
    if (closed.current || Date.now() - sheetClosedAt.current < DOUBLE_TAP_MS) return
    setError(undefined)
    // el aviso puede haber salido al dejar el campo, con este mismo toque
    if (settleLab() || unseen.current) {
      unseen.current = false
      return setStops((n) => n + 1)
    }
    const current = latest.current
    const issues = checkReport(position(current.results), { today, reports, compare: labCompare })
    if (hasBlocking(issues)) return setBlocking(issues.filter((found) => found.level === 'block'))
    setBlocking([])
    const { results, emptyCount } = prepareResults(current.results.map(asResult))
    if (results.length === 0) return setError('Cargá al menos un resultado con valor.')
    if (issues.length === 0 && emptyCount === 0) return void commit()
    reviewedAt.current = Date.now()
    setReview({ warnings: issues, empty: emptyCount })
  }

  const rowName = (rowId: string) => form.results.find((row) => row.id === rowId)?.name?.trim()
  const issueText = ({ code, rowId }: LabIssue) => [rowId && rowName(rowId), ISSUE_TEXT[code]].filter(Boolean).join(': ')
  const full = form.results.length >= LAB_LIMITS.results

  // de dónde se copiaron, o el que se ofrece
  // con lo leído de un PDF, copiar renglones los dejaría vacíos o repetidos
  const offer = id || form.pdf ? undefined : form.copiedFrom
    ? reports.find((r) => r.id === form.copiedFrom!.id)
    : reportsToCopyFrom(reports, form.lab)[0]
  const sameLab = !!offer && textKey(offer.lab) === textKey(form.lab)

  function copy(on: boolean) {
    setNotice(undefined)
    // tocar la casilla no siempre saca el foco del laboratorio: lo de otro se vacía antes
    settleLab()
    const current = latest.current
    if (!on) {
      const added = new Map(current.copiedFrom?.rows.map((row) => [row.id, row]))
      const results = current.results.filter((row) => !added.has(row.id) || !isAsCopied(row, added.get(row.id)!))
      // los que quedan siguen teniendo rangos de ese laboratorio: se recuerda cuáles
      const kept = Object.entries(current.copied ?? {}).filter(([rowId]) => results.some((row) => row.id === rowId))
      return change({
        ...current, results, copiedFrom: undefined,
        copied: kept.length ? Object.fromEntries(kept) : undefined,
        copiedLab: kept.length ? current.copiedLab : undefined,
      })
    }
    const { results: all, copied } = copyRows(offer!, current.lab)
    // al volver a tildar, lo completado antes ya está
    const results = notListed(all, current.results)
    if (current.results.length + results.length > LAB_LIMITS.results) {
      return setNotice(`No entran: un análisis tiene hasta ${LAB_LIMITS.results} resultados.`)
    }
    change({
      ...current,
      results: [...current.results, ...results],
      copiedFrom: { id: offer!.id, rows: results }, copied: { ...current.copied, ...copied }, copiedLab: current.lab,
    })
  }

  return (
    <Screen id={id} fromDetail={fromDetail}>
      {form.pdf && <PdfCard count={form.pdf.loaded} merged={form.pdf.merged} results={form.results} onOpen={open} />}
      <label className={field}>
        Fecha de extracción
        <input type="date" value={form.day ?? ''} max={today} onChange={(e) => change({ ...form, day: e.target.value || undefined })} className={`${inputClass} h-14`} />
      </label>
      <label className={field}>
        Laboratorio
        <input value={form.lab ?? ''} maxLength={LAB_LIMITS.lab} autoComplete="off" onChange={(e) => { setNotice(undefined); unseen.current = false; change({ ...form, lab: e.target.value }) }} onBlur={() => settleLab()} className={`${inputClass} h-14`} />
      </label>
      {offer && (
        <label className="flex min-h-11 items-start gap-3 rounded-2xl bg-surface p-4">
          <input type="checkbox" checked={!!form.copiedFrom} onChange={(e) => copy(e.target.checked)} className="mt-0.5 h-6 w-6 flex-none accent-accent text-base" />
          <span className="flex min-w-0 flex-col gap-1">
            <span className="font-semibold">{`Usar los mismos renglones del ${formatDay(offer.day)}`}</span>
            <span className="text-sm text-muted">
              {sameLab
                ? 'Es del mismo laboratorio: copia nombres, unidades y rangos. Los valores los ponés vos. Fijate si cambió algún rango.'
                : 'Es de otro laboratorio: copia solo nombres y muestras. Los valores los ponés vos.'}
            </span>
          </span>
        </label>
      )}
      {notice && <p ref={noticeBox} role="alert" className={warnBox}>{notice}</p>}

      <section aria-label="Resultados cargados" className="flex flex-col gap-2">
        {form.pdf ? byStudy(form.results).map(([study, rows]) => (
          <div key={study} className="flex flex-col gap-2 pb-2">
            <h2 className={`${sectionTitle} [overflow-wrap:anywhere]`}>{study || 'Agregados a mano'}</h2>
            <ListCard>{rows.map((row) => <Row key={row.id} row={row} onOpen={open} />)}</ListCard>
          </div>
        )) : (
          <>
            <h2 className={sectionTitle}>Resultados cargados</h2>
            {form.results.length > 0 && (
              <ListCard>{form.results.map((row) => <Row key={row.id} row={row} onOpen={open} />)}</ListCard>
            )}
          </>
        )}
        <button type="button" disabled={full} onClick={() => open(newId())} className={outline}>Agregar resultado</button>
        {full && <p role="status" className="m-0 text-sm font-semibold text-soft">{`Llegaste al tope de ${LAB_LIMITS.results} resultados por análisis.`}</p>}
      </section>

      <label className={field}>
        Nota o pregunta propia (opcional)
        <textarea value={form.note ?? ''} maxLength={LAB_LIMITS.note} rows={3} onChange={(e) => change({ ...form, note: e.target.value })} className={`${inputClass} py-3`} />
      </label>

      {blocking.length > 0 && (
        <div role="alert" className={`${warnBox} flex flex-col gap-1`}>
          <p className="m-0">Falta resolver esto para guardar:</p>
          {blocking.map((found) => found.rowId ? (
            <button key={found.code + found.rowId} type="button" onClick={() => open(found.rowId!)} className="min-h-11 text-left font-semibold underline [overflow-wrap:anywhere]">
              {issueText(found)}
            </button>
          ) : <p key={found.code} className="m-0">{issueText(found)}</p>)}
        </div>
      )}
      {error && <p role="alert" className={warnBox}>{error}</p>}

      {conflict ? (
        <div role="alert" className={box}>
          <p className="m-0 font-semibold">Este análisis cambió en otro teléfono</p>
          <p className="m-0 text-sm text-soft">Si guardás lo tuyo, reemplaza ese cambio.</p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                closed.current = true
                void labs.discardDraft().then(() => {
                  if (fromDetail) navigate(-1)
                  else navigate(`/analisis/${id}`, { replace: true })
                })
              }}
              className={outline}
            >
              Descartar el borrador
            </button>
            <button
              type="button"
              onClick={() => {
                change({ ...latest.current, baseUpdatedAt: report!.updatedAt })
                save()
              }}
              className={primary}
            >
              Guardar lo mío
            </button>
          </div>
        </div>
      ) : (
        <button type="button" disabled={saving} onClick={save} className={primaryButton}>
          {saving ? 'Guardando…' : 'Revisar y guardar'}
        </button>
      )}

      {editing && (
        <ResultSheet
          key={editing.id}
          row={editing}
          issues={sheetIssues}
          onChange={(row) => { touched.current = true; putRow(row) }}
          onDone={() => {
            if (!rowHasContent(editing)) dropRow(editing.id)
            closeSheet()
          }}
          onCancel={() => {
            cancelSheet()
            closeSheet()
          }}
          onRemove={sheet!.original ? () => { dropRow(editing.id); closeSheet() } : undefined}
        />
      )}
      {review && (
        <Sheet
          label="Antes de guardar"
          title="Antes de guardar"
          onClose={() => setReview(undefined)}
          footer={
            <>
              <button type="button" onClick={() => { if (Date.now() - reviewedAt.current >= DOUBLE_TAP_MS) void commit() }} className={primaryButton}>Guardar igual</button>
              <button type="button" onClick={() => setReview(undefined)} className={cancelButton}>Volver</button>
            </>
          }
        >
          {review.empty > 0 && (
            <p className="m-0 font-semibold">
              {review.empty === 1 ? '1 renglón quedó sin valor y no se guarda.' : `${review.empty} renglones quedaron sin valor y no se guardan.`}
            </p>
          )}
          {review.warnings.map((found) => <p key={found.code + found.rowId} className="m-0 text-power">{issueText(found)}</p>)}
        </Sheet>
      )}
    </Screen>
  )
}
