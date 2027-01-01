/** A lab report: the warnings, the results by group with their previous one, and editing or deleting. */
import { useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { outline, warnBox } from '../../components/accountStyles'
import { ALERT_WARNING, displayName, GONE, REJECTED, REVIEW_WARNING } from '../../components/labs/texts'
import { ScreenHeader } from '../../components/ScreenHeader'
import { cancelButton, Sheet } from '../../components/Sheet'
import { useBlockedLabReports, useLabReport, useLabReports } from '../../data/hooks'
import { useRepos } from '../../data/ReposProvider'
import { compareResult, MAY_DIFFER_NOTE, VARIATION_NOTE, type Comparison } from '../../domain/labs/compare'
import { convertedText, formatDay, formatNumber, shownValue } from '../../domain/labs/format'
import { unitKey } from '../../domain/labs/keys'
import { hasSeveralRanges, parseReference } from '../../domain/labs/reference'
import { evaluate, groupOf, sortResults, STATUS_LABEL, summarize, warningKind, type LabGroup, type LabStatus } from '../../domain/labs/status'
import type { LabReport, LabResult } from '../../domain/labs/types'
import { labCompare } from '../../domain/labs/units'
import { plural } from '../../lib/format'
import { DOUBLE_TAP_MS } from '../../lib/touch'

const sectionTitle = 'm-0 font-display text-[15px] font-semibold uppercase tracking-[0.09em] text-muted'
const card = 'm-0 flex list-none flex-col divide-y divide-line rounded-2xl bg-surface p-0'
const alertTitle = 'm-0 text-lg font-bold leading-snug text-warn'

const GROUPS: Array<[LabGroup, string]> = [
  ['outside', 'Fuera del rango del laboratorio'],
  ['compare', 'Compará vos'],
  ['no-ref', 'Sin referencia'],
  ['within', 'Dentro del rango del laboratorio'],
]

const PREVIOUS: Partial<Record<LabGroup, string>> = { within: 'Antes estaba dentro del rango', outside: 'Antes estaba fuera del rango' }

/** The line of the previous result. With another lab it goes with its range and without a difference. */
function previousLine(result: LabResult, previous: Comparison): string {
  const { unit, refText } = previous.result
  const valueText = shownValue(previous.result.valueText)
  const day = formatDay(previous.day)
  const withUnit = [valueText, unit].filter(Boolean).join(' ')
  const calculated = previous.converted && convertedText(previous.converted)
  if (!previous.sameLab) {
    const before = [withUnit, ...(refText ? [`ref. ${refText}`] : [])].join(', ')
    return `Antes: ${before} (${[day, previous.lab].filter(Boolean).join(', ')}) · ${MAY_DIFFER_NOTE}`
  }
  const shown = unitKey(unit) === unitKey(result.unit) ? valueText : [withUnit, calculated].filter(Boolean).join(' ')
  return [
    `Antes: ${shown} (${day})`,
    ...(previous.difference ? [previous.difference.text] : []),
    ...(previous.previousGroup && PREVIOUS[previous.previousGroup] ? [PREVIOUS[previous.previousGroup]!] : []),
  ].join(' · ')
}

/** A diagram without a scale: which side of the range it landed on. */
function Bar({ result, status }: { result: LabResult; status: LabStatus }) {
  const reference = parseReference(result.refText, result.unit)
  if ((status !== 'above' && status !== 'below') || reference.kind !== 'range') return null
  const { min, max } = reference
  const [from, to] = min && max ? [22, 82] : max ? [0, 70] : [30, 100]
  const dot = status === 'above' ? (min ? 90 : 82) : max ? 10 : 15
  return (
    <div aria-hidden="true" className="relative mx-2 h-9">
      <div className="absolute inset-x-0 top-1.5 h-1.5 rounded-full bg-line" />
      <div className="absolute top-1.5 h-1.5 rounded-full bg-muted" style={{ left: `${from}%`, width: `${to - from}%` }} />
      <div className="absolute top-0.5 -ml-[7px] h-3.5 w-3.5 rounded-full border-2 border-ground bg-power ring-1 ring-power" style={{ left: `${dot}%` }} />
      {([[min, from], [max, to]] as const).map(([limit, at]) => limit && (
        <span key={at} className="absolute top-[17px] -translate-x-1/2 text-[13px] tabular-nums text-muted" style={{ left: `${at}%` }}>
          {formatNumber(limit.value, limit.decimals)}
        </span>
      ))}
    </div>
  )
}

/** `to`: the trend of this result, which opens on tapping it. */
type ItemProps = { result: LabResult; previous: Comparison | null; to: string }

/** A whole row that can be tapped. */
function Open({ to, className, children }: { to: string; className: string; children: ReactNode }) {
  return (
    <li>
      <Link to={to} state={{ fromDetail: true }} className="flex items-center gap-2 py-2 pl-4 pr-2 text-fg [overflow-wrap:anywhere]">
        <div className={`flex min-w-0 flex-1 flex-col ${className}`}>{children}</div>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none text-muted">
          <path d="M9 5l7 7-7 7" />
        </svg>
      </Link>
    </li>
  )
}

function Extras({ result, previous }: Omit<ItemProps, 'to'>) {
  return (
    <>
      {result.labMark && <p className="m-0 text-sm font-semibold text-soft [overflow-wrap:anywhere]">{`Marca del laboratorio: ${result.labMark}`}</p>}
      {previous && <p className="m-0 text-sm text-soft [overflow-wrap:anywhere]">{previousLine(result, previous)}</p>}
      {previous?.converted && !previous.sameLab && (
        <p className="m-0 text-sm text-soft [overflow-wrap:anywhere]">{convertedText(previous.converted)}</p>
      )}
    </>
  )
}

/** What calls for attention: large value, full reference and status in words. */
function Detailed({ result, previous, to }: ItemProps) {
  const status = evaluate(result)
  const outside = groupOf(status) === 'outside'
  return (
    <Open to={to} className="gap-2 py-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="min-w-0 font-semibold">{displayName(result)}</span>
        <span className={`min-w-0 text-sm font-semibold ${outside ? 'text-power' : ''}`}>
          <span className="font-display text-[28px] font-bold">{shownValue(result.valueText)}</span>
          {result.unit && ` ${result.unit}`}
        </span>
      </div>
      {status === 'compare' ? (
        <>
          <p className="m-0 text-sm text-soft">{`Referencia del laboratorio: «${result.refText}»`}</p>
          {hasSeveralRanges(result.refText, result.unit) && (
            <p className="m-0 text-sm text-muted">Esta referencia no es un solo rango, así que la app no la marca.</p>
          )}
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 text-sm text-muted">{result.refText && `Ref. ${result.refText}`}</span>
          <span className={`rounded-full border px-2.5 py-0.5 text-sm font-bold ${outside ? 'border-powerline bg-powerbg text-power' : 'border-line2 text-soft'}`}>
            {STATUS_LABEL[status]}
          </span>
        </div>
      )}
      <Bar result={result} status={status} />
      <Extras result={result} previous={previous} />
    </Open>
  )
}

function Compact({ result, previous, to }: ItemProps) {
  const status = evaluate(result)
  return (
    <Open to={to} className="gap-1">
      <div className="flex min-h-10 items-center justify-between gap-3">
        <span className="flex min-w-0 flex-col">
          <span>{displayName(result)}</span>
          {result.refText && <span className="text-sm text-muted">{`Ref. ${result.refText}`}</span>}
          {status === 'match' && <span className="text-sm text-muted">{STATUS_LABEL[status]}</span>}
          {/* on screen the group title says it; when read one by one, each result does */}
          {status === 'within' && <span className="sr-only">{STATUS_LABEL[status]}</span>}
        </span>
        <span className="min-w-0 max-w-[55%] text-right font-semibold tabular-nums">{[shownValue(result.valueText), result.unit].filter(Boolean).join(' ')}</span>
      </div>
      <Extras result={result} previous={previous} />
    </Open>
  )
}

export function LabDetail() {
  const { id } = useParams()
  const report = useLabReport(id)
  const reports = useLabReports()
  // on deleting from here, the report disappears before we leave: it is not "it was deleted"
  const removing = useRef(false)

  if (report && reports) return <Report key={report.id} report={report} reports={reports} removing={removing} />
  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-4 px-5 pb-10 pt-6">
      <ScreenHeader title="Análisis" back="/analisis" backLabel="Volver a Análisis" pop={false} />
      {report === null && !removing.current && <p role="alert" className={warnBox}>{GONE}</p>}
    </main>
  )
}

