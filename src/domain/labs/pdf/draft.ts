/** The draft the entry screen uses, with the choice of sex already applied. */
import { newId } from '../../../lib/id'
import { resolveReference } from './references'
import type { PdfDraft, PdfDraftRow, PdfReading, SexChoice } from './types'

export function draftFromPdf({ day, read, merged, needsSex, rows }: PdfReading, sex: SexChoice): PdfDraft {
  const results = rows.map(({ refLines, warnings, ...row }): PdfDraftRow => ({
    id: newId(),
    ...row,
    ...resolveReference(refLines, sex, row.unit),
    ...(warnings.length ? { warnings } : {}),
  }))
  return { day, source: 'pdf', results, ...(needsSex ? { sex } : {}), pdf: { read, loaded: results.length, merged } }
}
