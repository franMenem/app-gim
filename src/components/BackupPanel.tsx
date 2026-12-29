import { useRef, useState, type ChangeEvent } from 'react'
import { BACKUP_DOWNLOADED_TEXT, shareBackup } from '../data/backupActions'
import { importBackup, OpenSessionError } from '../data/backupService'
import { useAccount } from '../data/CloudProvider'
import { useBackupFile, useDataCounts, useMetaValue } from '../data/hooks'
import { validateBackupText, type BackupV1 } from '../domain/backup'
import { formatInt } from '../domain/food/numbers'
import { daysSince, formatDaysAgo, plural } from '../lib/format'
import { NEW_VERSION_TEXT, NO_ACCESS_TEXT } from './cloudTexts'
import { ListCard, ListRow } from './ListCard'
import { OPEN_SESSION_TEXT } from './OpenSessionNote'

type Pending = { backup: BackupV1; counts: { routines: number; sessions: number; sets: number } }
type Message = { kind: 'ok' | 'error'; text: string }

/** "1 rutina, 2 sesiones y 3 series"; con `entries`, las comidas anotadas al final. */
function countsText({ routines, sessions, sets }: Pending['counts'], entries?: number): string {
  const parts = [plural(routines, 'rutina', 'rutinas'), plural(sessions, 'sesión', 'sesiones'), plural(sets, 'serie', 'series')]
  if (entries !== undefined) parts.push(`${formatInt(entries)} ${entries === 1 ? 'comida anotada' : 'comidas anotadas'}`)
  const last = parts.pop()
  return `${parts.join(', ')} y ${last}`
}

/** Por qué no se puede restaurar si la sincronización previa no salió. */
const RESTORE_BLOCKED = {
  offline: 'Para restaurar con tu cuenta hace falta señal',
  no_access: NO_ACCESS_TEXT,
  update_required: NEW_VERSION_TEXT,
  server_error: 'El servidor no respondió. No se cambió nada. Probá de nuevo.',
}

export function BackupPanel({ blocked, blockedNoteId }: { blocked: boolean; blockedNoteId?: string }) {
  const lastBackupAt = useMetaValue('lastBackupAt')
  const current = useDataCounts()
  const backupFile = useBackupFile()
  const cloud = useAccount()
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
      // con cuenta primero se baja todo: lo que este dispositivo no tiene reaparecería después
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

  // un respaldo de antes de Comida no la trae, y entonces no se toca; sin comida en ningún lado no hace falta nombrarla
  const brought = pending?.backup.foodEntries
  const keepsFood = pending !== undefined && brought === undefined
  const countsFood = brought !== undefined && (brought.length > 0 || (current?.entries ?? 0) > 0)

  const detail =
    backupFile === undefined
      ? 'Preparando…'
      : lastBackupAt === undefined
        ? undefined
        : lastBackupAt === null
          ? 'Nunca hiciste uno'
          : `Último: ${formatDaysAgo(daysSince(lastBackupAt, new Date()))}`

  return (
    <section aria-labelledby="respaldo-titulo" className="flex flex-col gap-2.5">
      <h2 id="respaldo-titulo" className="m-0 font-display text-[15px] font-semibold uppercase tracking-[0.09em] text-muted">Respaldo</h2>
      <ListCard>
        <ListRow label="Hacer respaldo" detail={detail} chevron disabled={busy || !backupFile} onClick={doBackup} />
        <ListRow
          label="Restaurar respaldo"
          detail="Reemplaza todos tus datos"
          chevron
          disabled={blocked || busy}
          describedBy={blocked ? blockedNoteId : undefined}
          onClick={() => fileInput.current?.click()}
        />
      </ListCard>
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

      {backupFile === null && <p role="alert" className="m-0 text-sm font-semibold text-warn">No se pudo preparar el respaldo. Cerrá y volvé a abrir la app.</p>}

      {message && (
        <p role={message.kind === 'error' ? 'alert' : 'status'} className={`m-0 rounded-xl px-3.5 py-3 text-sm font-semibold ${message.kind === 'ok' ? 'bg-donebg text-done' : 'bg-warnbg text-warn'}`}>
          {message.text}
        </p>
      )}

      {pending && (
        <div className="flex flex-col gap-2 rounded-xl bg-warnbg p-3.5">
          <p className="m-0 text-sm font-semibold text-warn">
            El respaldo tiene {countsText(pending.counts, countsFood ? brought.length : undefined)}.
          </p>
          {current && (
            <p className="m-0 text-sm font-semibold text-warn">
              Hoy tenés en el teléfono {countsText(current, countsFood ? current.entries : undefined)}.
            </p>
          )}
          {keepsFood && <p className="m-0 text-sm font-semibold text-warn">Lo que anotaste en Comida queda como está.</p>}
          <p className="m-0 text-[13px] text-warn/80">
            {keepsFood ? 'Se reemplazan los demás datos en todos tus dispositivos.' : 'Al restaurarlo se reemplazan los datos en todos tus dispositivos. No se mezclan.'}
          </p>
          <button type="button" disabled={busy || blocked || !current} onClick={() => restore(pending.backup)} className="h-12 rounded-xl bg-warn font-bold text-ground disabled:opacity-40">
            {keepsFood ? 'Reemplazar los demás datos' : 'Reemplazar todos mis datos'}
          </button>
          <button type="button" onClick={() => setPending(undefined)} className="h-11 font-semibold text-soft">
            Cancelar
          </button>
        </div>
      )}
    </section>
  )
}
