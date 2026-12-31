/**
 * "Para la consulta": the template questions, your own (which is the report's note) and copy or share. What is
 * unchecked is not saved.
 */
import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { box, outline, primary, warnBox } from '../../components/accountStyles'
import { GONE, REJECTED } from '../../components/labs/texts'
import { useFromTop } from '../../components/labs/useFromTop'
import { ScreenHeader } from '../../components/ScreenHeader'
import { cancelButton, primaryButton, Sheet } from '../../components/Sheet'
import { useBlockedLabReports, useLabDraft, useLabReport, useLabReports } from '../../data/hooks'
import { LabChangedError, LabGoneError } from '../../data/labs/errors'
import { useRepos } from '../../data/ReposProvider'
import { formatDay } from '../../domain/labs/format'
import { questions, questionsText } from '../../domain/labs/questions'
import { LAB_LIMITS, type LabReport } from '../../domain/labs/types'
import { canShareLink, copyText, shareText } from '../../lib/share'

/** How long to wait after the last keystroke to save your own question. */
const SAVE_AFTER_MS = 800

export function LabQuestions() {
  useFromTop()
  const { id } = useParams()
  const fromDetail = !!(useLocation().state as { fromDetail?: boolean } | null)?.fromDetail
  const report = useLabReport(id)
  const reports = useLabReports()
  const back = report === null ? '/analisis' : `/analisis/${id}`

  const header = (
    <div>
      <ScreenHeader
        title="Para la consulta"
        back={back}
        backLabel={report === null ? 'Volver a Análisis' : 'Volver al análisis'}
        pop={fromDetail && report !== null}
      />
      {report && <p className="m-0 ml-[38px] text-muted [overflow-wrap:anywhere]">{[formatDay(report.day), report.lab].filter(Boolean).join(' · ')}</p>}
    </div>
  )

  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-4 px-5 pb-10 pt-6">
      {report && reports ? <Questions key={report.id} report={report} reports={reports} header={header} fromDetail={fromDetail} /> : header}
      {report === null && <p role="alert" className={warnBox}>{GONE}</p>}
    </main>
  )
}

/**
 * With the note in conflict, leaving would lose what was typed without saying anything: you choose first. The back
 * gesture cannot be stopped, so while the conflict lasts there is one extra entry in the history: the gesture consumes
 * it, the screen stays and asks. `onBack` is for the back link.
 */
function useLeaveGuard(conflict: boolean, detail: string, fromDetail: boolean) {
  const navigate = useNavigate()
  const { pathname, state } = useLocation()
  const holding = !!(state as { hold?: boolean } | null)?.hold
  const held = useRef(false)
  const [asking, setAsking] = useState(false)
  const [leaving, setLeaving] = useState(false)

  useEffect(() => {
    if (conflict) {
      if (holding) return
      if (held.current) setAsking(true)
      held.current = true
      navigate(pathname, { state: { ...(state as object | null), hold: true } })
    } else if (holding) {
      // resolved: the extra entry is removed
      held.current = false
      navigate(-1)
    } else {
      held.current = false
      setAsking(false)
      if (!leaving) return
      setLeaving(false)
      if (fromDetail) navigate(-1)
      else navigate(detail, { replace: true })
    }
  }, [conflict, holding, leaving])

  return {
    asking: asking && conflict,
    stay: () => setAsking(false),
    leave: () => setLeaving(true),
    onBack: (event: MouseEvent) => {
      if (!conflict || !(event.target as Element).closest('a')) return
      event.preventDefault()
      event.stopPropagation()
      setAsking(true)
    },
  }
}

/**
 * The report's note, edited from here. It saves itself, without overwriting what changed on another phone or an
 * unfinished edit of this report (saving would discard it).
 */
