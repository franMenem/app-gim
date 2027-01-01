/** The unfinished entry, as seen from the screens. */
import type { LabDraft, LabDraftRow } from '../../data/repositories'
import type { LabReport, LabResult } from '../../domain/labs/types'

export const asResult = (row: LabDraftRow): LabResult =>
  ({ ...row, name: row.name ?? '', sample: row.sample ?? 'sangre', valueText: row.valueText ?? '' })

export const rowHasContent = (row: LabDraftRow) =>
  [row.name, row.valueText, row.unit, row.refText, row.labMark].some((text) => !!text?.trim())

/** Whether there is anything worth keeping of a new report. */
export const draftHasContent = ({ day, lab, note, results }: LabDraft) =>
  !!(day || lab?.trim() || note?.trim()) || results.some(rowHasContent)

export const draftFrom = ({ id, updatedAt, day, lab, note, source, results }: LabReport): LabDraft =>
  ({ reportId: id, baseUpdatedAt: updatedAt, day, lab, note, source, results })

export const draftPath = ({ reportId }: LabDraft) => (reportId ? `/analisis/${reportId}/editar` : '/analisis/nuevo')
