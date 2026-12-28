/**
 * "Personas", dentro de Cuenta y solo en la cuenta dueña: invitar, dar un link de contraseña y suspender. Se pide al
 * abrirla y no se guarda en el dispositivo. El servidor exige ser dueña en cada acción.
 */
import { useEffect, useRef, useState } from 'react'
import { AccountError, type People } from '../data/accounts/client'
import { useAccount, useAccountsApi } from '../data/CloudProvider'
import { plural } from '../lib/format'
import { canShareLink, copyText, shareLink } from '../lib/share'
import { box, link, outline, primary, warnBox } from './accountStyles'
import { problemText } from './cloudTexts'

const inputClass = 'h-11 min-w-0 rounded-[10px] border border-line bg-ground px-3 text-base font-normal text-fg'

type Person = People['people'][number]
type Shown = { kind: 'invite' | 'reset'; title: string; lasts: string; url: string }

const linkUrl = (token: string) => `${location.origin}/cuenta/link#${token}`

export function PeoplePanel() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" aria-expanded={open} onClick={() => setOpen((shown) => !shown)} className={outline}>
        Personas
      </button>
      {/* al cerrarla se desmonta todo: el link, que es un secreto, no queda */}
      {open && <PeopleList />}
    </>
  )
}

function PeopleList() {
  const accounts = useAccountsApi()
  const { syncNow } = useAccount()
  const [listing, setListing] = useState<People>()
  const [loadError, setLoadError] = useState<string>()
  const [actionError, setActionError] = useState<string>()
  const [shown, setShown] = useState<Shown>()
  const [busy, setBusy] = useState(false)
  const working = useRef(false) // dos toques seguidos, y la segunda pasada de StrictMode

  /** Sin sesión, sincronizar lo anota y Cuenta pide la contraseña. */
  function checkAccess(error: unknown) {
    if (error instanceof AccountError && error.code === 'no_access') void syncNow().catch(() => undefined)
  }

  async function load() {
    try {
      setListing(await accounts.people())
      setLoadError(undefined)
    } catch (error) {
      checkAccess(error)
      const offline = error instanceof AccountError && error.code === 'offline'
      setLoadError(offline ? 'Hace falta señal para ver las personas.' : problemText(error))
    }
  }

  /** La acción y, salga como salga, la lista de nuevo. */
  async function run(action?: () => Promise<void>) {
    if (working.current) return
    working.current = true
    setBusy(true)
    setActionError(undefined)
    try {
      await action?.()
    } catch (error) {
      checkAccess(error)
      setActionError(problemText(error))
    }
    await load()
    working.current = false
    setBusy(false)
  }

  useEffect(() => void run(), [])

  const invite = () => run(async () => {
    setShown(undefined)
    const { token } = await accounts.invite()
    setShown({ kind: 'invite', title: 'Invitación', lasts: '7 días', url: linkUrl(token) })
  })

  const reset = (person: Person) => run(async () => {
    setShown(undefined)
    const { token } = await accounts.resetLink(person.id)
    setShown({ kind: 'reset', title: `Link de contraseña para ${person.username}`, lasts: '24 horas', url: linkUrl(token) })
  })

  const cancelInvites = () => run(async () => {
    await accounts.cancelInvites()
    setShown((current) => (current?.kind === 'invite' ? undefined : current)) // ese link ya no sirve
  })

  const error = actionError ?? loadError

  return (
    <div className="flex flex-col gap-2.5">
      {!listing && !loadError && <p role="status" className="m-0 text-sm text-soft">Cargando…</p>}
      {error && <p role="alert" className={warnBox}>{error}</p>}
      {!listing && loadError && (
        <button type="button" disabled={busy} onClick={() => void run()} className={outline}>Reintentar</button>
      )}
      {listing && (
        <>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {listing.people.map((person) => (
              <PersonRow
                key={person.id}
                person={person}
                busy={busy}
                onReset={() => void reset(person)}
                onAccess={(enabled) => void run(() => accounts.setAccess(person.id, enabled))}
              />
            ))}
          </ul>
          {shown && <LinkBox key={shown.url} shown={shown} />}
          <button type="button" disabled={busy} onClick={() => void invite()} className={primary}>Invitar a alguien</button>
          {listing.pendingInvites > 0 && (
            <div className="flex items-center justify-between gap-2">
              <p className="m-0 text-sm text-soft">
                {plural(listing.pendingInvites, 'invitación pendiente', 'invitaciones pendientes')}
              </p>
              <button type="button" disabled={busy} onClick={() => void cancelInvites()} className={link}>Anular todas</button>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function PersonRow({ person, busy, onReset, onAccess }: {
  person: Person; busy: boolean; onReset(): void; onAccess(enabled: boolean): void
}) {
  const [confirming, setConfirming] = useState(false)
  const { id, username, isOwner, disabled } = person
  // al cerrar la confirmación el botón tocado desaparece: el foco vuelve a "Suspender" (o a "Reactivar")
  const access = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef(false)
  useEffect(() => {
    if (!returnFocus.current || confirming || busy) return // apagado no lo acepta: espera a que termine la acción
    returnFocus.current = false
    access.current?.focus()
  }, [confirming, busy])
  const closeConfirm = () => {
    returnFocus.current = true
    setConfirming(false)
  }

  return (
    <li className="flex flex-col gap-1.5">
      <p className="m-0 flex items-center justify-between gap-2 text-sm">
        <span className="min-w-0 break-all font-semibold">{username}</span>
        {isOwner && <span className="text-muted">Dueño</span>}
        {disabled && <span className="font-semibold text-warn">Suspendida</span>}
      </p>
      {confirming ? (
        <Confirm
          id={`suspender-${id}`}
          text={`¿Suspender a ${username}? No va a poder sincronizar. No se borra nada.`}
          busy={busy}
          onCancel={closeConfirm}
          onConfirm={() => {
            closeConfirm()
            onAccess(false)
          }}
        />
      ) : (
        !isOwner && (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" aria-label={`Link de contraseña para ${username}`} disabled={busy} onClick={onReset} className={outline}>
              Link de contraseña
            </button>
            <button
              ref={access}
              type="button"
              aria-label={disabled ? `Reactivar a ${username}` : `Suspender a ${username}`}
              disabled={busy}
              onClick={() => (disabled ? onAccess(true) : setConfirming(true))}
              className={outline}
            >
              {disabled ? 'Reactivar' : 'Suspender'}
            </button>
          </div>
        )
      )}
    </li>
  )
}

function Confirm({ id, text, busy, onCancel, onConfirm }: {
  id: string; text: string; busy: boolean; onCancel(): void; onConfirm(): void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => ref.current?.focus(), [])
  return (
    <div ref={ref} tabIndex={-1} role="group" aria-labelledby={id} className={box}>
      <p id={id} className="m-0 text-sm font-semibold">{text}</p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={busy} onClick={onCancel} className={outline}>Cancelar</button>
        <button type="button" disabled={busy} onClick={onConfirm} className={primary}>Sí, suspender</button>
      </div>
    </div>
  )
}

/** El link recién creado. Compartir y copiar van en un segundo toque: Safari no los deja después de esperar al servidor. */
function LinkBox({ shown: { title, lasts, url } }: { shown: Shown }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => ref.current?.focus(), [])
  const [copied, setCopied] = useState(false)
  const [failure, setFailure] = useState<string>()
  const canShare = canShareLink()

  function share() {
    setFailure(undefined)
    shareLink(url).catch(() => setFailure('No se pudo compartir. Copiá el link.'))
  }

  function copy() {
    setCopied(false)
    setFailure(undefined)
    copyText(url).then(
      () => setCopied(true),
      () => setFailure('No se pudo copiar. Seleccioná el link y copialo a mano.'),
    )
  }

  return (
    <div ref={ref} tabIndex={-1} role="group" aria-labelledby="personas-link" className={box}>
      <p id="personas-link" className="m-0 text-sm font-semibold">{title}</p>
      <p className="m-0 text-sm text-soft">Sirve una sola vez y dura {lasts}.</p>
      <input aria-label="Link" readOnly value={url} onFocus={(e) => e.target.select()} className={inputClass} />
      <div className={canShare ? 'grid grid-cols-2 gap-2' : 'grid gap-2'}>
        {canShare && <button type="button" onClick={share} className={primary}>Compartir</button>}
        <button type="button" onClick={copy} className={outline}>Copiar</button>
      </div>
      {copied && <p role="status" className="m-0 text-sm font-semibold text-done">Copiado.</p>}
      {failure && <p role="alert" className={warnBox}>{failure}</p>}
    </div>
  )
}
