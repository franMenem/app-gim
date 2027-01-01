/** A result over time: the chart and all its measurements. */
import { useLocation, useParams } from 'react-router-dom'
import { warnBox } from '../../components/accountStyles'
import { LabChart, labKey, labShapes, ShapeMark, type LabShape } from '../../components/labs/LabChart'
import { displayName, GONE } from '../../components/labs/texts'
import { useFromTop } from '../../components/labs/useFromTop'
import { ScreenHeader } from '../../components/ScreenHeader'
import { useLabReport, useLabReports } from '../../data/hooks'
import { convertedText, formatDay, shownValue } from '../../domain/labs/format'
import { measurements, type Measurement } from '../../domain/labs/history'
import { textKey } from '../../domain/labs/keys'
import { groupOf, STATUS_LABEL } from '../../domain/labs/status'

const sectionTitle = 'm-0 font-display text-[15px] font-semibold uppercase tracking-[0.09em] text-muted'
export const RESULT_GONE = 'Ese resultado ya no está en este análisis.'

/** Why they are not joined or subtracted; nothing if they are all from the same lab or there is a single report. */
function labsNote(list: Measurement[]): string | null {
  if (new Set(list.map((m) => m.report.id)).size < 2) return null
  const labs = new Set(list.map(labKey))
  if (labs.has('')) return 'Falta el nombre del laboratorio en alguna medición: pueden medir distinto. Por eso no se muestra la diferencia.'
  return labs.size > 1 ? 'Son laboratorios distintos: pueden medir distinto. Por eso no se muestra la diferencia.' : null
}

export function LabHistory() {
  useFromTop()
  const { id, resultId } = useParams()
  const fromDetail = !!(useLocation().state as { fromDetail?: boolean } | null)?.fromDetail
  const report = useLabReport(id)
  const reports = useLabReports()
  const target = report?.results.find((r) => r.id === resultId)
  const list = report && target && reports ? measurements(reports, target) : undefined
  const back = report === null ? '/analisis' : `/analisis/${id}`

  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-4 px-5 pb-10 pt-6">
      <ScreenHeader
        title={target ? displayName(target) : 'Análisis'}
        back={back}
        backLabel={report === null ? 'Volver a Análisis' : 'Volver al análisis'}
        pop={fromDetail && report !== null}
      />
      {report === null && <p role="alert" className={warnBox}>{GONE}</p>}
      {report && !target && <p role="alert" className={warnBox}>{RESULT_GONE}</p>}
      {list && target && <History list={list} name={displayName(target)} written={textKey(target.name)} unit={target.unit} />}
    </main>
  )
}

function History({ list, name, written, unit }: { list: Measurement[]; name: string; written: string; unit?: string }) {
  const labs = labShapes(list)
  const note = labsNote(list)
  return (
    <>
      {list.some((m) => m.point)
        ? <LabChart list={list} name={name} unit={unit} />
        : <p className="m-0 rounded-2xl bg-surface p-4 text-sm text-soft">No hay números para dibujar. Abajo están las mediciones.</p>}
      {note && <p className="m-0 text-sm text-soft">{note}</p>}
      {list.some((m) => m.point) && list.some((m) => !m.point) && (
        <p className="m-0 text-sm text-muted">Lo que tiene signo o texto, está en otra unidad o se repite en un análisis queda en la lista, sin punto.</p>
      )}
      <section aria-label="Mediciones" className="flex flex-col gap-2">
        <h2 className={sectionTitle}>Mediciones</h2>
        <ul className="m-0 flex list-none flex-col divide-y divide-line rounded-2xl bg-surface p-0">
          {[...list].reverse().map((m) => (
            <Item key={`${m.report.id} ${m.result.id}`} m={m} shape={labs.get(labKey(m))!} written={written} />
          ))}
        </ul>
      </section>
    </>
  )
}

function Item({ m, shape, written }: { m: Measurement; shape: LabShape; written: string }) {
  const { result, status } = m
  const outside = groupOf(status) === 'outside'
  return (
    <li className="flex flex-col gap-1.5 px-4 py-3.5 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-semibold">{formatDay(m.report.day)}</span>
        <span className={`min-w-0 text-sm font-semibold ${outside ? 'text-power' : ''}`}>
          <span className="font-display text-[28px] font-bold">{shownValue(result.valueText)}</span>
          {result.unit && ` ${result.unit}`}
        </span>
      </div>
      <p className="m-0 flex items-center gap-2 text-sm text-soft"><ShapeMark kind={shape.shape} /><span className="min-w-0">{shape.name}</span></p>
      {textKey(result.name) !== written && <p className="m-0 text-sm text-muted">{`Figura como «${result.name}»`}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 text-sm text-muted">{result.refText && `Ref. ${result.refText}`}</span>
        <span className={`ml-auto text-sm ${outside ? 'rounded-full border border-powerline bg-powerbg px-2.5 py-0.5 font-bold text-power' : 'text-soft'}`}>
          {STATUS_LABEL[status]}
        </span>
      </div>
      {m.converted && <p className="m-0 text-sm text-soft">{convertedText(m.converted)}</p>}
      {result.labMark && (
        <p className="m-0 text-sm font-semibold text-soft">
          {`${result.labAlert ? 'Aviso de alerta' : 'Marca'} del laboratorio: ${result.labMark}`}
        </p>
      )}
      {m.repeated && <p className="m-0 text-sm text-muted">Hay más de uno en este análisis: este no va al gráfico.</p>}
    </li>
  )
}