function useOwnQuestion(report: LabReport) {
  const { labs } = useRepos()
  const remote = report.note ?? ''
  const [text, setText] = useState(remote)
  const [base, setBase] = useState(remote)
  const [failed, setFailed] = useState(false)
  // the latest, for what runs after rendering or on leaving
  const latest = useRef({ text: remote, base: remote })
  const queue = useRef(Promise.resolve())

  const write = (next: string) => { latest.current.text = next; setText(next) }
  const settle = (next: string) => { latest.current.base = next; setBase(next) }

  const save = () => {
    queue.current = queue.current
      .then(async () => {
        if (latest.current.text.trim() === latest.current.base) return
        const pending = await labs.draft()
        if (pending && pending.draft.reportId === report.id) return
        const current = await labs.get(report.id)
        if (!current) return
        // only read here: meanwhile the other phone's one may have been chosen
        const mine = latest.current.text.trim()
        if (mine === latest.current.base) return
        const stored = current.note ?? ''
        // it changed on another phone: the person decides
        if (stored !== latest.current.base && stored !== mine) return
        if (stored !== mine) {
          const { day, lab, source, results } = current
          await labs.update(current.id, { day, lab, note: mine, source, results }, current.updatedAt)
        }
        settle(mine)
        setFailed(false)
      })
      .catch((error: unknown) => {
        // deleted or changed just now: the screen already shows it with what arrives
        if (!(error instanceof LabGoneError || error instanceof LabChangedError)) setFailed(true)
      })
  }

  // With nothing of our own unsaved, what arrives is shown. Otherwise there is a conflict, and it stays open even if
  // the field is emptied or goes back to how it was: only choosing closes it, or the two becoming equal.
  const [clash, setClash] = useState(false)
  const seen = useRef(remote)
  useEffect(() => {
    const arrived = remote !== seen.current
    seen.current = remote
    const mine = latest.current.text.trim()
    if (remote === latest.current.base) return setClash(false)
    if (mine === remote) {
      settle(remote)
      return setClash(false)
    }
    if (!arrived) return
    if (mine !== latest.current.base) return setClash(true)
    if (!clash) {
      write(remote)
      settle(remote)
    }
  }, [remote, text])

  useEffect(() => {
    const timer = setTimeout(save, SAVE_AFTER_MS)
    return () => clearTimeout(timer)
  }, [text])

  // on leaving the screen or the app there is no waiting
  const saveNow = useRef(save)
  saveNow.current = save
  useEffect(() => {
    const hidden = () => { if (document.visibilityState === 'hidden') saveNow.current() }
    document.addEventListener('visibilitychange', hidden)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      saveNow.current()
    }
  }, [])

  return {
    text,
    write,
    save,
    failed,
    remote,
    conflict: clash && remote !== base && text.trim() !== remote,
    keepMine: () => { setClash(false); settle(remote); save() },
    keepTheirs: () => { setClash(false); write(remote); settle(remote) },
  }
}

type QuestionsProps = { report: LabReport; reports: LabReport[]; header: ReactNode; fromDetail: boolean }

