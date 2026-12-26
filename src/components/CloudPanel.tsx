/** Sección "Nube" de Mis rutinas: conectar este dispositivo y ver si todo está guardado. */
import { useState, type FormEvent } from 'react'
import { useCloud } from '../data/CloudProvider'
import { useCloudStatus, useSnapshotFile, type CloudStatus } from '../data/hooks'
import { plural } from '../lib/format'
import { shareOrDownload } from '../lib/share'
import { NEW_VERSION_TEXT, NO_ACCESS_TEXT } from './cloudTexts'

const CONNECT_ERRORS = {
  bad_code: 'Ese código no es correcto.',
  offline: 'Sin conexión. Conectá cuando tengas señal.',
  server_error: 'No se pudo conectar. Probá de nuevo.',
}

const primary = 'h-11 rounded-[10px] bg-accent text-sm font-bold text-onaccent disabled:opacity-40'
const outline = 'h-11 rounded-[10px] border border-line text-sm font-semibold disabled:opacity-40'
const warnBox = 'm-0 rounded-xl bg-warnbg px-3.5 py-3 text-sm font-semibold text-warn'
const powerBox = 'm-0 rounded-xl bg-powerbg px-3.5 py-3 text-sm font-semibold text-power'

/** "hace un momento", "hace 5 minutos", "hace 3 horas", "hace 2 días". */
function ago(iso: string, now: number): string {
  const minutes = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000))
  if (minutes < 1) return 'hace un momento'
  if (minutes < 60) return `hace ${plural(minutes, 'minuto', 'minutos')}`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `hace ${plural(hours, 'hora', 'horas')}` : `hace ${plural(Math.floor(hours / 24), 'día', 'días')}`
}

export function CloudPanel() {
  const status = useCloudStatus()
  const snapshot = useSnapshotFile()
  const [downloadFailed, setDownloadFailed] = useState(false)

  /** Va directo desde el toque, con el archivo ya armado: si no, Safari no abre la hoja de compartir. */
  function download() {
    if (!snapshot) return
    setDownloadFailed(false)
    shareOrDownload(snapshot).catch(() => setDownloadFailed(true))
  }

  return (
    <section aria-labelledby="nube-titulo" className="flex flex-col gap-2.5 rounded-2xl border border-line bg-surface p-3.5">
      <h2 id="nube-titulo" className="m-0 text-[17px] font-bold">Nube</h2>
      {status && (status.connected ? <Connected status={status} /> : <Disconnected />)}
      {snapshot && (
        <button type="button" onClick={download} className="min-h-11 text-sm font-semibold text-accent">
          Bajar la copia de antes de conectar
        </button>
      )}
      {downloadFailed && <p role="alert" className={warnBox}>No se pudo bajar la copia. Probá de nuevo.</p>}
    </section>
  )
}

function Disconnected() {
  return (
    <>
      <p className="m-0 text-sm text-muted">Guardá tus datos en la nube y usalos en todos tus dispositivos.</p>
      <CodeForm />
    </>
  )
}

function CodeForm() {
  const cloud = useCloud()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  async function connect(event: FormEvent) {
    event.preventDefault()
    if (busy || !code.trim()) return
    setBusy(true)
    setError(undefined)
    try {
      const result = await cloud.connect(code)
      if (result !== 'connected') setError(CONNECT_ERRORS[result])
      else setCode('')
    } catch {
      setError(CONNECT_ERRORS.server_error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={connect} className="flex flex-col gap-2">
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-soft">
        Tu código
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          type="password"
          autoComplete="current-password"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          className="h-11 rounded-[10px] border border-line bg-ground px-3 text-base font-normal text-fg"
        />
      </label>
      {error && <p role="alert" className={warnBox}>{error}</p>}
      <button type="submit" disabled={busy || !code.trim()} className={primary}>
        {busy ? 'Conectando…' : 'Conectar'}
      </button>
    </form>
  )
}

/** La línea principal: lo que falta subir o hace cuánto quedó todo guardado. */
function summary({ pending, blocked, syncing, lastSyncAt, problem }: CloudStatus): string | undefined {
  if (pending > 0) return `${plural(pending, 'cambio', 'cambios')} sin subir`
  if (blocked > 0 || problem) return undefined
  if (lastSyncAt) return `Todo guardado ${ago(lastSyncAt, Date.now())}`
  return syncing ? 'Sincronizando por primera vez…' : 'Todavía sin sincronizar'
}

function Connected({ status }: { status: CloudStatus }) {
  const cloud = useCloud()
  const [confirming, setConfirming] = useState(false)
  const [failed, setFailed] = useState(false)
  const { problem, blocked, syncing } = status
  const line = summary(status)

  const sync = () => {
    setFailed(false)
    cloud.syncNow().catch(() => setFailed(true))
  }
  const disconnect = () => {
    setConfirming(false)
    cloud.disconnect().catch(() => setFailed(true))
  }

  return (
    <>
      {line && <p role="status" className="m-0 text-sm font-semibold text-soft">{line}</p>}
      {problem === 'offline' && <p className={powerBox}>Sin conexión. Se sube solo cuando vuelva.</p>}
      {problem === 'server_error' && <p className={powerBox}>El servidor no respondió. Se reintenta solo.</p>}
      {problem === 'update_required' && <p className={warnBox}>{NEW_VERSION_TEXT}</p>}
      {blocked > 0 && (
        <p className={warnBox}>
          {blocked === 1 ? '1 cambio no se pudo subir.' : `${blocked} cambios no se pudieron subir.`} Hacé un respaldo y avisá.
        </p>
      )}
      {failed && <p role="alert" className={warnBox}>No se pudo. Probá de nuevo.</p>}
      {problem === 'no_access' && (
        <>
          <p className={warnBox}>{NO_ACCESS_TEXT}</p>
          <CodeForm />
        </>
      )}

      {confirming ? (
        <div className="flex flex-col gap-2 rounded-xl bg-surface2 p-3.5">
          <p className="m-0 text-sm font-semibold">Tus datos quedan en este dispositivo</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setConfirming(false)} className={outline}>Cancelar</button>
            <button type="button" onClick={disconnect} className={primary}>Sí, desconectar</button>
          </div>
        </div>
      ) : (
        <div className={problem === 'no_access' ? 'flex flex-col' : 'grid grid-cols-2 gap-2'}>
          {problem !== 'no_access' && (
            <button type="button" disabled={syncing} onClick={sync} className={primary}>
              {syncing ? 'Sincronizando…' : 'Sincronizar ahora'}
            </button>
          )}
          <button type="button" onClick={() => setConfirming(true)} className={outline}>Desconectar</button>
        </div>
      )}
    </>
  )
}
