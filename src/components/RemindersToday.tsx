/** What "Hoy" shows about reminders. */
import { Link } from 'react-router-dom'
import { useDayReminders, useHasActiveReminders, useLingeringUnsynced, usePhoneReminders, useReminders, useToday } from '../data/hooks'
import { ListCard } from './ListCard'
import { sectionTitle } from './reminderStyles'
import { StockWarnings } from './StockWarnings'
import { DayReminderList } from './TakenRows'

export function RemindersToday() {
  const day = useToday()
  const reminders = useReminders()
  const items = useDayReminders(day)
  const unsynced = useLingeringUnsynced()
  if (!reminders) return null

  if (reminders.length === 0) {
    return (
      <ListCard>
        <li>
          <Link to="/avisos" className="flex min-h-14 items-center gap-3 px-4 py-2.5 text-fg">
            <span className="flex-1 font-semibold">Avisos y suplementos</span>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none text-muted">
              <path d="M9 5l7 7-7 7" />
            </svg>
          </Link>
        </li>
      </ListCard>
    )
  }

  return (
    <section aria-labelledby="todays-reminders" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h2 id="todays-reminders" className={sectionTitle}>Avisos de hoy</h2>
        <Link to="/avisos" className="-my-3 flex h-11 items-center text-sm font-semibold text-accent">Ver todos</Link>
      </div>
      {items && (items.length > 0
        ? <DayReminderList items={items} day={day} unsynced={unsynced} />
        : <p className="m-0 rounded-2xl bg-surface px-4 py-3 text-sm text-muted">Hoy no tenés ninguno.</p>)}
      <StockWarnings />
    </section>
  )
}

const box = 'flex items-center gap-1 rounded-xl bg-powerbg py-1 pl-3.5 pr-1'
const text = 'm-0 flex-1 text-[15px] text-powersoft'
const link = 'font-semibold text-power underline'

/** Under the title: there are active reminders and they will not ring on this phone. */
export function RemindersNotice() {
  const { status, hasKey, noticeHidden, wasOn, hideNotice, disable } = usePhoneReminders()
  const active = useHasActiveReminders()
  if (!active) return null

  if (status === 'expired') {
    return (
      <div className={box}>
        <p className={`${text} py-2`}>
          Este teléfono no va a sonar hasta que pongas tu contraseña.{' '}
          <Link to="/cuenta" className={link}>Ir a Cuenta</Link>
        </p>
      </div>
    )
  }

  const lost = wasOn && (status === 'stopped' || status === 'blocked')
  if (!lost && (status !== 'off' || !hasKey || noticeHidden)) return null
  return (
    <div className={box}>
      <p className={`${text} py-2`}>
        {lost ? 'Este teléfono dejó de recibir avisos.' : 'Apagados en este teléfono.'}{' '}
        <Link to="/avisos" className={link}>{lost ? 'Ver cómo arreglarlo' : 'Prender'}</Link>
      </p>
      <button
        type="button"
        aria-label={lost ? 'Dejarlos apagados en este teléfono' : 'Cerrar'}
        onClick={lost ? () => void disable() : hideNotice}
        className="flex h-11 w-11 flex-none items-center justify-center text-powersoft"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </div>
  )
}