type ReportProps = { report: LabReport; reports: LabReport[]; removing: { current: boolean } }

function Report({ report, reports, removing }: ReportProps) {
  const rejected = useBlockedLabReports()?.has(report.id)
  const { results } = report
  const sorted = sortResults(results)
  const alerts = sorted.filter((r) => r.labAlert)
  // with a warning it goes first even if within the range; if all are outside, they already are
  const apart = alerts.some((r) => groupOf(evaluate(r)) !== 'outside')
  const { outside, compare, noRef } = summarize(results)
  const kind = warningKind(results)
  const previous = new Map(results.map((r) => [r.id, compareResult(report, r, reports, labCompare)]))
  const counts = [
    plural(results.length, 'resultado', 'resultados'), `${outside} fuera de rango`, `${compare} para comparar vos`,
    ...(noRef ? [`${noRef} sin referencia`] : []),
  ].join(' · ')

  const section = (title: string, rows: LabResult[], Item: (props: ItemProps) => ReactNode, note?: string) => rows.length > 0 && (
    <section key={title} aria-label={title} className="flex flex-col gap-2">
      <h2 className={sectionTitle}>{title}</h2>
      <ul className={`${card} overflow-hidden`}>
        {rows.map((r) => (
          <Item key={r.id} result={r} previous={previous.get(r.id)!} to={`/analisis/${report.id}/evolucion/${encodeURIComponent(r.id)}`} />
        ))}
      </ul>
      {note && <p className="m-0 text-sm text-muted">{note}</p>}
    </section>
  )

  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-4 px-5 pb-10 pt-6">
      <div>
        <ScreenHeader title={`Análisis del ${formatDay(report.day)}`} back="/analisis" backLabel="Volver a Análisis" pop={false} />
        {report.lab && <p className="m-0 ml-[38px] text-muted [overflow-wrap:anywhere]">{report.lab}</p>}
      </div>
      {rejected && <p role="status" className={warnBox}>{REJECTED}</p>}
      {kind === 'alert' && (
        <div role="alert" className="flex flex-col gap-2.5 rounded-2xl border-2 border-warn bg-warnbg p-4 [overflow-wrap:anywhere]">
          {alerts.length === 1 ? (
            <p className={alertTitle}>{`Tu laboratorio marcó ${displayName(alerts[0])}: «${alerts[0].labMark}»`}</p>
          ) : (
            <>
              <p className={alertTitle}>Tu laboratorio marcó estos resultados:</p>
              <ul className={`${alertTitle} flex flex-col gap-1.5 pl-5`}>
                {alerts.map((r) => <li key={r.id}>{`${displayName(r)}: «${r.labMark}»`}</li>)}
              </ul>
            </>
          )}
          <p className="m-0">{ALERT_WARNING}</p>
        </div>
      )}
      {kind === 'review' && <p className="m-0 rounded-2xl bg-surface p-4 text-sm text-soft">{REVIEW_WARNING}</p>}
      <p className="m-0 font-semibold">{counts}</p>

      {apart && section('Con aviso del laboratorio', alerts, Detailed)}
      {GROUPS.map(([group, title]) => section(
        title,
        sorted.filter((r) => groupOf(evaluate(r)) === group && !(apart && r.labAlert)),
        group === 'outside' || group === 'compare' ? Detailed : Compact,
        group === 'within' ? 'Dentro del rango no quiere decir que esté todo bien.' : undefined,
      ))}
      {[...previous.values()].some((p) => p?.difference) && <p className="m-0 text-sm text-muted">{VARIATION_NOTE}</p>}
      {report.note && (
        <section aria-label="Tu nota" className="flex flex-col gap-2">
          <h2 className={sectionTitle}>Tu nota</h2>
          <p className="m-0 whitespace-pre-wrap rounded-2xl bg-surface p-4 [overflow-wrap:anywhere]">{report.note}</p>
        </section>
      )}
      <Actions report={report} removing={removing} />
    </main>
  )
}

