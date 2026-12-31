/**
 * The page that an invitation or password link opens (`/cuenta/link#<token>`). It does not require an account, activate
 * one or touch the training data. The token is a secret: it lives only in memory.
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

/** The token from the address, removed from it as soon as it is read. Opening another link changes only the `#`. */
function useLinkToken(): string {
  const [token, setToken] = useState(readToken)
  useEffect(() => {
    function take() {
      if (!window.location.hash) return // also StrictMode's second pass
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
  | { kind: 'failed'; text: string } // it could not be checked
  | { kind: 'form' | 'done'; link: LinkInfo }

const isGone = (error: unknown) => error instanceof AccountError && error.code === 'link_gone'

function Title({ children }: { children: ReactNode }) {
  return <h1 className="m-0 font-display text-3xl font-bold">{children}</h1>
}

/** Everything about a link: with another token it starts from scratch (`key`). */
function LinkPage({ token }: { token: string }) {
  const accounts = useAccountsApi()
  const { account, syncNow } = useAccount()
  // read right away: `Done` needs it as soon as it renders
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
    if (!token || started.current) return // StrictMode runs the effect twice: it is checked once
    started.current = true
    void check()
  }, [])

  /**
   * The new password of the active account closes its session: by syncing now, "Cuenta" asks for it without waiting.
   */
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
      {/* without an account there is no bar to get out of here */}
      {!account && <Link to="/" className={goLink}>Entrar</Link>}
    </>
  )
}

/**
 * Username and password to create the account; on a password link, the user already exists and only the new one is
 * asked.
 */
function LinkForm({ token, link, onDone, onGone }: { token: string; link: LinkInfo; onDone(): void; onGone(): void }) {
  const accounts = useAccountsApi()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string>()
  const working = useRef(false) // two quick taps arrive before the screen re-renders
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

/** It does not sign in by itself: on iPhone the link opens in Safari, and the installed app keeps its data apart. */
function Done({ link, guestData }: { link: LinkInfo; guestData: boolean }) {
  const { account } = useAccount()
  const reset = link.kind === 'reset'
  // with the same account active one can go straight: "Cuenta" asks for the new password
  const other = account && account.username !== link.username ? account : undefined
  let text = 'Ya podés entrar con la contraseña nueva.'
  if (!reset) {
    if (!isSafariNotInstalled()) {
      text = 'Ya podés entrar con tu usuario y contraseña. En el iPhone, la app se instala desde Safari: Compartir → Agregar a inicio.'
    } else if (!account && guestData) {
      // Safari's data can only be added by signing in from Safari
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
