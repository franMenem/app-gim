import type { GymDb } from '../db'
import { newId } from '../../lib/id'
import type { LabReport, LabResult } from '../../domain/labs/types'
import { LabChangedError, LabGoneError, LabRemoveAllError } from '../labs/errors'
import { forgetLabReports, LAB_DRAFT_KEY, readLabDraft } from '../labs/local'
import type { LabData, LabRepo } from '../repositories'
import { readNotes } from '../sync/outbox'
import { nextStamp, trackDelete, trackPut } from '../sync/track'

/** Without the empty texts or the fields that did not come: sync does not accept `null`. */
const compact = <T extends object>(row: T): T =>
  Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined && value !== '')) as T

const trimmed = (text: string | undefined) => text?.trim()

/** Only what belongs to the lab report: whatever extra the screen keeps in the draft does not travel. */
function clean({ day, lab, note, source, results }: LabData): LabData {
  return compact({
    day, source, lab: trimmed(lab), note: trimmed(note),
    results: results.map(({ id, name, sample, valueText, unit, refText, labMark, labAlert }): LabResult => compact({
      id, sample, name: name.trim(), valueText: valueText.trim(), unit: trimmed(unit), refText: trimmed(refText),
      labMark: trimmed(labMark), labAlert: trimmed(labMark) ? labAlert : undefined,
    })),
  })
}

/** By sample date and, if equal, by entry date; newest first. */
const newestFirst = (a: LabReport, b: LabReport) =>
  b.day.localeCompare(a.day) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)

export function createLabRepo(db: GymDb): LabRepo {
  /** Everything that deleting or saving a lab report touches. */
  const writing = <T>(run: () => Promise<T>) => db.transaction('rw', [db.labReports, db.outbox, db.meta, db.snapshots], run)

  /** The draft goes away on saving what was being entered; another entry's draft stays. */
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
      // first what was entered on another device is downloaded, to delete it too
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
      // an autosave that arrives late cannot put back values of a deleted lab report
      if (draft.reportId !== undefined && !(await db.labReports.get(draft.reportId))) throw new LabGoneError()
      await db.meta.put({ key: LAB_DRAFT_KEY, value: JSON.stringify(draft) })
    }),

    discardDraft: () => db.meta.delete(LAB_DRAFT_KEY),

    blockedIds: async () =>
      (await readNotes(db, ['labReports'])).flatMap(note => (note.blocked === undefined ? [] : [note.id])),
  }
}
