/** The name, the sample and the duplicates. */
import { textKey } from '../keys'
import type { LabSample } from '../types'
import { bare, type PrintedRow, type PrintedStudy } from './layout'
import type { PdfRow, PdfWarning } from './types'

/**
 * The names the app already uses, by exact study and row. Routine tests only: the repo is public and the list
 * must not tell what tests anyone had done.
 */
const TABLE: [study: string, row: string, name: string][] = [
  ['GLUCOSA EN SANGRE', 'RESULTADO', 'Glucosa'],
  ['UREA EN SANGRE', 'RESULTADO', 'Urea'],
  ['CREATININA EN SANGRE', 'CREATININA EN SUERO', 'Creatinina'],
  ['ACIDO URICO EN SANGRE', 'RESULTADO', 'Ácido úrico'],
  ['COLESTEROL TOTAL', 'RESULTADO', 'Colesterol total'],
  ['HEPATOGRAMA', 'COLESTEROL TOTAL', 'Colesterol total'],
  ['HEPATOGRAMA', 'ALBUMINA', 'Albúmina'],
  ['PROTEINOGRAMA EN SUERO', 'ALBÚMINA', 'Albúmina (proteinograma)'],
  ['COLESTEROL HDL', 'COLESTEROL HDL', 'Colesterol HDL'],
  ['COLESTEROL LDL', 'RESULTADO', 'Colesterol LDL'],
  ['TRIGLICERIDOS', 'RESULTADO', 'Triglicéridos'],
  ['HEMOGRAMA CON RECUENTO DE PLAQUETAS', 'Recuento de Leucocitos', 'Leucocitos'],
  ['HEMOGRAMA CON RECUENTO DE PLAQUETAS', 'RECUENTO DE PLAQUETAS', 'Plaquetas'],
  ['HIERRO (FERREMIA)', 'RESULTADO', 'Hierro'],
  ['CAPACIDAD DE UNION DE HIERRO SATURACION DE TRANSFERRINA', 'FERREMIA', 'Hierro'],
  ['FERRITINA', 'RESULTADO', 'Ferritina'],
  ['CIANOCOBALAMINA (VITAMINA B12)', 'RESULTADO', 'Vitamina B12'],
  ['HORMONA ESTIMULADORA DE TIROIDES (TSH)', 'RESULTADO', 'TSH'],
  ['CALCIFEROL (25 HIDROXI VITAMINA D3)', 'RESULTADO', '25-hidroxivitamina D'],
]
const KNOWN = new Map(TABLE.map(([study, row, name]) => [`${study}\n${row}`, name]))

/**
 * The names that are the same result whatever study they are in. Any other one may measure different
 * things in each study.
 */
const SAME_ANYWHERE = new Set(
  [...TABLE.map(([, , name]) => name), 'Proteínas totales', 'Bilirrubina total', 'Fosfatasa alcalina'].map(textKey),
)

const BLOOD_SECTORS = [
  'COAGULACION', 'DROGAS', 'ENDOCRINOLOGIA', 'HEMATOLOGIA', 'HEMOSTASIA', 'INMUNOLOGIA', 'MARCADORES', 'PROTEINAS',
  'QUIMICA CLINICA', 'QUIMICA ESPECIAL', 'SEROLOGIA', 'VITAMINAS',
]

function sampleOf({ sector, name }: PrintedStudy): { sample: LabSample; unknown: boolean } {
  if (sector === 'ORINAS') return { sample: 'orina', unknown: false }
  if (/orina/.test(textKey(name))) return { sample: 'orina', unknown: true }
  return BLOOD_SECTORS.includes(sector) ? { sample: 'sangre', unknown: false } : { sample: 'otra', unknown: true }
}

export interface Named {
  row: PdfRow
  /** The row's name as printed. */
  printed: string
}

/** The name and sample of each row. `values` already carries the value and the reference as they will be saved. */
export function nameRows(
  rows: PrintedRow[], sampleDays: Map<PrintedStudy, string>, day: string,
  values: (row: PrintedRow) => Pick<PdfRow, 'valueText' | 'refLines'>,
): Named[] {
  const withResult = new Set(rows.filter((row) => bare(row.name) === 'RESULTADO').map((row) => row.study))
  return rows.map((row) => {
    const { study } = row
    const printed = bare(row.name)
    const known = KNOWN.get(`${study.name}\n${printed}`)
    const name = known ?? (printed === 'RESULTADO' ? study.name : withResult.has(study) ? `${study.name} · ${printed}` : printed)
    const { sample, unknown } = sampleOf(study)
    const warnings: PdfWarning[] = []
    const sampled = sampleDays.get(study)
    if (sampled && sampled !== day) warnings.push({ kind: 'sample-date', day: sampled })
    if (row.secondLine !== undefined) warnings.push({ kind: 'second-line', text: row.secondLine })
    if (unknown) warnings.push({ kind: 'sample-unknown' })
    const unit = row.unit === undefined ? {} : { unit: row.unit }
    return { printed, row: { name, sample, ...values(row), ...unit, study: study.name, warnings } }
  })
}

/** What two rows have to share to be the same result repeated. */
const content = ({ valueText, unit, refLines, warnings }: PdfRow) => JSON.stringify([valueText, unit, refLines, warnings])

/**
 * Same name and sample. If it is an unambiguous name, or they are in the same study, and everything else matches, only
 * one remains; if it does not match, the first keeps the common name and the other carries its study (or the printed
 * name, if it is from the same one). A generic name that appears in different studies is not merged across them: all
 * of them carry the study. The ones that remain are flagged to be looked at.
 */
export function mergeRepeated(named: Named[]): { rows: PdfRow[]; merged: string[] } {
  const rows: PdfRow[] = []
  const merged: string[] = []
  const keyed = named.map((found) => ({ ...found, key: `${textKey(found.row.name)}|${found.row.sample}`, name: textKey(found.row.name) }))
  const studies = new Map<string, Set<string>>()
  for (const { key, row } of keyed) studies.set(key, (studies.get(key) ?? new Set()).add(row.study))
  const groups = new Map<string, { row: PdfRow; content: string }[]>()
  for (const { row, printed, key, name } of keyed) {
    const apart = studies.get(key)!.size > 1 && !SAME_ANYWHERE.has(name)
    const group = groups.get(key) ?? []
    const found = { row, content: content(row) }
    if (group.some((other) => other.content === found.content && (!apart || other.row.study === row.study))) {
      merged.push(row.name)
      continue
    }
    if (apart) row.name = `${row.name} (${row.study})`
    else if (group.length) row.name = row.study === group[0].row.study ? printed : `${row.name} (${row.study})`
    groups.set(key, [...group, found])
    rows.push(row)
  }
  for (const [of, group] of groups) {
    if (group.length < 2) continue
    const same = group.every((other) => other.content === group[0].content)
    for (const { row } of group) row.warnings.push({ kind: 'repeated', of, ...(same ? { same } : {}) })
  }
  return { rows, merged }
}
