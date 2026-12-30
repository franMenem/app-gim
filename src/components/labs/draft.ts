/** La carga sin terminar, vista desde las pantallas. */
import type { LabDraft, LabDraftRow } from '../../data/repositories'
import type { LabReport, LabResult } from '../../domain/labs/types'

export const asResult = (row: LabDraftRow): LabResult =>
  ({ ...row, name: row.name ?? '', sample: row.sample ?? 'sangre', valueText: row.valueText ?? '' })

export const rowHasContent = (row: LabDraftRow) =>
  [row.name, row.valueText, row.unit, row.refText, row.labMark].some((text) => !!text?.trim())

/** Si hay algo que valga la pena conservar de un análisis nuevo. */
export const draftHasContent = ({ day, lab, note, results }: LabDraft) =>
  !!(day || lab?.trim() || note?.trim()) || results.some(rowHasContent)

export const draftFrom = ({ id, updatedAt, day, lab, note, source, results }: LabReport): LabDraft =>
  ({ reportId: id, baseUpdatedAt: updatedAt, day, lab, note, source, results })

export const draftPath = ({ reportId }: LabDraft) => (reportId ? `/analisis/${reportId}/editar` : '/analisis/nuevo')
