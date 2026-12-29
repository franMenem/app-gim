import { Link } from 'react-router-dom'
import { NOT_FETCHED_TEXT } from './cloudTexts'

/** La primera sincronización falló: los datos de la cuenta todavía no están. */
export function NotFetchedNotice() {
  return (
    <section className="flex flex-col rounded-2xl bg-powerbg px-3.5 pb-1 pt-3.5">
      <p className="m-0 text-[15px] font-semibold text-power">{NOT_FETCHED_TEXT}</p>
      <Link to="/cuenta" className="flex min-h-11 items-center text-sm font-semibold text-accent underline">Ver Cuenta</Link>
    </section>
  )
}
