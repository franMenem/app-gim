import { backupFileName } from '../domain/backup'
import { shareOrDownload } from '../lib/share'
import { exportBackup, markBackupDone } from './backupService'

export const BACKUP_DOWNLOADED_TEXT = 'Se descargó el respaldo. Guardalo en un lugar seguro.'

/**
 * Builds the full backup file. It is done BEFORE the tap (see `useBackupFile`): Safari only lets the share sheet
 * open if `navigator.share` is called within the tap, with no waits in between.
 */
export async function prepareBackup(): Promise<File> {
  const now = new Date()
  const backup = await exportBackup()
  return new File([JSON.stringify(backup)], backupFileName(now), { type: 'application/json' })
}

/**
 * Offers the already built file with the share sheet (or downloads it). Called directly from the tap:
 * the first thing it does is open the sheet, with no `await` before. Only if the file went out ('shared' or
 * 'downloaded') is the date of the last backup recorded; if cancelled nothing changes.
 */
export async function shareBackup(file: File): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const outcome = await shareOrDownload(file)
  if (outcome !== 'cancelled') await markBackupDone(new Date())
  return outcome
}
