/** "Cuenta": see whether everything is saved, sync, manage people, the backup and sign out. */
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { LoginForm, PasswordForm } from '../../components/AccountForms'
import { box, outline, primary, powerBox, warnBox } from '../../components/accountStyles'
import { Avatar } from '../../components/Avatar'
import { BackupPanel } from '../../components/BackupPanel'
import { FAILED, NEW_VERSION_TEXT, NO_ACCESS_TEXT, rejectedText } from '../../components/cloudTexts'
import { ListCard, ListRow } from '../../components/ListCard'
import { OpenSessionNote } from '../../components/OpenSessionNote'
import { PeopleList } from '../../components/PeoplePanel'
import { QuestionBox } from '../../components/QuestionBox'
import { ScreenHeader } from '../../components/ScreenHeader'
import { SnapshotDownload } from '../../components/SnapshotDownload'
import { useAccountActions, type Actions } from '../../components/useAccountActions'
import type { Account as User } from '../../data/accounts/device'
import { useCloudStatus, useLabReports, useOpenSession, type CloudStatus } from '../../data/hooks'
import { formatDay } from '../../domain/labs/format'
import { formatDateTime, plural } from '../../lib/format'

const NOTE_ID = 'account-open-session'

export function Account() {
  const actions = useAccountActions()
  const { cloud: { account }, question, error } = actions
  const status = useCloudStatus()
  const openSession = useOpenSession()
  const expired = status?.problem === 'no_access'
  const noteId = openSession ? NOTE_ID : undefined

  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-6 px-5 pb-10 pt-6">
      <ScreenHeader title="Cuenta" back="/rutinas" backLabel="Volver a Mis rutinas" />
      {/* without an account `App` does not reach this screen: it is only the instant between signing out and the
          reload */}
      {account && <Identity account={account} status={status} />}

      {question ? (
        <QuestionBox question={question} actions={actions} />
      ) : (
        account && status && (expired ? (
          <div className="flex flex-col gap-2.5">
            <p className={warnBox}>{NO_ACCESS_TEXT}</p>
            <LoginForm account={account} actions={actions} />
          </div>
        ) : (
          <Options account={account} status={status} actions={actions} />
        ))
      )}
      {error && <p role="alert" className={warnBox}>{error}</p>}
      {account && !question && <ProfileRows owner={account.isOwner} />}
      {openSession && (
        <OpenSessionNote dayId={openSession.dayId} id={NOTE_ID} text="Terminá o descartá el entrenamiento para salir o restaurar un respaldo." />
      )}

      {/* while the open session is loading (`undefined`), it is not possible either */}
      <BackupPanel blocked={openSession !== null} blockedNoteId={noteId} />
      <SnapshotDownload />

      {account && !question && (
        <Leave
          pending={status ? status.pending + status.blocked : 0}
          expired={expired}
          blocked={openSession !== null}
          noteId={noteId}
          actions={actions}
        />
      )}

      <p className="m-0 text-center text-sm text-muted">Versión del {formatDateTime(__APP_VERSION__)}</p>
    </main>
  )
}

function ProfileRows({ owner }: { owner: boolean }) {
  const navigate = useNavigate()
  return (
    <ListCard>
      <ListRow label="Perfil" detail="Lesiones y peso" chevron onClick={() => navigate('/perfil')} />
      {owner && <LabsRow />}
    </ListCard>
  )
}

function LabsRow() {
  const navigate = useNavigate()
  // they come sorted by extraction date, newest first
  const last = useLabReports()?.[0]
  return <ListRow label="Análisis" detail={last && `Último: ${formatDay(last.day)}`} chevron onClick={() => navigate('/analisis')} />
}

/** Everything on this phone is on the server. */
const isSaved = ({ pending, blocked, lastSyncAt, problem }: CloudStatus) =>
  pending === 0 && blocked === 0 && !problem && lastSyncAt !== undefined

/** The line below the name, when not everything is saved: what is left to upload or that it never synced. */
function summary(status: CloudStatus): string | undefined {
  const { pending, blocked, syncing, problem } = status
  if (pending > 0) return `${plural(pending, 'cambio', 'cambios')} sin subir`
  if (blocked > 0 || problem || isSaved(status)) return undefined
  return syncing ? 'Sincronizando por primera vez…' : 'Todavía sin sincronizar'
}

