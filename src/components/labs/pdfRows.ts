/** What the entry form does with the extra fields of a row read from a PDF. */
import type { LabDraftRow } from '../../data/repositories'
import type { PdfWarning } from '../../domain/labs/pdf/types'
import { formatDay } from '../../domain/labs/format'

export function warningText(warning: PdfWarning): string {
  switch (warning.kind) {
    case 'sample-date': return `El laboratorio indica muestra del ${formatDay(warning.day)}.`
    case 'second-line': return `El informe agrega: «${warning.text}».`
    case 'repeated': return warning.same ? 'Está en más de un estudio con el mismo nombre.' : 'Aparece dos veces con datos distintos.'
    case 'sample-unknown': return 'Revisá si es de sangre, orina u otra muestra.'
  }
}

/** It has several ranges and no choice has been made yet. */
const pendingRange = (row: LabDraftRow) => !!row.refOptions && row.refChoice === undefined

export const needsLook = (row: LabDraftRow) => pendingRange(row) || !!row.warnings?.length

export const lookReasons = (row: LabDraftRow) => [
  ...(pendingRange(row) ? ['Elegí qué rango usar. Si no, no se compara.'] : []),
  ...(row.warnings ?? []).map(warningText),
]

/** The rows without that one. The one left without its pair loses the duplicate warning. */
export function removeRow(rows: LabDraftRow[], id: string): LabDraftRow[] {
  const rest = rows.filter((row) => row.id !== id)
  const count = new Map<string, number>()
  for (const row of rest) {
    for (const warning of row.warnings ?? []) if (warning.kind === 'repeated') count.set(warning.of, (count.get(warning.of) ?? 0) + 1)
  }
  const alone = (warning: PdfWarning) => warning.kind === 'repeated' && count.get(warning.of) === 1
  return rest.map((row) => (row.warnings?.some(alone) ? { ...row, warnings: row.warnings.filter((warning) => !alone(warning)) } : row))
}

/** `choice`: the index of the option, or -1 to not compare. */
export function chooseRange(row: LabDraftRow, choice: number): LabDraftRow {
  const refFull = row.refFull ?? row.refText
  const option = row.refOptions?.[choice]
  return { ...row, refChoice: choice, refFull, refText: option ? option.refText : refFull, refFrom: option?.from }
}

/** With the reference typed by hand, what was known about it no longer holds. */
export function withoutRange(row: LabDraftRow): LabDraftRow {
  if (!row.refOptions && !row.refFrom) return row
  const { refOptions, refChoice, refFull, refFrom, ...rest } = row
  return rest
}

/** By study, in the order each one appears; what was added by hand has none. */
export function byStudy(rows: LabDraftRow[]): Array<[string, LabDraftRow[]]> {
  const groups = new Map<string, LabDraftRow[]>()
  for (const row of rows) {
    const study = row.study ?? ''
    const group = groups.get(study)
    if (group) group.push(row)
    else groups.set(study, [row])
  }
  return [...groups]
}
