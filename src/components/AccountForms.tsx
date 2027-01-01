/** The forms of the "Cuenta" section: sign in (or enter the password again) and change it. */
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Account } from '../data/accounts/device'
import { box, labelText, outline, primary } from './accountStyles'
import type { Actions } from './useAccountActions'

const inputClass = 'border text-base font-normal text-fg disabled:opacity-40'
const smallInput = 'h-11 rounded-[10px] border-line bg-ground px-3'
const largeInput = 'h-[52px] rounded-xl border-line2 bg-surface px-4' // the one in "Entrar"
const largeButton = 'mt-2 h-[52px] rounded-xl bg-accent text-base font-bold text-onaccent disabled:opacity-40'

/** Without `account`, it asks for username and password; with `account` (expired access), only the password. */
export function LoginForm({ account, actions: { cloud, doing, run }, blocked, describedBy, large, onEdit }: {
  account?: Account; actions: Actions; blocked?: boolean; describedBy?: string; large?: boolean
  /** Something was typed. */
  onEdit?(): void
}) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const complete = (account !== undefined || username.trim() !== '') && password !== ''
  const busy = Boolean(doing)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!complete || blocked) return
    const result = await run('enter', () => (account ? cloud.reenter(password) : cloud.enter(username, password)))
    if (result) setPassword('')
  }

  return (
    <form onSubmit={submit} className={`flex flex-col ${large ? 'gap-4' : 'gap-2'}`}>
      <label className={labelText}>
        Usuario
        <input
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={account ? account.username : username}
          readOnly={account !== undefined}
          disabled={busy}
          onChange={(e) => {
            setUsername(e.target.value)
            onEdit?.()
          }}
          className={`${inputClass} ${large ? largeInput : smallInput}`}
        />
      </label>
      <label className={labelText}>
        Contraseña
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          disabled={busy}
          onChange={(e) => {
            setPassword(e.target.value)
            onEdit?.()
          }}
          className={`${inputClass} ${large ? largeInput : smallInput}`}
        />
      </label>
      <button type="submit" disabled={busy || blocked || !complete} aria-describedby={describedBy} className={large ? largeButton : primary}>
        {doing === 'enter' ? 'Entrando…' : 'Entrar'}
      </button>
    </form>
  )
}

export function PasswordForm({ account, actions: { cloud, doing, run, clearError }, onClose }: {
  account: Account; actions: Actions; onClose(changed: boolean): void
}) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const first = useRef<HTMLInputElement>(null)
  useEffect(() => first.current?.focus(), [])
  const busy = Boolean(doing)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!current || !next) return
    const result = await run('password', () => cloud.changePassword(current, next))
    if (!result) return
    setCurrent('')
    setNext('')
    if (result.kind === 'changed') onClose(true)
  }

  return (
    <form onSubmit={submit} className={box}>
      {/* so that the phone knows which account the password it saves belongs to */}
      <input type="text" name="username" autoComplete="username" value={account.username} readOnly hidden className="text-base" />
      <label className={labelText}>
        Contraseña actual
        <input ref={first} name="password" type="password" autoComplete="current-password" value={current} disabled={busy} onChange={(e) => setCurrent(e.target.value)} className={`${inputClass} ${smallInput}`} />
      </label>
      <label className={labelText}>
        Contraseña nueva
        <input name="new-password" type="password" autoComplete="new-password" value={next} disabled={busy} onChange={(e) => setNext(e.target.value)} className={`${inputClass} ${smallInput}`} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            clearError()
            onClose(false)
          }}
          className={outline}
        >
          Cancelar
        </button>
        <button type="submit" disabled={busy || !current || !next} className={primary}>
          {doing === 'password' ? 'Guardando…' : 'Guardar contraseña'}
        </button>
      </div>
    </form>
  )
}
