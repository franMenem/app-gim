/** Arriba de una carga leída de un PDF: cuántos se leyeron, lo que hay que mirar y lo que se juntó. */
import { memo, useLayoutEffect, useRef } from 'react'
import type { LabDraftRow } from '../../data/repositories'
import { shownValue } from '../../domain/labs/format'
import { plural } from '../../lib/format'
import { box } from '../accountStyles'
import { lookReasons, needsLook } from './pdfRows'

type ListFormat = new (locale: string) => { format(items: Iterable<string>): string }
/** "A, B y C". Se arma al usarlo: los tipos del proyecto no llegan a `Intl.ListFormat`. */
const inWords = (items: Iterable<string>) => new (Intl as unknown as { ListFormat: ListFormat }).ListFormat('es-AR').format(items)

const Look = memo(function Look({ row, onOpen }: { row: LabDraftRow; onOpen(id: string): void }) {
  return (
    <li>
      <button type="button" onClick={() => onOpen(row.id)} className="flex min-h-14 w-full items-center gap-3 px-3.5 py-2.5 text-left">
        <span className="flex min-w-0 flex-1 flex-col [overflow-wrap:anywhere]">
          <span className="font-semibold">{row.name || 'Sin nombre'}</span>
          {lookReasons(row).map((reason) => <span key={reason} className="text-sm text-powersoft">{reason}</span>)}
        </span>
        <span className="max-w-[45%] text-right font-semibold [overflow-wrap:anywhere]">
          {row.valueText ? [shownValue(row.valueText), row.unit].filter(Boolean).join(' ') : 'Sin valor'}
        </span>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none text-muted">
          <path d="M9 5l7 7-7 7" />
        </svg>
      </button>
    </li>
  )
})

type Props = { count: number; merged: string[]; results: LabDraftRow[]; onOpen(id: string): void }

export function PdfCard({ count, merged, results, onOpen }: Props) {
  const title = useRef<HTMLParagraphElement>(null)
  // se llega desde otra pantalla: desde arriba y con el foco en lo que se leyó
  useLayoutEffect(() => {
    document.documentElement.scrollTop = 0
    title.current?.focus({ preventScroll: true })
  }, [])
  const looks = results.filter(needsLook)

  return (
    <div role="group" aria-label="Lectura del PDF" className={`${box} gap-3`}>
      <p ref={title} data-pdf-title tabIndex={-1} className="m-0 text-lg font-bold outline-none">
        {`Leí ${plural(count, 'resultado', 'resultados')}. Compará con el PDF antes de guardar.`}
      </p>
      {looks.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-powerline bg-powerbg">
          <h2 className="m-0 px-3.5 pt-3 text-base font-bold text-power">Para mirar</h2>
          <ul className="m-0 flex list-none flex-col divide-y divide-powerline p-0">
            {looks.map((row) => <Look key={row.id} row={row} onOpen={onOpen} />)}
          </ul>
        </div>
      )}
      {merged.length > 0 && (
        <p className="m-0 text-sm text-soft [overflow-wrap:anywhere]">
          {`Junté ${plural(merged.length, 'renglón repetido e idéntico', 'renglones repetidos e idénticos')}: ${inWords(new Set(merged))}.`}
        </p>
      )}
    </div>
  )
}
