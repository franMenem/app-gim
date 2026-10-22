import { backupFileName } from '../domain/backup'
import { shareOrDownload } from '../lib/share'
import { exportBackup, markBackupDone } from './backupService'

export const BACKUP_DOWNLOADED_TEXT = 'Se descargó el respaldo. Guardalo en un lugar seguro.'

/**
 * Arma el archivo del respaldo completo. Se hace ANTES del toque (ver `useBackupFile`): Safari solo deja abrir
 * la hoja de compartir si `navigator.share` se llama dentro del toque, sin esperas de por medio.
 */
export async function prepareBackup(): Promise<File> {
  const now = new Date()
  const backup = await exportBackup()
  return new File([JSON.stringify(backup)], backupFileName(now), { type: 'application/json' })
}

/**
 * Ofrece el archivo ya armado con la hoja de compartir (o lo descarga). Se llama directo desde el toque:
 * lo primero que hace es abrir la hoja, sin ningún `await` antes. Solo si el archivo salió ('shared' o
 * 'downloaded') se anota la fecha del último respaldo; si se cancela no cambia nada.
 */
export async function shareBackup(file: File): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const outcome = await shareOrDownload(file)
  if (outcome !== 'cancelled') await markBackupDone(new Date())
  return outcome
}
