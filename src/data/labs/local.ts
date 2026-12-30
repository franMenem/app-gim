/**
 * Lo de los análisis que queda solo en el teléfono: el borrador y las copias internas. Un análisis borrado tiene que
 * irse también de ahí.
 */
import type { GymDb } from '../db'
import type { BackupV1 } from '../../domain/backup'
import type { LabDraft } from '../repositories'
import type { Change } from '../sync/protocol'

/** En `meta`, que no se sincroniza ni va al respaldo, y que restaurar vacía: uno por cuenta y teléfono. */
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
 * Saca esos análisis (sin `ids`, todos) de las copias internas, y el borrador que los edita (sin `ids`, el que haya).
 * Va dentro de una transacción con `snapshots` y `meta`.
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
    // sin ninguno se va la tabla entera: vacía, restaurar la copia borraría los análisis de ese momento
    await db.snapshots.put({ ...copy, json: JSON.stringify({ ...backup, labReports: kept.length ? kept : undefined }) })
  }
  const draft = ids === undefined ? undefined : await readLabDraft(db)
  if (ids === undefined || (draft?.reportId !== undefined && ids.has(draft.reportId))) await db.meta.delete(LAB_DRAFT_KEY)
}

/**
 * Lo mismo con los borrados que llegaron de otro dispositivo. Los que perdieron contra una edición propia dejaron la
 * fila acá y no cuentan. Va dentro de la transacción que los aplica.
 */
export async function forgetRemoteLabDeletes(db: GymDb, changes: Change[]): Promise<void> {
  const deleted = changes.flatMap(change => (change.table === 'labReports' && change.op === 'delete' ? [change.id] : []))
  if (deleted.length === 0) return
  const kept = await db.labReports.bulkGet(deleted)
  await forgetLabReports(db, new Set(deleted.filter((_, i) => kept[i] === undefined)))
}
