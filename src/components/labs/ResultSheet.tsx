/** The "Un resultado" sheet. Every keystroke stays in the draft: closing the app halfway loses nothing. */
import { useEffect, useId, useRef, useState } from 'react'
import type { LabDraftRow } from '../../data/repositories'
import { resolveAmbiguity, rowAmbiguity, type RowAmbiguity } from '../../domain/labs/ambiguity'
import type { LabIssue } from '../../domain/labs/checks'
import { formatNumber } from '../../domain/labs/format'
import { describeReference } from '../../domain/labs/reference'
import { LAB_LIMITS } from '../../domain/labs/types'
import { numberWords } from '../../domain/labs/words'
import { useVisibleArea } from '../../lib/useVisibleArea'
import { DOUBLE_TAP_MS } from '../../lib/touch'
import { Segmented } from '../food/Segmented'
import { cancelButton, primaryButton, Sheet } from '../Sheet'
import { asResult, rowHasContent } from './draft'
import { chooseRange, warningText, withoutRange } from './pdfRows'
import { ISSUE_TEXT, SAMPLES } from './texts'

const field = 'flex min-w-0 flex-col gap-1.5 text-sm font-semibold text-soft'
const inputClass = 'h-12 w-full min-w-0 flex-none rounded-xl border border-line bg-ground px-3 text-base font-semibold text-fg'
const amber = 'flex flex-col gap-2.5 rounded-xl border border-powerline bg-powerbg p-3.5'
const choice = 'min-h-11 rounded-[10px] border border-line2 px-3 py-1.5 text-[15px] font-semibold [overflow-wrap:anywhere] aria-pressed:border-power aria-pressed:bg-surface2'

type Props = {
  row: LabDraftRow
  /** This row's checks. */
  issues: LabIssue[]
  onChange(row: LabDraftRow): void
  /** Keeps what was typed. */
  onDone(): void
  onCancel(): void
  onRemove?(): void
}