function Identity({ account, status }: { account: User; status: CloudStatus | undefined }) {
  const line = status && summary(status)
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center gap-3.5">
        <Avatar username={account.username} size="large" />
        <p className="m-0 min-w-0 break-all text-xl font-bold">{account.username}</p>
        {status && isSaved(status) && (
          <span role="status" className="flex-none rounded-full bg-donebg px-2.5 py-0.5 text-xs font-semibold text-done">Guardado</span>
        )}
      </div>
      {line && <p role="status" className="m-0 text-sm font-semibold text-soft">{line}</p>}
      {status?.problem === 'offline' && <p className={powerBox}>Sin conexión. Se sube solo cuando vuelva.</p>}
      {status?.problem === 'server_error' && <p className={powerBox}>El servidor no respondió. Se reintenta solo.</p>}
      {status?.problem === 'update_required' && <p className={warnBox}>{NEW_VERSION_TEXT}</p>}
      {status && status.blocked > 0 && <p className={warnBox}>{rejectedText(status.blocked)}</p>}
    </div>
  )
}

/** The first card, shown while access is up to date (not expired). */
function Options({ account, status, actions }: { account: User; status: CloudStatus; actions: Actions }) {
  const { cloud, doing, clearError } = actions
  const [people, setPeople] = useState(false)
  const [changing, setChanging] = useState(false)
  const [changed, setChanged] = useState(false)
  const [syncFailed, setSyncFailed] = useState(false)
  const busy = Boolean(doing)

  const sync = () => {
    clearError()
    setSyncFailed(false)
    setChanged(false)
    cloud.syncNow().catch(() => setSyncFailed(true))
  }

  return (
    <div className="flex flex-col gap-2.5">
      <ListCard>
        <ListRow label={status.syncing ? 'Sincronizando…' : 'Sincronizar ahora'} disabled={status.syncing || busy} onClick={sync} />
        {account.isOwner && (
          <ListRow label="Personas" detail="Invitar y administrar cuentas" expanded={people} chevron onClick={() => setPeople((shown) => !shown)}>
            {/* on closing the row everything is unmounted: the link, which is a secret, does not stay */}
            {people && <PeopleList />}
          </ListRow>
        )}
        <ListRow
          label="Cambiar contraseña"
          expanded={changing}
          chevron
          disabled={busy}
          onClick={() => {
            clearError()
            setChanged(false)
            setChanging((shown) => !shown)
          }}
        >
          {changing && (
            <PasswordForm
              account={account}
              actions={actions}
              onClose={(done) => {
                setChanging(false)
                setChanged(done)
              }}
            />
          )}
        </ListRow>
      </ListCard>
      {syncFailed && <p role="alert" className={warnBox}>{FAILED}</p>}
      {changed && <p role="status" className="m-0 text-sm font-semibold text-done">Listo: cambiaste la contraseña.</p>}
    </div>
  )
}

/** "Salir" and its confirmation. */
function Leave({ pending, expired, blocked, noteId, actions }: {
  pending: number; expired: boolean; blocked: boolean; noteId?: string; actions: Actions
}) {
  const [confirming, setConfirming] = useState(false)
  if (confirming) return <LeaveBox pending={pending} expired={expired} actions={actions} onClose={() => setConfirming(false)} />
  return (
    <ListCard>
      <ListRow
        label="Salir"
        danger
        disabled={Boolean(actions.doing) || blocked}
        describedBy={noteId}
        onClick={() => {
          actions.clearError()
          setConfirming(true)
        }}
      />
    </ListCard>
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
    <div ref={ref} tabIndex={-1} role="group" aria-labelledby="account-sign-out" className={box}>
      <p id="account-sign-out" className="m-0 text-sm font-semibold">{text}</p>
      <p className="m-0 text-sm text-soft">Para volver a usar la app vas a tener que entrar, y para eso hace falta señal.</p>
      {expired && (
        <>
          <p className={warnBox}>Si tu cuenta está suspendida, no vas a poder volver a entrar.</p>
          <p className={warnBox}>
            Antes de salir, hacé un respaldo: si tu cuenta se creó de nuevo, lo que hay acá no se va a poder sumar después.
          </p>
        </>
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
