/** Sección "Cuenta" de Mis rutinas: entrar, ver si todo está guardado, cambiar la contraseña y salir. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Account } from '../data/accounts/device'
import { useCloudStatus, useOpenSession, useSnapshotFile, type CloudStatus } from '../data/hooks'
import { plural } from '../lib/format'
import { shareOrDownload } from '../lib/share'
import { LoginForm, PasswordForm } from './AccountForms'
import { box, link, outline, primary, powerBox, warnBox } from './accountStyles'
import { FAILED, NEW_VERSION_TEXT, NO_ACCESS_TEXT } from './cloudTexts'
import { OpenSessionNote } from './OpenSessionNote'
import { PeoplePanel } from './PeoplePanel'
import { useAccountActions, type Actions, type Question } from './useAccountActions'

const NOTE_ID = 'cuenta-sesion-abierta'

/** "En este teléfono hay 1 rutina y 42 sesiones sin cuenta." Las series solo se nombran si no hay otra cosa. */
function countsText({ routines, sessions, sets }: Extract<Question, { kind: 'ask' }>['counts']): string {
  const parts = [
    ...(routines > 0 ? [plural(routines, 'rutina', 'rutinas')] : []),
    ...(sessions > 0 ? [plural(sessions, 'sesión', 'sesiones')] : []),
  ]
  return `En este teléfono hay ${parts.join(' y ') || plural(sets, 'serie', 'series')} sin cuenta.`
}

export function AccountPanel() {
  const actions = useAccountActions()
  const { cloud: { account }, question, error } = actions
  const status = useCloudStatus()
  const snapshot = useSnapshotFile()
  const openSession = useOpenSession()
  const [downloadFailed, setDownloadFailed] = useState(false)

  /** Va directo desde el toque, con el archivo ya armado: si no, Safari no abre la hoja de compartir. */
  function download() {
    if (!snapshot) return
    setDownloadFailed(false)
    shareOrDownload(snapshot).catch(() => setDownloadFailed(true))
  }

  let content: ReactNode
  if (question) content = <QuestionBox question={question} actions={actions} />
  else if (!account) content = <SignedOut actions={actions} openSession={openSession} />
  else content = <SignedIn account={account} status={status} actions={actions} openSession={openSession} />

  return (
    <section aria-labelledby="cuenta-titulo" className="flex flex-col gap-2.5 rounded-2xl border border-line bg-surface p-3.5">
      <h2 id="cuenta-titulo" className="m-0 text-[17px] font-bold">Cuenta</h2>
      {content}
      {error && <p role="alert" className={warnBox}>{error}</p>}
      {snapshot && (
        <button type="button" onClick={download} className={link}>
          Bajar la copia de antes de sumar los datos
        </button>
      )}
      {downloadFailed && <p role="alert" className={warnBox}>No se pudo bajar la copia. Probá de nuevo.</p>}
    </section>
  )
}

/** Sin opción elegida de antemano: los dos botones son iguales y el foco queda en la pregunta. */
function QuestionBox({ question, actions: { cloud, doing, run } }: { question: Question; actions: Actions }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => ref.current?.focus(), [])
  const ask = question.kind === 'ask'
  const answer = (join: boolean) => void run('answer', () => cloud.answer(question.account, join))

  return (
    <div ref={ref} tabIndex={-1} role="group" aria-labelledby="cuenta-pregunta" className={box}>
      <div id="cuenta-pregunta" className="flex flex-col gap-1 text-sm font-semibold">
        {question.kind === 'ask' ? (
          <>
            <p className="m-0">{countsText(question.counts)}</p>
            <p className="m-0">¿Son tuyas?</p>
          </>
        ) : (
          <p className="m-0">Tu cuenta se creó de nuevo. ¿Sumarle lo que hay en este teléfono?</p>
        )}
      </div>
      <button type="button" disabled={Boolean(doing)} onClick={() => answer(true)} className={outline}>
        {ask ? 'Sí, sumarlas a mi cuenta' : 'Sí'}
      </button>
      <button type="button" disabled={Boolean(doing)} onClick={() => answer(false)} className={outline}>
        {ask ? 'No, dejarlas aparte' : 'No'}
      </button>
    </div>
  )
}

type OpenSession = ReturnType<typeof useOpenSession>

function SignedOut({ actions, openSession }: { actions: Actions; openSession: OpenSession }) {
  const [forgot, setForgot] = useState(false)
  return (
    <>
      <p className="m-0 text-sm text-muted">Entrá con tu cuenta para guardar tu historial y verlo en todos tus dispositivos.</p>
      {openSession && (
        <OpenSessionNote dayId={openSession.dayId} id={NOTE_ID} text="Terminá o descartá el entrenamiento antes de entrar." />
      )}
      {/* mientras la sesión abierta carga (`undefined`), tampoco se puede */}
      <LoginForm actions={actions} blocked={openSession !== null} describedBy={openSession ? NOTE_ID : undefined} />
      <button type="button" aria-expanded={forgot} onClick={() => setForgot((shown) => !shown)} className={link}>¿La olvidaste?</button>
      {forgot && <p role="status" className="m-0 text-center text-sm text-soft">Pedile un link a quien te invitó.</p>}
    </>
  )
}

/** Todo lo de este teléfono está en el servidor. */
const isSaved = ({ pending, blocked, lastSyncAt, problem }: CloudStatus) =>
  pending === 0 && blocked === 0 && !problem && lastSyncAt !== undefined

