import { backupFileName } from '../domain/backup'
import { shareOrDownload } from '../lib/share'
import { exportBackup, markBackupDone } from './backupService'

/**
 * Arma el respaldo completo y lo ofrece con la hoja de compartir (o lo descarga). Solo si el archivo
 * salió ('shared' o 'downloaded') se anota la fecha del último respaldo; si se cancela no cambia nada.
 */
export async function makeBackup(): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const now = new Date()
  const backup = await exportBackup()
  const file = new File([JSON.stringify(backup)], backupFileName(now), { type: 'application/json' })
  const outcome = await shareOrDownload(file)
  if (outcome !== 'cancelled') await markBackupDone(new Date())
  return outcome
}
