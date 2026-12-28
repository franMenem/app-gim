/** Entrar: lo único que se ve sin cuenta en el dispositivo (salvo la página de un link). */
import { useState } from 'react'
import { LoginForm } from '../../components/AccountForms'
import { powerBox, warnBox } from '../../components/accountStyles'
import { AppIcon } from '../../components/AppIcon'
import { GuestSession } from '../../components/GuestSession'
import { InstallNotice, isSafariNotInstalled } from '../../components/InstallNotice'
import { QuestionBox } from '../../components/QuestionBox'
import { useAccountActions } from '../../components/useAccountActions'
import { BACKUP_DOWNLOADED_TEXT, shareBackup } from '../../data/backupActions'
import { useBackupFile, useGuestSpace } from '../../data/hooks'
import { usePendingUpdate } from '../../data/usePendingUpdate'

const SESSION_ID = 'entrar-sesion-abierta'

export function SignIn() {
  const actions = useAccountActions()
  const { question, doing, error } = actions
  const space = useGuestSpace()
  const open = space?.open
  const [edited, setEdited] = useState(false)
  const [forgot, setForgot] = useState(false)

  // Aplicar la versión nueva recarga la página: solo si no hay nada que se pueda perder.
  usePendingUpdate(space && !open && !edited && !question && !doing, { repeat: true })

  const crowded = open !== undefined || space?.hasData || isSafariNotInstalled()

  return (
    <main
      className={`mx-auto flex min-h-[100dvh] max-w-[480px] flex-col gap-4 px-7 pb-[calc(env(safe-area-inset-bottom)+2.5rem)] ${
        crowded ? 'pt-[clamp(24px,5dvh,48px)]' : 'pt-[clamp(24px,13.3dvh,112px)]'
      }`}
    >
      <div className="mb-[clamp(8px,4dvh,32px)] flex flex-col items-center gap-3">
        <AppIcon />
        <h1 className="m-0 font-display text-[40px] font-bold leading-none">Gimnasio</h1>
      </div>

      {open && <GuestSession key={open.id} session={open} id={SESSION_ID} />}

      {question ? (
        <QuestionBox
          question={question}
          actions={actions}
          onCancel={() => {
            actions.cancel()
            setEdited(false) // el formulario vuelve vacío
          }}
        />
      ) : (
        <>
          {space?.hasData && <GuestData sessionOpen={open !== undefined} />}
          {space && !space.hasData && (
            <InstallNotice>
              Antes de entrar, instalá la app: Compartir → Agregar a inicio. Después abrila desde ahí y entrá.
            </InstallNotice>
          )}
          <LoginForm
            large
            actions={actions}
            blocked={open !== undefined}
            describedBy={open ? SESSION_ID : undefined}
            onEdit={() => setEdited(true)}
          />
        </>
      )}

      {error && <p role="alert" className={warnBox}>{error}</p>}

      {!question && (
        <div className="flex flex-col">
          <button type="button" aria-expanded={forgot} onClick={() => setForgot((shown) => !shown)} className="min-h-11 text-[15px] font-semibold text-accent">
            ¿Olvidaste la contraseña?
          </button>
          {forgot && <p role="status" className="m-0 text-center text-sm text-soft">Pedile un link a quien te invitó.</p>}
        </div>
      )}

      <p className="m-0 mt-auto pt-4 text-center text-sm text-muted">Para crear una cuenta necesitás un link de invitación.</p>
    </main>
  )
}

/** Quien no tenga cuenta ya no puede ver estos datos desde la app: acá se avisa y se pueden respaldar. */
function GuestData({ sessionOpen }: { sessionOpen: boolean }) {
  return (
    <section aria-label="Datos sin cuenta" className={`${powerBox} flex flex-col gap-2`}>
      <p className="m-0">En este teléfono hay datos cargados sin cuenta. Si son tuyos, los vas a poder sumar al entrar.</p>
      {/* con un entrenamiento abierto el respaldo podría no poder restaurarse, así que no se ofrece ni se pide */}
      {!sessionOpen && (
        <>
          {isSafariNotInstalled() && (
            <p className="m-0">
              Entrá acá para sumarlos a tu cuenta y después instalá la app. Si pasás varios días sin usar esta página, Safari
              puede borrarlos: bajá un respaldo.
            </p>
          )}
          <GuestBackup />
        </>
      )}
    </section>
  )
}

function GuestBackup() {
  const file = useBackupFile()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [downloaded, setDownloaded] = useState(false)

  /** Va directo desde el toque: el archivo ya está armado y `shareBackup` abre la hoja de compartir sin esperar nada. */
  function backup() {
    if (busy || !file) return
    setBusy(true)
    setFailed(false)
    shareBackup(file)
      .then((outcome) => { if (outcome === 'downloaded') setDownloaded(true) })
      .catch(() => setFailed(true))
      .finally(() => setBusy(false))
  }

  return (
    <>
      <button type="button" disabled={busy || !file} onClick={backup} className="h-11 rounded-[10px] bg-power text-sm font-bold text-ground disabled:opacity-40">
        {file === undefined ? 'Preparando…' : 'Bajar un respaldo'}
      </button>
      {(failed || file === null) && <p role="alert" className="m-0 text-warn">No se pudo hacer el respaldo. Probá de nuevo.</p>}
      {downloaded && <p role="status" className="m-0 text-done">{BACKUP_DOWNLOADED_TEXT}</p>}
    </>
  )
}
