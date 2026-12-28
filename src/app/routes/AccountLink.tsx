/**
 * La página que abre un link de invitación o de contraseña (`/cuenta/link#<token>`). No pide cuenta, no activa
 * ninguna ni toca los datos de entrenamiento. El token es un secreto: vive solo en memoria.
 */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { labelText, primary, warnBox } from '../../components/accountStyles'
import { problemText } from '../../components/cloudTexts'
import { isSafariNotInstalled } from '../../components/InstallNotice'
import { AccountError, type LinkInfo } from '../../data/accounts/client'
import { useAccount, useAccountsApi } from '../../data/CloudProvider'
import { useGuestSpace } from '../../data/hooks'

const inputClass = 'h-11 rounded-[10px] border border-line bg-ground px-3 text-base font-normal text-fg disabled:opacity-40 read-only:text-muted'
const goLink = 'flex h-11 items-center justify-center rounded-[10px] border border-line text-sm font-semibold text-accent'

const readToken = () => window.location.hash.slice(1)

/** El token de la dirección, que se saca de ahí apenas se lee. Abrir otro link cambia solo el `#`. */
function useLinkToken(): string {
  const [token, setToken] = useState(readToken)
  useEffect(() => {
    function take() {
      if (!window.location.hash) return // también la segunda pasada de StrictMode
      const found = readToken()
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
      setToken(found)
    }
    take()
    window.addEventListener('hashchange', take)
    return () => window.removeEventListener('hashchange', take)
  }, [])
  return token
}

export function AccountLink() {
  const token = useLinkToken()
  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-3 px-4 pb-24 pt-6">
      <LinkPage key={token} token={token} />
    </main>
  )
}

type View =
  | { kind: 'checking' }
  | { kind: 'gone' }
  | { kind: 'failed'; text: string } // no se pudo comprobar
  | { kind: 'form' | 'done'; link: LinkInfo }

const isGone = (error: unknown) => error instanceof AccountError && error.code === 'link_gone'

function Title({ children }: { children: ReactNode }) {
  return <h1 className="m-0 font-display text-3xl font-bold">{children}</h1>
}

/** Todo lo de un link: con otro token arranca de cero (`key`). */
function LinkPage({ token }: { token: string }) {
  const accounts = useAccountsApi()
  const { account, syncNow } = useAccount()
  // se lee desde ya: `Done` lo necesita apenas se dibuja
  const guest = useGuestSpace()
  const [view, setView] = useState<View>(token ? { kind: 'checking' } : { kind: 'gone' })
  const started = useRef(false)

  async function check() {
    setView({ kind: 'checking' })
    try {
      setView({ kind: 'form', link: await accounts.checkLink(token) })
    } catch (error) {
      setView(isGone(error) ? { kind: 'gone' } : { kind: 'failed', text: problemText(error) })
    }
  }

  useEffect(() => {
    if (!token || started.current) return // StrictMode corre el efecto dos veces: se comprueba una
    started.current = true
    void check()
  }, [])

  /** La contraseña nueva de la cuenta activa cierra su sesión: sincronizando ya, Cuenta la pide sin esperar. */
  function done(link: LinkInfo) {
    if (link.kind === 'reset' && account && account.username === link.username) void syncNow().catch(() => undefined)
    setView({ kind: 'done', link })
  }

  if (view.kind === 'done') return <Done link={view.link} guestData={guest?.hasData ?? false} />
  return (
    <>
      {view.kind === 'form' ? (
        <LinkForm
          token={token}
          link={view.link}
          onDone={() => done(view.link)}
          onGone={() => setView({ kind: 'gone' })}
        />
      ) : (
        <>
          <Title>Cuenta</Title>
          {view.kind === 'checking' && <p role="status" className="m-0 text-soft">Comprobando el link…</p>}
          {view.kind === 'gone' && (
            <>
              <p role="alert" className={warnBox}>Este link ya no sirve. Pedí uno nuevo.</p>
              <p className="m-0 text-sm text-soft">Si ya creaste tu cuenta, probá entrar.</p>
            </>
          )}
          {view.kind === 'failed' && (
            <>
              <p role="alert" className={warnBox}>{view.text}</p>
              <button type="button" onClick={() => void check()} className={primary}>Reintentar</button>
            </>
          )}
        </>
      )}
      {/* sin cuenta no hay barra para salir de acá */}
      {!account && <Link to="/" className={goLink}>Entrar</Link>}
    </>
  )
}