function Actions({ report, removing }: { report: LabReport; removing: { current: boolean } }) {
  const { labs } = useRepos()
  const navigate = useNavigate()
  const [asking, setAsking] = useState(false)
  const [failed, setFailed] = useState(false)
  const askedAt = useRef(0)
  const count = report.results.length
  const title = `¿Borrar el análisis del ${formatDay(report.day)}?`

  async function remove() {
    if (removing.current || Date.now() - askedAt.current < DOUBLE_TAP_MS) return
    removing.current = true
    try {
      await labs.remove(report.id)
      navigate('/analisis', { replace: true })
    } catch {
      removing.current = false
      setAsking(false)
      setFailed(true)
    }
  }

  return (
    <>
      {failed && <p role="alert" className={warnBox}>No se pudo borrar. Probá de nuevo.</p>}
      <button type="button" onClick={() => navigate(`/analisis/${report.id}/consulta`, { state: { fromDetail: true } })} className={outline}>Para la consulta</button>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => navigate(`/analisis/${report.id}/editar`, { state: { fromDetail: true } })} className={outline}>Editar</button>
        <button type="button" onClick={() => { setFailed(false); askedAt.current = Date.now(); setAsking(true) }} className={`${outline} text-warn`}>Borrar</button>
      </div>
      {asking && (
        <Sheet
          label={title}
          title={title}
          onClose={() => setAsking(false)}
          footer={
            <>
              <button type="button" onClick={() => void remove()} className="flex min-h-14 flex-none items-center justify-center rounded-xl bg-warn px-3 text-[17px] font-bold text-onaccent">Borrar</button>
              <button type="button" onClick={() => setAsking(false)} className={cancelButton}>Cancelar</button>
            </>
          }
        >
          <p className="m-0">
            {`${count === 1 ? 'Se borra el resultado' : `Se borran los ${count} resultados`}${report.note ? ' y tu nota' : ''} de este teléfono, de tu cuenta y de tus otros dispositivos cuando se conecten. No se puede deshacer.`}
          </p>
          <p className="m-0 text-sm text-muted">
            No llega a los respaldos que hayas descargado. Las copias de seguridad de la base pueden conservarlo un tiempo.
          </p>
        </Sheet>
      )}
    </>
  )
}
