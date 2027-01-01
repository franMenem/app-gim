/** At the top of "Avisos": this phone's switch or, if it cannot be, why. */
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { PhoneState, PhoneStatus } from '../data/reminders/phone'
import { row } from './reminderStyles'
import { Switch } from './Switch'

const SWITCH_TEXT = {
  loading: 'Comprobando…',
  off: 'Apagados. Los de la lista no te llegan acá.',
  on: 'Prendidos. Llegan con la app cerrada.',
}

const NOTES: Record<Exclude<PhoneStatus, keyof typeof SWITCH_TEXT>, [title: string, text: string]> = {
  install: ['Falta instalar la app', 'En Safari tocá Compartir y después Agregar a inicio. Los avisos solo llegan con la app instalada.'],
  blocked: ['El iPhone tiene bloqueados los avisos', 'Abrí Ajustes, Notificaciones, Gimnasio y prendé Permitir notificaciones.'],
  unavailable: ['Todavía no están disponibles', 'Tus avisos quedan guardados y podés marcarlos igual.'],
  unsupported: ['Este navegador no puede recibir avisos', 'Tus avisos quedan guardados y podés marcarlos igual.'],
  stopped: ['Este teléfono dejó de recibir avisos', 'A veces el iPhone corta el permiso.'],
  expired: ['Falta tu contraseña', 'Este teléfono no va a sonar hasta que la pongas.'],
}

const action = 'mt-2 flex h-11 items-center justify-center rounded-[10px] bg-power text-[15px] font-bold text-ground disabled:opacity-40'

/**
 * `ready`: the key was already requested. Before that, turning on would give "offline"; turning off does not use it.
 * `onToggle` is called in the same tap.
 */
export function PhoneCard({ status, busy, ready, onToggle }: Pick<PhoneState, 'status' | 'busy'> & { ready: boolean; onToggle(): void }) {
  if (status === 'loading' || status === 'off' || status === 'on') {
    return (
      <div className={`${row} rounded-2xl bg-surface`}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`flex-none ${status === 'on' ? 'text-accent' : 'text-muted'}`}>
          <path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9" />
          <path d="M10 20a2 2 0 0 0 4 0" />
        </svg>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="font-semibold">Avisos en este teléfono</span>
          <span className="text-sm text-muted">{SWITCH_TEXT[status]}</span>
        </div>
        <Switch
          label="Avisos en este teléfono"
          checked={status !== 'off'}
          disabled={(!ready && status !== 'on') || busy || status === 'loading'}
          onClick={onToggle}
        />
      </div>
    )
  }

  const [title, text] = NOTES[status]
  let button: ReactNode
  if (status === 'stopped') {
    button = <button type="button" disabled={!ready || busy} onClick={onToggle} className={action}>Volver a prender</button>
  } else if (status === 'expired') {
    button = <Link to="/cuenta" className={action}>Ir a Cuenta</Link>
  }
  return (
    <section className="flex flex-col gap-1 rounded-2xl bg-powerbg p-3.5">
      <p className="m-0 font-semibold text-power">{title}</p>
      <p className="m-0 text-[15px] text-powersoft">{text}</p>
      {button}
    </section>
  )
}