export function ResultSheet({ row, issues, onChange, onDone, onCancel, onRemove }: Props) {
  const area = useVisibleArea()
  const ids = useId()
  const openedAt = useRef(Date.now())
  const nameInput = useRef<HTMLInputElement>(null)
  const valueInput = useRef<HTMLInputElement>(null)
  // what had the focus before the sheet takes it
  const [opener] = useState(() => document.activeElement as HTMLElement | null)

  useEffect(() => {
    // in a copied row what is missing is the value; in a new one, everything
    if (!rowHasContent(row)) nameInput.current?.focus()
    else if (!row.valueText) valueInput.current?.focus()
    return () => {
      // what opened the sheet may have disappeared when the row was resolved
      const back = opener?.isConnected ? opener
        : document.querySelector<HTMLElement>('[data-pdf-title]') ?? document.querySelector<HTMLElement>(`[data-row="${row.id}"]`)
      back?.focus({ preventScroll: true })
    }
  }, [])

  const result = asResult(row)
  const ambiguity = rowAmbiguity(result)
  const reading = ambiguity ? `Primero decinos qué número es ${ambiguity.token}.` : describeReference(row.refText, row.unit)
  const warnings = issues.filter((found) => found.code !== 'ambiguous-number' && found.code !== 'missing-alert' && found.code !== 'missing-name')
  const marked = !!row.labMark?.trim()

  const text = (label: string, key: 'name' | 'valueText' | 'unit' | 'refText' | 'labMark', max: number, extra: object = {}) => (
    <label className={field}>
      {label}
      <input
        value={row[key] ?? ''}
        maxLength={max}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        enterKeyHint="done"
        // another mark is another question: the previous answer is not valid
        onChange={(e) => onChange({
          ...(key === 'refText' ? withoutRange(row) : row), [key]: e.target.value, ...(key === 'labMark' ? { labAlert: undefined } : {}),
        })}
        className={inputClass}
        {...extra}
      />
    </label>
  )

  return (
    <Sheet
      label="Un resultado"
      title="Un resultado"
      area={area}
      // the second tap of a double tap on the row does not close it
      onClose={() => { if (Date.now() - openedAt.current >= DOUBLE_TAP_MS) onDone() }}
      footer={
        <>
          <button type="button" onClick={onDone} className={primaryButton}>Guardar</button>
          <button type="button" onClick={onCancel} className={cancelButton}>Cancelar</button>
        </>
      }
    >
      {text('Nombre', 'name', LAB_LIMITS.name, { ref: nameInput, autoCapitalize: 'sentences' })}
      <div className={field}>
        <span aria-hidden="true">Muestra</span>
        <Segmented label="Muestra" value={result.sample} options={SAMPLES} onChange={(sample) => onChange({ ...row, sample })} />
      </div>
      <div className="grid flex-none grid-cols-2 gap-2">
        {text('Valor', 'valueText', LAB_LIMITS.valueText, { ref: valueInput })}
        {text('Unidad', 'unit', LAB_LIMITS.unit)}
      </div>
      {ambiguity && <Question ambiguity={ambiguity} onChoose={(which) => onChange(resolveAmbiguity(result, which))} />}
      {row.refOptions && <Ranges row={row} onChoose={(choice) => onChange(chooseRange(row, choice))} />}
      {text('Referencia del laboratorio (copiala tal cual)', 'refText', LAB_LIMITS.refText, { 'aria-describedby': `${ids}ref` })}
      <div id={`${ids}ref`} className="flex flex-col gap-1">
        <p role="status" className="m-0 text-sm text-soft empty:hidden">{reading}</p>
        {row.refFrom && <p className="m-0 text-sm text-soft [overflow-wrap:anywhere]">{`Salió de: ${row.refFrom}`}</p>}
        <p className="m-0 text-sm text-muted">La app no pone rangos propios.</p>
      </div>
      {text('Marca o aviso del laboratorio (copialo tal cual)', 'labMark', LAB_LIMITS.labMark, { placeholder: 'Opcional', autoCapitalize: 'sentences' })}
      {marked && (
        <div role="group" aria-label="Tipo de marca" className={`${amber} flex-none`}>
          <p className="m-0 font-bold text-power">¿Es un aviso de alerta, o solo una marca como H, L o un asterisco?</p>
          {([[true, 'Es un aviso de alerta'], [false, 'Es solo una marca']] as const).map(([value, label]) => (
            <button key={label} type="button" aria-pressed={row.labAlert === value} onClick={() => onChange({ ...row, labAlert: value })} className={choice}>
              {row.labAlert === value && <span aria-hidden="true">✓ </span>}
              {label}
            </button>
          ))}
        </div>
      )}
      {warnings.length > 0 && (
        <ul role="status" className={`${amber} m-0 flex-none list-none text-sm font-semibold text-power`}>
          {warnings.map((found) => <li key={found.code}>{ISSUE_TEXT[found.code]}</li>)}
        </ul>
      )}
      {!!row.warnings?.length && (
        <ul className={`${amber} m-0 flex-none list-none text-sm font-semibold text-power`}>
          {row.warnings.map((warning) => <li key={warning.kind}>{warningText(warning)}</li>)}
        </ul>
      )}
      {onRemove && (
        <button type="button" onClick={onRemove} className="min-h-11 flex-none text-sm font-semibold text-warn">Borrar este resultado</button>
      )}
    </Sheet>
  )
}

/** The possible ranges from a PDF, with none chosen until the person taps. */
function Ranges({ row, onChoose }: { row: LabDraftRow; onChoose(choice: number): void }) {
  const title = '¿Con qué rango comparo?'
  const options = [...row.refOptions!.map(({ refText, from }) => (from ? `${from}: ${refText}` : refText)), 'No comparar']
  return (
    <div role="group" aria-label={title} className={`${amber} flex-none`}>
      <p className="m-0 font-bold text-power">{title}</p>
      {options.map((label, i) => {
        const value = i === row.refOptions!.length ? -1 : i
        return (
          <button key={i} type="button" aria-pressed={row.refChoice === value} onClick={() => onChoose(value)} className={choice}>
            {row.refChoice === value && <span aria-hidden="true">✓ </span>}
            {label}
          </button>
        )
      })}
    </div>
  )
}

function Question({ ambiguity, onChoose }: { ambiguity: RowAmbiguity; onChoose(which: 'larger' | 'smaller'): void }) {
  const title = `¿Qué número es ${ambiguity.token}?`
  return (
    <div role="group" aria-label={title} className={`${amber} flex-none`}>
      <p className="m-0 font-bold text-power">{title}</p>
      {ambiguity.options.map(({ choice: which }, i) => {
        // without thousands separators: they would be the same problem again
        const digits = formatNumber(ambiguity.values[i]).replace(/\./g, '')
        const words = numberWords(ambiguity.values[i])
        return (
          <button key={which} type="button" onClick={() => onChoose(which)} className={choice}>
            {words ? `${digits} (${words})` : digits}
          </button>
        )
      })}
      {ambiguity.both && <p className="m-0 text-sm text-powersoft">Vale también para la referencia.</p>}
    </div>
  )
}
