/** Los formularios de la sección Cuenta: entrar (o volver a poner la contraseña) y cambiarla. */
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Account } from '../data/accounts/device'
import { box, labelText, outline, primary } from './accountStyles'
import type { Actions } from './useAccountActions'

const inputClass = 'h-11 rounded-[10px] border border-line bg-ground px-3 text-base font-normal text-fg disabled:opacity-40'

/** Sin `account`, pide usuario y contraseña; con `account` (acceso vencido), solo la contraseña. */
export function LoginForm({ account, actions: { cloud, doing, run }, blocked, describedBy }: {
  account?: Account; actions: Actions; blocked?: boolean; describedBy?: string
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
    <form onSubmit={submit} className="flex flex-col gap-2">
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
          onChange={(e) => setUsername(e.target.value)}
          className={inputClass}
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
          onChange={(e) => setPassword(e.target.value)}
          className={inputClass}
        />
      </label>
      <button type="submit" disabled={busy || blocked || !complete} aria-describedby={describedBy} className={primary}>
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
      {/* para que el teléfono sepa de qué cuenta es la contraseña que guarda */}
      <input type="text" name="username" autoComplete="username" value={account.username} readOnly hidden className="text-base" />
      <label className={labelText}>
        Contraseña actual
        <input ref={first} name="password" type="password" autoComplete="current-password" value={current} disabled={busy} onChange={(e) => setCurrent(e.target.value)} className={inputClass} />
      </label>
      <label className={labelText}>
        Contraseña nueva
        <input name="new-password" type="password" autoComplete="new-password" value={next} disabled={busy} onChange={(e) => setNext(e.target.value)} className={inputClass} />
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