/** La línea de abajo del nombre, cuando no está todo guardado: lo que falta subir o que nunca se sincronizó. */
function summary(status: CloudStatus): string | undefined {
  const { pending, blocked, syncing, problem } = status
  if (pending > 0) return `${plural(pending, 'cambio', 'cambios')} sin subir`
  if (blocked > 0 || problem || isSaved(status)) return undefined
  return syncing ? 'Sincronizando por primera vez…' : 'Todavía sin sincronizar'
}

/** Adentro, o con el acceso vencido (o la cuenta suspendida: para la app es lo mismo). */
function SignedIn({ account, status, actions, openSession }: {
  account: Account; status: CloudStatus | undefined; actions: Actions; openSession: OpenSession
}) {
  const { cloud, doing, clearError } = actions
  const [confirming, setConfirming] = useState(false)
  const [changing, setChanging] = useState(false)
  const [changed, setChanged] = useState(false)
  const [syncFailed, setSyncFailed] = useState(false)
  const expired = status?.problem === 'no_access'
  const line = status && summary(status)
  const busy = Boolean(doing)

  const sync = () => {
    clearError()
    setSyncFailed(false)
    setChanged(false)
    cloud.syncNow().catch(() => setSyncFailed(true))
  }

  return (
    <>
      <div className="flex items-center gap-2">
        <p className="m-0 min-w-0 break-words font-semibold">{account.username}</p>
        {status && isSaved(status) && (
          <span role="status" className="flex-none rounded-full bg-donebg px-2.5 py-0.5 text-xs font-semibold text-done">Guardado</span>
        )}
      </div>
      {line && <p role="status" className="m-0 text-sm font-semibold text-soft">{line}</p>}
      {status?.problem === 'offline' && <p className={powerBox}>Sin conexión. Se sube solo cuando vuelva.</p>}
      {status?.problem === 'server_error' && <p className={powerBox}>El servidor no respondió. Se reintenta solo.</p>}
      {status?.problem === 'update_required' && <p className={warnBox}>{NEW_VERSION_TEXT}</p>}
      {status && status.blocked > 0 && (
        <p className={warnBox}>
          {status.blocked === 1 ? '1 cambio no se pudo subir.' : `${status.blocked} cambios no se pudieron subir.`} Hacé un respaldo y avisá.
        </p>
      )}
      {syncFailed && <p role="alert" className={warnBox}>{FAILED}</p>}
      {expired && (
        <>
          <p className={warnBox}>{NO_ACCESS_TEXT}</p>
          <LoginForm account={account} actions={actions} />
        </>
      )}
      {openSession && (
        <OpenSessionNote dayId={openSession.dayId} id={NOTE_ID} text="Terminá o descartá el entrenamiento antes de salir." />
      )}

      {status && !expired && !confirming && (
        <>
          <button type="button" disabled={status.syncing || busy} onClick={sync} className={primary}>
            {status.syncing ? 'Sincronizando…' : 'Sincronizar ahora'}
          </button>
          {changing ? (
            <PasswordForm
              account={account}
              actions={actions}
              onClose={(done) => {
                setChanging(false)
                setChanged(done)
              }}
            />
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                clearError()
                setChanged(false)
                setChanging(true)
              }}
              className={outline}
            >
              Cambiar contraseña
            </button>
          )}
          {changed && <p role="status" className="m-0 text-sm font-semibold text-done">Listo: cambiaste la contraseña.</p>}
        </>
      )}

      {confirming ? (
        <LeaveBox
          pending={status ? status.pending + status.blocked : 0}
          expired={expired}
          actions={actions}
          onClose={() => setConfirming(false)}
        />
      ) : (
        <button
          type="button"
          disabled={busy || openSession !== null}
          aria-describedby={openSession ? NOTE_ID : undefined}
          onClick={() => {
            clearError()
            setConfirming(true)
          }}
          className={outline}
        >
          Salir
        </button>
      )}

      {account.isOwner && status && !expired && <PeoplePanel />}
    </>
  )
}

function LeaveBox({ pending, expired, actions: { cloud, doing, run }, onClose }: {
  pending: number; expired: boolean; actions: Actions; onClose(): void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => ref.current?.focus(), [])
  const leave = async () => {
    if ((await run('leave', () => cloud.leave()))?.kind === 'failed') onClose()
  }
  const text =
    pending === 0
      ? 'Tus datos quedan guardados en este teléfono y vuelven cuando entres de nuevo.'
      : `Hay ${plural(pending, 'cambio', 'cambios')} sin subir. ${pending === 1 ? 'Queda en este teléfono y se sube' : 'Quedan en este teléfono y se suben'} cuando vuelvas a entrar.`

  return (
    <div ref={ref} tabIndex={-1} role="group" aria-labelledby="cuenta-salir" className={box}>
      <p id="cuenta-salir" className="m-0 text-sm font-semibold">{text}</p>
      {expired && (
        <p className={warnBox}>
          Antes de salir, hacé un respaldo: si tu cuenta se creó de nuevo, lo que hay acá no se va a poder sumar después.
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={Boolean(doing)} onClick={onClose} className={outline}>Cancelar</button>
        <button type="button" disabled={Boolean(doing)} onClick={() => void leave()} className={primary}>
          {doing === 'leave' ? 'Saliendo…' : 'Sí, salir'}
        </button>
      </div>
    </div>
  )
}
