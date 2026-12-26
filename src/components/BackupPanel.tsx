import { useRef, useState, type ChangeEvent } from 'react'
import { BACKUP_DOWNLOADED_TEXT, shareBackup } from '../data/backupActions'
import { importBackup, OpenSessionError } from '../data/backupService'
import { useCloud } from '../data/CloudProvider'
import { useBackupFile, useCloudStatus, useDataCounts, useMetaValue, useSnapshotFile } from '../data/hooks'
import { validateBackupText, type BackupV1 } from '../domain/backup'
import { daysSince, formatDaysAgo, plural } from '../lib/format'
import { NEW_VERSION_TEXT, NO_ACCESS_TEXT } from './cloudTexts'
import { OPEN_SESSION_TEXT } from './OpenSessionNote'

type Pending = { backup: BackupV1; counts: { routines: number; sessions: number; sets: number } }
type Message = { kind: 'ok' | 'error'; text: string }

/** Por qué no se puede restaurar si la sincronización previa no salió. */
const RESTORE_BLOCKED = {
  offline: 'Para restaurar con la nube conectada hace falta señal',
  no_access: NO_ACCESS_TEXT,
  update_required: NEW_VERSION_TEXT,
  server_error: 'El servidor no respondió. No se cambió nada. Probá de nuevo.',
}

export function BackupPanel({ blocked, blockedNoteId }: { blocked: boolean; blockedNoteId?: string }) {
  const lastBackupAt = useMetaValue('lastBackupAt')
  const current = useDataCounts()
  const backupFile = useBackupFile()
  const cloud = useCloud()
  const connected = useCloudStatus()?.connected
  // la copia previa solo existe si este dispositivo estuvo conectado alguna vez
  const wasConnected = Boolean(useSnapshotFile())
  const fileInput = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<Pending>()
  const [message, setMessage] = useState<Message>()
  const [busy, setBusy] = useState(false)

  /** Va directo desde el toque: el archivo ya está armado y `shareBackup` abre la hoja de compartir sin esperar nada. */
  function doBackup() {
    if (busy || !backupFile) return
    setBusy(true)
    setMessage(undefined)
    shareBackup(backupFile)
      .then((outcome) => {
        if (outcome === 'downloaded') setMessage({ kind: 'ok', text: BACKUP_DOWNLOADED_TEXT })
      })
      .catch(() => setMessage({ kind: 'error', text: 'No se pudo hacer el respaldo. Probá de nuevo.' }))
      .finally(() => setBusy(false))
  }

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return
    setMessage(undefined)
    setPending(undefined)
    try {
      const result = validateBackupText(await file.text())
      if (result.ok) setPending({ backup: result.backup, counts: result.counts })
      else setMessage({ kind: 'error', text: result.message })
    } catch {
      setMessage({ kind: 'error', text: 'No se pudo leer el archivo.' })
    } finally {
      input.value = ''
    }
  }

  async function restore(backup: BackupV1) {
    if (busy || blocked) return
    setBusy(true)
    setMessage(undefined)
    try {
      // con la nube conectada primero se baja todo: lo que este dispositivo no tiene reaparecería después
      const before = await cloud.syncNow()
      if (before !== 'ok' && before !== 'not_connected') return setMessage({ kind: 'error', text: RESTORE_BLOCKED[before] })
      await importBackup(backup)
      setPending(undefined)
      setMessage({ kind: 'ok', text: 'Listo: se restauraron tus datos.' })
      // y después se sube lo restaurado; si no sale ahora, queda pendiente
      if (before === 'ok') void cloud.syncNow().catch(() => undefined)
    } catch (error) {
      setMessage({ kind: 'error', text: error instanceof OpenSessionError ? OPEN_SESSION_TEXT : 'No se pudo restaurar el respaldo. No se cambió nada.' })
    } finally {
      setBusy(false)
    }
  }

  const status =
    lastBackupAt === undefined
      ? ' '
      : lastBackupAt === null
        ? 'Nunca hiciste un respaldo'
        : `Último respaldo: ${formatDaysAgo(daysSince(lastBackupAt, new Date()))}`

  return (
    <section aria-labelledby="respaldo-titulo" className="flex flex-col gap-2.5 rounded-2xl border border-line bg-surface p-3.5">
      <h2 id="respaldo-titulo" className="m-0 text-[17px] font-bold">Respaldo</h2>
      <p className="m-0 text-sm text-muted">
        Guardá una copia de todo (rutinas, sesiones y series) por si cambiás de teléfono o se borra la app.
      </p>
      <p className="m-0 text-sm font-semibold text-soft">{status}</p>

      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={busy || !backupFile} onClick={doBackup} className="h-11 rounded-[10px] bg-accent text-sm font-bold text-onaccent disabled:opacity-40">
          {backupFile === undefined ? 'Preparando…' : 'Hacer respaldo'}
        </button>
        <button
          type="button"
          disabled={blocked || busy}
          aria-describedby={blocked ? blockedNoteId : undefined}
          onClick={() => fileInput.current?.click()}
          className="h-11 rounded-[10px] border border-line text-sm font-semibold disabled:opacity-40"
        >
          Restaurar respaldo
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          aria-label="Archivo de respaldo"
          disabled={blocked}
          onChange={onFile}
          className="hidden"
          tabIndex={-1}
        />
      </div>

      {backupFile === null && <p role="alert" className="m-0 text-sm font-semibold text-warn">No se pudo preparar el respaldo. Cerrá y volvé a abrir la app.</p>}

      {message && (
        <p role={message.kind === 'error' ? 'alert' : 'status'} className={`m-0 rounded-xl px-3.5 py-3 text-sm font-semibold ${message.kind === 'ok' ? 'bg-donebg text-done' : 'bg-warnbg text-warn'}`}>
          {message.text}
        </p>
      )}

      {pending && (
        <div className="flex flex-col gap-2 rounded-xl bg-warnbg p-3.5">
          <p className="m-0 text-sm font-semibold text-warn">
            El respaldo tiene {plural(pending.counts.routines, 'rutina', 'rutinas')}, {plural(pending.counts.sessions, 'sesión', 'sesiones')} y {plural(pending.counts.sets, 'serie', 'series')}.
          </p>
          {current && (
            <p className="m-0 text-sm font-semibold text-warn">
              Hoy tenés en el teléfono {plural(current.routines, 'rutina', 'rutinas')}, {plural(current.sessions, 'sesión', 'sesiones')} y {plural(current.sets, 'serie', 'series')}.
            </p>
          )}
          <p className="m-0 text-[13px] text-warn/80">
            {connected
              ? 'Al restaurarlo se reemplazan los datos en todos tus dispositivos. No se mezclan.'
              : `Al restaurarlo se reemplazan todos los datos que hay ahora en este teléfono. ${wasConnected ? 'Cuando vuelvas a conectar la nube, se suman los datos que haya ahí.' : 'No se mezclan.'}`}
          </p>
          <button type="button" disabled={busy || blocked || !current} onClick={() => restore(pending.backup)} className="h-12 rounded-xl bg-warn font-bold text-ground disabled:opacity-40">
            Reemplazar todos mis datos
          </button>
          <button type="button" onClick={() => setPending(undefined)} className="h-11 font-semibold text-soft">
            Cancelar
          </button>
        </div>
      )}
    </section>
  )
}
