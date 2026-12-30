import type { GymDb } from '../db'
import { newId } from '../../lib/id'
import type { LabReport, LabResult } from '../../domain/labs/types'
import { LabChangedError, LabGoneError, LabRemoveAllError } from '../labs/errors'
import { forgetLabReports, LAB_DRAFT_KEY, readLabDraft } from '../labs/local'
import type { LabData, LabRepo } from '../repositories'
import { readNotes } from '../sync/outbox'
import { nextStamp, trackDelete, trackPut } from '../sync/track'

/** Sin los textos vacíos ni los campos que no vinieron: la sincronización no acepta `null`. */
const compact = <T extends object>(row: T): T =>
  Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined && value !== '')) as T

const trimmed = (text: string | undefined) => text?.trim()

/** Solo lo que es del análisis: lo que la pantalla guarde de más en el borrador no viaja. */
function clean({ day, lab, note, source, results }: LabData): LabData {
  return compact({
    day, source, lab: trimmed(lab), note: trimmed(note),
    results: results.map(({ id, name, sample, valueText, unit, refText, labMark, labAlert }): LabResult => compact({
      id, sample, name: name.trim(), valueText: valueText.trim(), unit: trimmed(unit), refText: trimmed(refText),
      labMark: trimmed(labMark), labAlert: trimmed(labMark) ? labAlert : undefined,
    })),
  })
}

/** Por fecha de extracción y, si coincide, por fecha de carga; lo más nuevo primero. */
const newestFirst = (a: LabReport, b: LabReport) =>
  b.day.localeCompare(a.day) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)

export function createLabRepo(db: GymDb): LabRepo {
  /** Todo lo que toca borrar o guardar un análisis. */
  const writing = <T>(run: () => Promise<T>) => db.transaction('rw', [db.labReports, db.outbox, db.meta, db.snapshots], run)

  /** El borrador se va al guardar lo que se estaba cargando; el de otra carga queda. */
  async function dropDraft(reportId: string | undefined): Promise<void> {
    const draft = await readLabDraft(db)
    if (draft && draft.reportId === reportId) await db.meta.delete(LAB_DRAFT_KEY)
  }

  async function put(report: LabReport): Promise<LabReport> {
    await db.labReports.put(report)
    await trackPut(db, 'labReports', [report])
    return report
  }

  return {
    list: async () => (await db.labReports.toArray()).sort(newestFirst),

    get: id => db.labReports.get(id),

    save: data => writing(async () => {
      const createdAt = new Date().toISOString()
      const report = await put({ ...clean(data), id: newId(), createdAt, updatedAt: await nextStamp(db) })
      await dropDraft(undefined)
      return report
    }),

    update: (id, data, baseUpdatedAt) => writing(async () => {
      const stored = await db.labReports.get(id)
      if (!stored) throw new LabGoneError()
      if (stored.updatedAt !== baseUpdatedAt) throw new LabChangedError()
      const report = await put({ ...clean(data), id, createdAt: stored.createdAt, updatedAt: await nextStamp(db) })
      await dropDraft(id)
      return report
    }),

    remove: id => writing(async () => {
      if (await db.labReports.get(id)) {
        await db.labReports.delete(id)
        await trackDelete(db, 'labReports', [{ id, updatedAt: await nextStamp(db) }])
      }
      await forgetLabReports(db, new Set([id]))
    }),

    async removeAll(sync) {
      // primero se baja lo cargado en otro dispositivo, para borrarlo también
      const outcome = await sync()
      if (outcome !== 'ok' && outcome !== 'not_connected') throw new LabRemoveAllError(outcome)
      await writing(async () => {
        const ids = (await db.labReports.toCollection().primaryKeys()) as string[]
        const updatedAt = await nextStamp(db)
        await db.labReports.clear()
        await trackDelete(db, 'labReports', ids.map(id => ({ id, updatedAt })))
        await forgetLabReports(db)
      })
    },

    async draft() {
      const draft = await readLabDraft(db)
      if (!draft) return undefined
      if (draft.reportId === undefined) return { draft, report: 'new' }
      const stored = await db.labReports.get(draft.reportId)
      return { draft, report: !stored ? 'gone' : stored.updatedAt === draft.baseUpdatedAt ? 'same' : 'changed' }
    },

    saveDraft: draft => db.transaction('rw', db.labReports, db.meta, async () => {
      // un guardado automático que llega tarde no puede volver a dejar valores de un análisis borrado
      if (draft.reportId !== undefined && !(await db.labReports.get(draft.reportId))) throw new LabGoneError()
      await db.meta.put({ key: LAB_DRAFT_KEY, value: JSON.stringify(draft) })
    }),

    discardDraft: () => db.meta.delete(LAB_DRAFT_KEY),

    blockedIds: async () =>
      (await readNotes(db, ['labReports'])).flatMap(note => (note.blocked === undefined ? [] : [note.id])),
  }
}