function Questions({ report, reports, header, fromDetail }: QuestionsProps) {
  const navigate = useNavigate()
  const ids = useId()
  const rejected = useBlockedLabReports()?.has(report.id)
  const pending = useLabDraft()
  const editing = pending?.draft.reportId === report.id
  const own = useOwnQuestion(report)
  const guard = useLeaveGuard(own.conflict && !editing, `/analisis/${report.id}`, fromDetail)
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set())
  const [result, setResult] = useState<{ text: string; problem?: 'copy' | 'share' }>()

  const all = questions(report, reports)
  const ownText = editing ? (report.note ?? '') : own.text
  const message = questionsText(all.filter((q) => !skipped.has(q)), ownText)
  // "Copiadas" holds for what was copied, not for what is chosen afterwards
  const done = result?.text === message ? result : undefined

  const toggle = (question: string) => {
    const next = new Set(skipped)
    if (!next.delete(question)) next.add(question)
    setSkipped(next)
  }

  // both go straight from the tap, without waiting for anything first: otherwise Safari does not allow it
  const send = (how: 'copy' | 'share') => {
    const sent = how === 'copy' ? copyText(message) : shareText(message)
    void sent.then(
      () => setResult(how === 'copy' ? { text: message } : undefined),
      () => setResult({ text: message, problem: how }),
    )
    own.save()
  }

  return (
    <>
      <div onClickCapture={guard.onBack}>{header}</div>
      {rejected && <p role="status" className={warnBox}>{REJECTED}</p>}
      <ul className="m-0 flex list-none flex-col divide-y divide-line rounded-2xl bg-surface p-0">
        {all.map((question) => (
          <li key={question}>
            <label className="flex min-h-14 items-start gap-3 px-4 py-3 [overflow-wrap:anywhere]">
              <input type="checkbox" checked={!skipped.has(question)} onChange={() => toggle(question)} className="mt-0.5 h-6 w-6 flex-none accent-accent text-base" />
              <span className="min-w-0">{question}</span>
            </label>
          </li>
        ))}
      </ul>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${ids}own`} className="text-sm font-semibold text-soft">Tu pregunta</label>
        <textarea
          id={`${ids}own`}
          value={ownText}
          readOnly={editing}
          maxLength={LAB_LIMITS.note}
          rows={3}
          placeholder="Escribila acá"
          aria-describedby={`${ids}help`}
          onChange={(e) => own.write(e.target.value)}
          onBlur={own.save}
          className="w-full min-w-0 rounded-xl border border-line bg-surface px-3 py-3 text-base font-semibold text-fg read-only:opacity-60"
        />
        <p id={`${ids}help`} className="m-0 text-sm text-muted">Se guarda como la nota de este análisis.</p>
      </div>
      {editing && (
        <div className={box}>
          <p className="m-0 text-sm text-soft">Tenés cambios sin terminar en este análisis. Para cambiar tu pregunta, primero seguí o descartá esa carga.</p>
          <button type="button" onClick={() => navigate(`/analisis/${report.id}/editar`)} className={outline}>Ir a esa carga</button>
        </div>
      )}
      {own.conflict && !editing && (
        <div role="alert" className={box}>
          <p className="m-0 font-semibold">Este análisis cambió en otro teléfono</p>
          <p className="m-0 whitespace-pre-wrap text-sm text-soft [overflow-wrap:anywhere]">
            {own.remote ? `Allá la pregunta quedó así: «${own.remote}»` : 'Allá se borró la pregunta.'}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={own.keepTheirs} className={outline}>Dejar esa</button>
            <button type="button" onClick={own.keepMine} className={primary}>Guardar la mía</button>
          </div>
        </div>
      )}
      {own.failed && <p role="alert" className={warnBox}>No se pudo guardar tu pregunta. Copiala antes de salir.</p>}

      <div className={canShareLink() ? 'grid grid-cols-2 gap-2' : 'grid gap-2'}>
        <button type="button" disabled={!message} onClick={() => send('copy')} className={canShareLink() ? outline : primary}>Copiar</button>
        {canShareLink() && <button type="button" disabled={!message} onClick={() => send('share')} className={primary}>Compartir</button>}
      </div>
      <p role="status" className="m-0 text-sm font-semibold text-soft empty:sr-only">{done && !done.problem ? 'Preguntas copiadas.' : ''}</p>
      {done?.problem === 'share' && <p role="alert" className={warnBox}>No se pudo compartir. Probá con Copiar.</p>}
      {done?.problem === 'copy' && (
        <>
          <p role="alert" className={warnBox}>No se pudo copiar. Seleccioná el texto y copialo a mano.</p>
          <p className="m-0 select-all whitespace-pre-wrap rounded-2xl bg-surface p-4 [overflow-wrap:anywhere]">{message}</p>
        </>
      )}
      <p className="m-0 text-sm text-muted">Son preguntas fijas, no las escribe una IA. La app no sabe las respuestas.</p>
      {guard.asking && (
        <Sheet
          label="Antes de salir"
          title="Antes de salir"
          onClose={guard.stay}
          footer={
            <>
              <button type="button" onClick={() => { own.keepMine(); guard.leave() }} className={primaryButton}>Guardar la mía y salir</button>
              <button type="button" onClick={() => { own.keepTheirs(); guard.leave() }} className={`${outline} h-12 flex-none`}>Dejar la otra y salir</button>
              <button type="button" onClick={guard.stay} className={cancelButton}>Seguir acá</button>
            </>
          }
        >
          <p className="m-0">Tu pregunta se cambió en otro teléfono y todavía no elegiste con cuál quedarte.</p>
          <p className="m-0 whitespace-pre-wrap text-sm text-soft">{own.remote ? `La otra dice: «${own.remote}»` : 'Allá se borró la pregunta.'}</p>
        </Sheet>
      )}
    </>
  )
}
