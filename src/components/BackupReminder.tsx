import { useState } from 'react'
import { makeBackup } from '../data/backupActions'
import { useBackupReminder } from '../data/hooks'
import { daysSince, plural } from '../lib/format'

/** Aviso de Inicio: pasó una semana sin respaldo y hubo sesiones nuevas (la regla vive en `backupReminderDue`). */
export function BackupReminder() {
  const due = useBackupReminder()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  if (!due) return null

  async function backup() {
    if (busy) return
    setBusy(true)
    setFailed(false)
    try {
      await makeBackup()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  const message = due.lastBackupAt
    ? `Hace ${plural(daysSince(due.lastBackupAt, new Date()), 'día', 'días')} que no hacés un respaldo`
    : 'Todavía no hiciste ningún respaldo'

  return (
    <section aria-label="Recordatorio de respaldo" className="flex flex-col gap-2 rounded-2xl bg-powerbg p-3.5">
      <p className="m-0 text-[15px] font-semibold text-power">{message}</p>
      <p className="m-0 text-sm text-powersoft">Si se borra la app o perdés el teléfono, se pierde tu historial.</p>
      {failed && <p role="alert" className="m-0 text-sm font-semibold text-warn">No se pudo hacer el respaldo. Probá de nuevo.</p>}
      <button type="button" disabled={busy} onClick={backup} className="h-11 rounded-[10px] bg-power text-sm font-bold text-ground disabled:opacity-40">
        Hacer respaldo
      </button>
    </section>
  )
}
