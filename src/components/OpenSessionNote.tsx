import { Link } from 'react-router-dom'

export const OPEN_SESSION_TEXT = 'Terminá la sesión abierta para hacer esto'

/** Aviso de que la acción está bloqueada porque hay una sesión abierta, con el camino de vuelta a ella. */
export function OpenSessionNote({ dayId, id, text = OPEN_SESSION_TEXT }: { dayId: string; id?: string; text?: string }) {
  return (
    <p id={id} className="m-0 flex flex-col gap-1 rounded-xl bg-powerbg px-3.5 py-3 text-sm text-power">
      <span className="font-semibold">{text}</span>
      <Link to={`/dia/${dayId}`} className="font-semibold text-accent underline">Volver a la sesión</Link>
    </p>
  )
}
