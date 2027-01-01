import { useState } from 'react'
import { BACKUP_DOWNLOADED_TEXT, shareBackup } from '../data/backupActions'
import { useBackupFile, useBackupReminder, useDataCounts } from '../data/hooks'
import { daysSince, plural } from '../lib/format'

/**
 * "Inicio" notice: a week went by without a backup and there were new sessions (the rule lives in `backupReminderDue`).
 */
export function BackupReminder() {
  const due = useBackupReminder()
  // After downloading the file the notice no longer applies, but the message about what to do with it has to stay.
  const [downloaded, setDownloaded] = useState(false)

  if (downloaded) {
    return (
      <p role="status" className="m-0 rounded-2xl bg-donebg p-3.5 text-[15px] font-semibold text-done">
        {BACKUP_DOWNLOADED_TEXT}
      </p>
    )
  }
  if (!due) return null
  return <ReminderCard lastBackupAt={due.lastBackupAt} onDownloaded={() => setDownloaded(true)} />
}

/** The card builds the file in advance (it only exists when a backup reminder is due, not on every "Inicio"). */
function ReminderCard({ lastBackupAt, onDownloaded }: { lastBackupAt?: string; onDownloaded: () => void }) {
  const file = useBackupFile()
  const hasLabs = (useDataCounts()?.labs ?? 0) > 0
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  /**
   * It goes straight from the tap: the file is already built and `shareBackup` opens the share sheet without waiting.
   */
  function backup() {
    if (busy || !file) return
    setBusy(true)
    setFailed(false)
    shareBackup(file)
      .then((outcome) => { if (outcome === 'downloaded') onDownloaded() })
      .catch(() => setFailed(true))
      .finally(() => setBusy(false))
  }

  const message = lastBackupAt
    ? `Hace ${plural(daysSince(lastBackupAt, new Date()), 'día', 'días')} que no hacés un respaldo`
    : 'Todavía no hiciste ningún respaldo'

  return (
    <section aria-label="Recordatorio de respaldo" className="flex flex-col gap-2 rounded-2xl bg-powerbg p-3.5">
      <p className="m-0 text-[15px] font-semibold text-power">{message}</p>
      <p className="m-0 text-sm text-powersoft">Si se borra la app o perdés el teléfono, se pierde tu historial.</p>
      {hasLabs && <p className="m-0 text-sm text-powersoft">Incluye tus análisis. Guardalo en un lugar seguro.</p>}
      {(failed || file === null) && <p role="alert" className="m-0 text-sm font-semibold text-warn">No se pudo hacer el respaldo. Probá de nuevo.</p>}
      <button type="button" disabled={busy || !file} onClick={backup} className="h-11 rounded-[10px] bg-power text-sm font-bold text-ground disabled:opacity-40">
        {file === undefined ? 'Preparando…' : 'Hacer respaldo'}
      </button>
    </section>
  )
}
