import { useRef, useState, type ChangeEvent } from 'react'
import { BACKUP_DOWNLOADED_TEXT, shareBackup } from '../data/backupActions'
import { importBackup, OpenSessionError } from '../data/backupService'
import { useAccount } from '../data/CloudProvider'
import { useBackupFile, useCurrentMaxes, useDataCounts, useMetaValue, useReminderViews } from '../data/hooks'
import { validateBackupText, type BackupV1 } from '../domain/backup'
import { formatInt } from '../domain/food/numbers'
import { daysSince, formatDaysAgo, plural } from '../lib/format'
import { NEW_VERSION_TEXT, NO_ACCESS_TEXT } from './cloudTexts'
import { ListCard, ListRow } from './ListCard'
import { OPEN_SESSION_TEXT } from './OpenSessionNote'

type Pending = { backup: BackupV1; counts: { routines: number; sessions: number; sets: number } }
type Message = { kind: 'ok' | 'error'; text: string }

/** "1 rutina, 2 sesiones y 3 series"; con `maxes`, `entries`, `runs`, `health` y `labs`, también los RM, las comidas, las carreras, las lesiones y los pesos, y los análisis. */
function countsText(
  { routines, sessions, sets }: Pending['counts'], maxes?: number, entries?: number, runs?: number, health?: { injuries: number; weights: number },
  labs?: number,
): string {
  const parts = [plural(routines, 'rutina', 'rutinas'), plural(sessions, 'sesión', 'sesiones'), plural(sets, 'serie', 'series')]
  if (maxes !== undefined) parts.push(`${maxes} RM`)
  if (entries !== undefined) parts.push(`${formatInt(entries)} ${entries === 1 ? 'comida anotada' : 'comidas anotadas'}`)
  if (runs !== undefined) parts.push(plural(runs, 'carrera', 'carreras'))
  if (health) parts.push(plural(health.injuries, 'lesión', 'lesiones'), plural(health.weights, 'peso corporal', 'pesos corporales'))
  if (labs !== undefined) parts.push(plural(labs, 'análisis', 'análisis'))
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

/** Lo que además se reemplaza: un archivo anterior a los avisos no los trae y no los toca. */
function remindersIn({ reminders, reminderLogs }: BackupV1): string[] {
  return [reminders && 'los avisos', reminderLogs && 'lo tomado'].flatMap((name) => (name ? [name] : []))
}

/** ", también los avisos, lo tomado y el agua,"; sin nada que sumar, vacío. */
function alsoText(names: string[]): string {
  if (names.length === 0) return ''
  const last = names[names.length - 1]
  const rest = names.slice(0, -1).join(', ')
  return `, también ${rest ? `${rest} y ${last}` : last},`
}

const bringsDiet = ({ dietDays, dietNotes, foodMarks }: BackupV1): boolean => Boolean(dietDays ?? dietNotes ?? foodMarks)

export function BackupPanel({ blocked, blockedNoteId }: { blocked: boolean; blockedNoteId?: string }) {
  const lastBackupAt = useMetaValue('lastBackupAt')
  const current = useDataCounts()
  const backupFile = useBackupFile()
  const hasMaxes = (useCurrentMaxes()?.size ?? 0) > 0
  const cloud = useAccount()
  const isOwner = cloud.account?.isOwner === true
  const tracked = useReminderViews()?.some(v => v.plan?.unit !== undefined) ?? false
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
      const { draftDiscarded, labsSkipped } = await importBackup(backup, undefined, { isOwner })
      setPending(undefined)
      const notes = [
        'Listo: se restauraron tus datos.',
        ...(draftDiscarded ? ['Se descartó la carga de análisis que tenías sin terminar.'] : []),
        ...(labsSkipped > 0 ? ['Los análisis del archivo no se restauraron: solo los guarda la cuenta dueña.'] : []),
      ]
      setMessage({ kind: 'ok', text: notes.join(' ') })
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
  // lo mismo con los avisos, si acá hay alguno
  const keepsReminders = pending !== undefined && remindersIn(pending.backup).length === 0 && (current?.reminders ?? 0) > 0
  // y con el agua: se la nombra solo si hay en el archivo o acá, sea anotada, objetivo o tamaños
  const water = pending?.backup.waterLogs
  const keepsWater = pending !== undefined && water === undefined && (current?.water ?? 0) > 0
  const inFile = (water?.length ?? 0) + (pending?.backup.waterGoals?.length ?? 0)
  const bringsWater = water !== undefined && (inFile > 0 || (current?.water ?? 0) > 0)
  // y con la dieta: si el archivo la trae y acá hay algo, se nombra entre lo que se reemplaza
  const hasDiet = (current?.diet ?? 0) > 0
  const keepsDiet = pending !== undefined && hasDiet && !bringsDiet(pending.backup)
  // y con las carreras
  const broughtRuns = pending?.backup.runs
  const hereRuns = current?.runs ?? 0
  const countsRuns = broughtRuns !== undefined && (broughtRuns.length > 0 || hereRuns > 0)
  const keepsRuns = pending !== undefined && broughtRuns === undefined && hereRuns > 0
  const dietNames = hasDiet && pending && bringsDiet(pending.backup) ? ['tu dieta', 'lo anotado sin calorías'] : []
  const also = pending ? alsoText([...remindersIn(pending.backup), ...(bringsWater ? ['el agua'] : []), ...dietNames]) : ''
  // lo mismo con las lesiones y el peso corporal
  const hereHealth = (current?.injuries ?? 0) + (current?.weights ?? 0) > 0
  const health = pending?.backup.injuries && { injuries: pending.backup.injuries.length, weights: pending.backup.bodyWeights?.length ?? 0 }
  const countsHealth = !!health && (health.injuries + health.weights > 0 || hereHealth)
  const keepsHealth = pending !== undefined && health === undefined && hereHealth
  // y con los análisis, que solo restaura la cuenta dueña
  const broughtLabs = pending?.backup.labReports
  const hereLabs = current?.labs ?? 0
  const countsLabs = isOwner && broughtLabs !== undefined && (broughtLabs.length > 0 || hereLabs > 0)
  const keepsLabs = pending !== undefined && hereLabs > 0 && (broughtLabs === undefined || !isOwner)
  const skipsLabs = !isOwner && (broughtLabs?.length ?? 0) > 0
  const keepsSomething = keepsFood || keepsWater || keepsDiet || keepsRuns || keepsHealth || keepsLabs

  const detail =
    backupFile === undefined
      ? 'Preparando…'
      : lastBackupAt === undefined
        ? undefined
        : lastBackupAt === null
          ? 'Nunca hiciste uno'
          : `Último: ${formatDaysAgo(daysSince(lastBackupAt, new Date()))}`

  // si el respaldo no trae la tabla, restaurar no la toca; si la trae vacía y acá hay RM, se van: hay que decirlo
  const restoredMaxes = pending?.backup.exerciseMaxes?.length
  const countedMaxes = restoredMaxes !== undefined && (restoredMaxes > 0 || hasMaxes) ? restoredMaxes : undefined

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
      {(current?.labs ?? 0) > 0 && <p className="m-0 text-[13px] text-muted">Incluye tus análisis. Guardalo en un lugar seguro.</p>}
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
            El respaldo tiene {countsText(pending.counts, countedMaxes, countsFood ? brought.length : undefined, countsRuns ? broughtRuns.length : undefined, countsHealth ? health : undefined, countsLabs ? broughtLabs.length : undefined)}.
          </p>
          {restoredMaxes === undefined && hasMaxes && (
            <p className="m-0 text-sm font-semibold text-warn">Este respaldo no trae RM: los de este dispositivo se conservan.</p>
          )}
          {current && (
            <p className="m-0 text-sm font-semibold text-warn">
              Hoy tenés en el teléfono {countsText(current, undefined, countsFood ? current.entries : undefined, countsRuns ? hereRuns : undefined, countsHealth ? current : undefined, countsLabs ? hereLabs : undefined)}.
            </p>
          )}
          {keepsReminders && <p className="m-0 text-sm font-semibold text-warn">Los avisos y lo tomado quedan como están.</p>}
          {keepsFood && <p className="m-0 text-sm font-semibold text-warn">Lo que anotaste en Comida queda como está.</p>}
          {keepsWater && <p className="m-0 text-sm font-semibold text-warn">El agua anotada queda como está.</p>}
          {keepsDiet && <p className="m-0 text-sm font-semibold text-warn">Tu dieta y lo anotado sin calorías quedan como están.</p>}
          {keepsRuns && <p className="m-0 text-sm font-semibold text-warn">Las carreras quedan como están.</p>}
          {keepsHealth && <p className="m-0 text-sm font-semibold text-warn">Las lesiones y el peso corporal quedan como están.</p>}
          {keepsLabs && <p className="m-0 text-sm font-semibold text-warn">Tus análisis quedan como están.</p>}
          {skipsLabs && <p className="m-0 text-sm font-semibold text-warn">Los análisis del archivo no se restauran: solo los guarda la cuenta dueña.</p>}
          {(tracked || pending.backup.reminderPlans?.some(p => p.unit !== undefined)) && (
            <p className="m-0 text-sm font-semibold text-warn">Después revisá las cantidades de tus suplementos.</p>
          )}
          <p className="m-0 text-[13px] text-warn/80">
            {keepsSomething
              ? `Se reemplazan los demás datos${also} en todos tus dispositivos.`
              : `Al restaurarlo se reemplazan los datos${also} en todos tus dispositivos. No se mezclan.`}
          </p>
          <button type="button" disabled={busy || blocked || !current} onClick={() => restore(pending.backup)} className="h-12 rounded-xl bg-warn font-bold text-ground disabled:opacity-40">
            {keepsSomething ? 'Reemplazar los demás datos' : 'Reemplazar todos mis datos'}
          </button>
          <button type="button" onClick={() => setPending(undefined)} className="h-11 font-semibold text-soft">
            Cancelar
          </button>
        </div>
      )}
    </section>
  )
}
