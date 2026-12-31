/** Lo que la carga hace con los campos de más de un renglón leído de un PDF. */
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

/** Trae varios rangos y todavía no se dijo qué hacer. */
const pendingRange = (row: LabDraftRow) => !!row.refOptions && row.refChoice === undefined

export const needsLook = (row: LabDraftRow) => pendingRange(row) || !!row.warnings?.length

export const lookReasons = (row: LabDraftRow) => [
  ...(pendingRange(row) ? ['Elegí qué rango usar. Si no, no se compara.'] : []),
  ...(row.warnings ?? []).map(warningText),
]

/** Los renglones sin ese. Al que se queda sin su par se le va el aviso de repetido. */
export function removeRow(rows: LabDraftRow[], id: string): LabDraftRow[] {
  const rest = rows.filter((row) => row.id !== id)
  const count = new Map<string, number>()
  for (const row of rest) {
    for (const warning of row.warnings ?? []) if (warning.kind === 'repeated') count.set(warning.of, (count.get(warning.of) ?? 0) + 1)
  }
  const alone = (warning: PdfWarning) => warning.kind === 'repeated' && count.get(warning.of) === 1
  return rest.map((row) => (row.warnings?.some(alone) ? { ...row, warnings: row.warnings.filter((warning) => !alone(warning)) } : row))
}

/** `choice`: el índice de la opción, o -1 para no comparar. */
export function chooseRange(row: LabDraftRow, choice: number): LabDraftRow {
  const refFull = row.refFull ?? row.refText
  const option = row.refOptions?.[choice]
  return { ...row, refChoice: choice, refFull, refText: option ? option.refText : refFull, refFrom: option?.from }
}

/** Con la referencia escrita a mano, lo que se sabía de ella ya no vale. */
export function withoutRange(row: LabDraftRow): LabDraftRow {
  if (!row.refOptions && !row.refFrom) return row
  const { refOptions, refChoice, refFull, refFrom, ...rest } = row
  return rest
}

/** Por estudio, en el orden en que aparece cada uno; lo agregado a mano no tiene. */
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
