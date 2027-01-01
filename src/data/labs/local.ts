/**
 * What of the lab reports stays only on the phone: the draft and the internal copies. A deleted lab report has to
 * leave those too.
 */
import type { GymDb } from '../db'
import type { BackupV1 } from '../../domain/backup'
import type { LabDraft } from '../repositories'
import type { Change } from '../sync/protocol'

/** In `meta`, which is not synced nor goes into the backup, and which restoring empties: one per account and phone. */
export const LAB_DRAFT_KEY = 'labDraft'

export async function readLabDraft(db: GymDb): Promise<LabDraft | undefined> {
  const stored = await db.meta.get(LAB_DRAFT_KEY)
  try {
    return stored && (JSON.parse(stored.value) as LabDraft)
  } catch {
    return undefined
  }
}

/**
 * Removes those lab reports (without `ids`, all) from the internal copies, and the draft that edits them (without
 * `ids`, whatever there is). Runs inside a transaction with `snapshots` and `meta`.
 */
export async function forgetLabReports(db: GymDb, ids?: ReadonlySet<string>): Promise<void> {
  if (ids?.size === 0) return
  const gone = (id: string) => ids === undefined || ids.has(id)
  for (const copy of await db.snapshots.toArray()) {
    let backup: Partial<BackupV1>
    try {
      backup = JSON.parse(copy.json) as Partial<BackupV1>
    } catch {
      continue
    }
    const found = backup.labReports
    if (!found?.some(report => gone(report.id))) continue
    const kept = found.filter(report => !gone(report.id))
    // with none left the whole table goes: empty, restoring the copy would delete the lab reports of that moment
    await db.snapshots.put({ ...copy, json: JSON.stringify({ ...backup, labReports: kept.length ? kept : undefined }) })
  }
  const draft = ids === undefined ? undefined : await readLabDraft(db)
  if (ids === undefined || (draft?.reportId !== undefined && ids.has(draft.reportId))) await db.meta.delete(LAB_DRAFT_KEY)
}

/**
 * The same with the deletions that came from another device. Those that lost to an edit of one's own left the row
 * here and do not count. Runs inside the transaction that applies them.
 */
export async function forgetRemoteLabDeletes(db: GymDb, changes: Change[]): Promise<void> {
  const deleted = changes.flatMap(change => (change.table === 'labReports' && change.op === 'delete' ? [change.id] : []))
  if (deleted.length === 0) return
  const kept = await db.labReports.bulkGet(deleted)
  await forgetLabReports(db, new Set(deleted.filter((_, i) => kept[i] === undefined)))
}