/** Usuario y contraseña para crear la cuenta; en un link de contraseña, el usuario ya está y se pide solo la nueva. */
function LinkForm({ token, link, onDone, onGone }: { token: string; link: LinkInfo; onDone(): void; onGone(): void }) {
  const accounts = useAccountsApi()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string>()
  const working = useRef(false) // dos toques seguidos llegan antes de que la pantalla se redibuje
  const reset = link.kind === 'reset'
  const complete = (reset || username.trim() !== '') && password !== ''

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!complete || working.current) return
    working.current = true
    setSending(true)
    setError(undefined)
    try {
      await accounts.useLink(token, reset ? { password } : { username, password })
      onDone()
    } catch (failure) {
      if (isGone(failure)) return onGone()
      setError(problemText(failure))
      setPassword('')
      setSending(false)
      working.current = false
    }
  }

  return (
    <>
      <Title>{reset ? 'Elegí una contraseña nueva' : 'Creá tu cuenta'}</Title>
      <form onSubmit={submit} className="flex flex-col gap-2">
        <label className={labelText}>
          Usuario
          <input
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={reset ? (link.username ?? '') : username}
            readOnly={reset}
            disabled={sending}
            onChange={(e) => setUsername(e.target.value)}
            className={inputClass}
          />
        </label>
        <label className={labelText}>
          {reset ? 'Contraseña nueva' : 'Contraseña'}
          <input
            name={reset ? 'new-password' : 'password'}
            type="password"
            autoComplete="new-password"
            value={password}
            disabled={sending}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
          />
        </label>
        <button type="submit" disabled={sending || !complete} className={primary}>
          {sending ? 'Guardando…' : reset ? 'Guardar contraseña' : 'Crear cuenta'}
        </button>
      </form>
      {error && <p role="alert" className={warnBox}>{error}</p>}
    </>
  )
}

/** No entra sola: en iPhone el link abre en Safari, y la app instalada tiene sus datos aparte. */
function Done({ link, guestData }: { link: LinkInfo; guestData: boolean }) {
  const { account } = useAccount()
  const reset = link.kind === 'reset'
  // con la misma cuenta activa se puede ir derecho: Cuenta pide la contraseña nueva
  const other = account && account.username !== link.username ? account : undefined
  let text = 'Ya podés entrar con la contraseña nueva.'
  if (!reset) {
    if (!isSafariNotInstalled()) {
      text = 'Ya podés entrar con tu usuario y contraseña. En el iPhone, la app se instala desde Safari: Compartir → Agregar a inicio.'
    } else if (!account && guestData) {
      // los datos de Safari solo se pueden sumar entrando en Safari
      text = 'Entrá primero acá, para sumar a tu cuenta lo que ya cargaste en Safari. Después instalá la app: Compartir → Agregar a inicio.'
    } else {
      text = 'Instalá la app: Compartir → Agregar a inicio. Después abrila desde ahí y entrá con tu usuario y contraseña.'
    }
  }

  return (
    <>
      <Title>{reset ? 'Listo: cambiaste la contraseña.' : 'Tu cuenta está lista'}</Title>
      <p role="status" className="m-0 text-soft">{text}</p>
      {other ? (
        <>
          <p className={warnBox}>En este navegador ya hay una cuenta: primero salí de {other.username}.</p>
          <Link to="/cuenta" className={goLink}>Ir a Cuenta</Link>
        </>
      ) : (
        <Link to={account ? '/cuenta' : '/'} className={goLink}>Entrar acá</Link>
      )}
    </>
  )
}
