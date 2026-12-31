/**
 * "Avisos": this phone, the list and, on arriving from a notification (`?aviso=&dia=&hora=`), that reminder in large.
 */
import { useEffect, useId, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ListCard } from '../../components/ListCard'
import { PhoneCard } from '../../components/PhoneCard'
import { errorText, LIMIT_TEXT, reminderName, row, SAVE_FAILED, sectionTitle, UNSYNCED_TEXT } from '../../components/reminderStyles'
import { ScreenHeader } from '../../components/ScreenHeader'
import { Switch } from '../../components/Switch'
import { StockWarnings } from '../../components/StockWarnings'
import { DayReminderList, doseText, TakenButton } from '../../components/TakenRows'
import { ReminderLimitError } from '../../data/dexie/reminders'
import {
  useDayReminders, useLingeringUnsynced, useMonthReminderLogs, usePhoneReminders, useReminderView, useReminderViews, useToday,
} from '../../data/hooks'
import type { PhoneError } from '../../data/reminders/phone'
import { useRepos } from '../../data/ReposProvider'
import type { ReminderView } from '../../data/repositories'
import { formatDays, isCalendarDay, isTimeOfDay, localDay, reminderLogId } from '../../domain/reminders'
import type { Reminder } from '../../domain/types'
import {
  capitalize, formatDoseDays, formatQuantity, formatShortDate, formatTimeOfDay, formatTimes, parseDay,
} from '../../lib/format'
import { useSyncOnce } from '../useSyncOnce'

const PHONE_ERRORS: Record<PhoneError, string> = {
  offline: 'Sin señal. Probá de nuevo cuando vuelva.',
  failed: 'No se pudo. Probá de nuevo.',
  wait: 'Esperá unos segundos y probá de nuevo.',
}

export function Reminders() {
  const [params] = useSearchParams()
  const { loadKey } = usePhoneReminders()
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let mounted = true
    void loadKey().then(() => mounted && setReady(true))
    return () => {
      mounted = false
    }
  }, [loadKey])

  const id = params.get('aviso')
  const day = params.get('dia')
  const hour = params.get('hora')
  const time = hour !== null && isTimeOfDay(hour) ? hour : null
  const overview = <Overview ready={ready} />

  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-[22px] px-5 pb-10 pt-6">
      <ScreenHeader title="Avisos" back="/" backLabel="Volver a Hoy" />
      {id && isCalendarDay(day)
        ? <Focus key={`${id} ${day} ${time}`} id={id} day={day} time={time}>{overview}</Focus>
        : overview}
    </main>
  )
}

/**
 * The notification's reminder, with what was taken on its day. With a `time` that this phone does not know yet, a sync
 * is requested and that time is shown without a button: another one is never offered meanwhile. If it is still not
 * there afterwards, or without `time` and with several times, they are all listed without choosing any. If the reminder
 * does not exist, `children`.
 */
function Focus({ id, day, time, children }: { id: string; day: string; time: string | null; children: ReactNode }) {
  const [unknownHour, setUnknownHour] = useState(false)
  const synced = useSyncOnce(unknownHour)
  const { view, fresh } = useReminderView(id, synced)
  const today = useToday()
  const items = useDayReminders(day)
  // by month and not by `items`: a paused reminder is not among the day's ones
  const logs = useMonthReminderLogs(day.slice(0, 7))
  const unsynced = useLingeringUnsynced()
  const nameId = useId()
  const found = time === null
    ? (view?.times.length === 1 ? view.times[0] : undefined)
    : view?.times.find(t => t.time === time)
  if (!unknownHour && time !== null && view !== undefined && !found) setUnknownHour(true)

  if (view === undefined || !items || !logs) return null
  const waiting = unknownHour && !found && !(synced && fresh)
  if (view === null && !waiting) return <>{children}</>

  const yesterday = parseDay(today)
  yesterday.setDate(yesterday.getDate() - 1)
  const relative = day === today ? 'hoy' : day === localDay(yesterday) ? 'ayer' : undefined
  const date = formatShortDate(parseDay(day))
  const when = capitalize(relative ?? date)
  const name = view?.reminder.name ?? 'Aviso'
  const logOf = (slot: string) => logs.find(log => log.id === reminderLogId(id, day, slot))
  const rest = items.filter(item => item.reminder.id !== id || (found !== undefined && item.slot !== found.slot))

  const shown = waiting ? time : found?.time
  const heading = (
    <div>
      <span className="text-sm text-muted">
        {shown ? [`${when} a las ${formatTimeOfDay(shown)}`, !waiting && view && doseText(view)].filter(Boolean).join(' · ') : when}
        {unsynced.has(id) && ` · ${UNSYNCED_TEXT}`}
      </span>
      <h2 id={nameId} className="m-0 mt-0.5 font-display text-[40px] font-bold leading-none [overflow-wrap:anywhere]">{name}</h2>
    </div>
  )

  return (
    <>
      <section className="flex flex-col gap-4 rounded-2xl border border-accent bg-surface p-5">
        {heading}
        {waiting && <p role="status" className="m-0 text-[15px] font-semibold text-muted">actualizando…</p>}
        {!waiting && found && <TakenButton reminderId={id} day={day} slot={found.slot} log={logOf(found.slot)} describedBy={nameId} large />}
        {!waiting && !found && view && (
          <ul aria-label={`Horas de ${name}`} className="m-0 flex list-none flex-col divide-y divide-line p-0">
            {view.times.map(({ slot, time }) => (
              <li key={slot} className="flex min-h-14 flex-wrap items-center justify-between gap-3 py-1.5">
                <span className="font-semibold">{formatTimeOfDay(time)}</span>
                <TakenButton reminderId={id} day={day} slot={slot} log={logOf(slot)} describedBy={nameId} />
              </li>
            ))}
          </ul>
        )}
      </section>
      {!waiting && rest.length > 0 && (
        <section aria-labelledby="other-reminders" className="flex flex-col gap-2">
          <h2 id="other-reminders" className={sectionTitle}>Lo demás {relative ? `de ${relative}` : `del ${date}`}</h2>
          <DayReminderList items={rest} day={day} unsynced={unsynced} />
        </section>
      )}
    </>
  )
}

function Overview({ ready }: { ready: boolean }) {
  const { status, busy, error, enable, disable, sendTest } = usePhoneReminders()
  const reminders = useReminderViews()
  const unsynced = useLingeringUnsynced()
  /** The last action was the test: its result goes next to its button and not next to the switch. */
  const [test, setTest] = useState<'sent' | 'tried'>()

  const toggle = () => {
    setTest(undefined)
    void (status === 'on' ? disable() : enable())
  }
  const send = async () => {
    setTest('tried')
    const sent = await sendTest()
    if (sent) setTest('sent')
  }
  const phoneError = error && <p role="alert" className={errorText}>{PHONE_ERRORS[error]}</p>

  return (
    <>
      <div className="flex flex-col gap-2">
        <PhoneCard status={status} busy={busy} ready={ready} onToggle={toggle} />
        {!test && phoneError}
      </div>

      {reminders && <ReminderList reminders={reminders} unsynced={unsynced} />}

      <StockWarnings />

      <Link to="/avisos/nuevo" className="flex h-14 flex-none items-center justify-center rounded-xl bg-accent text-[17px] font-bold text-onaccent">
        Agregar aviso
      </Link>

      <ListCard>
        <li>
          <Link to="/avisos/historial" className={`${row} text-fg`}>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-semibold">Historial</span>
              <span className="text-sm text-muted">Qué tomaste cada día</span>
            </span>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none text-muted">
              <path d="M9 5l7 7-7 7" />
            </svg>
          </Link>
        </li>
      </ListCard>

      {status === 'on' && (
        <div className="-mt-2 flex flex-col items-center gap-1 text-center">
          <button type="button" disabled={busy} onClick={() => void send()} className="min-h-12 px-3 font-semibold text-accent disabled:opacity-40">
            Mandar uno de prueba
          </button>
          {test === 'sent' && <p role="status" className="m-0 text-sm font-semibold text-done">Listo: salió. Tiene que llegar en un momento.</p>}
          {test === 'tried' && phoneError}
        </div>
      )}
    </>
  )
}

function ReminderList({ reminders, unsynced }: { reminders: ReminderView[]; unsynced: ReadonlySet<string> }) {
  const repos = useRepos()
  const [problem, setProblem] = useState<string>()

  const toggle = ({ id, isActive }: Reminder) => {
    setProblem(undefined)
    repos.reminders.setActive(id, !isActive)
      .catch((error: unknown) => setProblem(error instanceof ReminderLimitError ? LIMIT_TEXT : SAVE_FAILED))
  }

  return (
    <section aria-labelledby="my-reminders" className="flex flex-col gap-2">
      <h2 id="my-reminders" className={sectionTitle}>Mis avisos</h2>
      {reminders.length === 0 ? (
        <p className="m-0 text-sm text-muted">Todavía no creaste ninguno.</p>
      ) : (
        <>
          <ListCard>
            {/* the paused ones, at the end */}
            {[...reminders].sort((a, b) => Number(b.reminder.isActive) - Number(a.reminder.isActive)).map(({ reminder, times, plan, stock }) => (
              <li key={reminder.id} className={row}>
                <div className="flex min-w-0 flex-1 flex-col">
                  <Link to={`/avisos/${reminder.id}`} className="flex min-h-11 flex-col justify-center text-fg">
                    <span className={`${reminderName} ${reminder.isActive ? '' : 'text-muted'}`}>{reminder.name}</span>
                    <span className="text-sm text-muted">
                      {[
                        formatTimes(times.map(t => t.time)),
                        formatDays(reminder.days),
                        !reminder.isActive && 'en pausa',
                        unsynced.has(reminder.id) && UNSYNCED_TEXT,
                      ].filter(Boolean).join(' · ')}
                    </span>
                  </Link>
                  {plan?.unit !== undefined && (
                    <Link to={`/avisos/${reminder.id}/stock`} className="flex min-h-11 items-center gap-1 text-sm font-semibold text-accent">
                      <span>
                        {stock
                          ? `${stock.remaining === 1 ? 'Queda' : 'Quedan'} ${formatQuantity(stock.remaining, plan.unit)} · ${formatDoseDays(stock.days)}`
                          : 'Falta cargar cuánto tenés'}
                      </span>
                      <span aria-hidden="true">›</span>
                    </Link>
                  )}
                </div>
                <Switch label={reminder.name} checked={reminder.isActive} onClick={() => toggle(reminder)} />
              </li>
            ))}
          </ListCard>
          <p className="m-0 text-sm text-muted">Tocá el nombre para cambiarlo o borrarlo.</p>
        </>
      )}
      {/* also because of what was deleted, which no longer has a row */}
      {unsynced.size > 0 && <p className="m-0 text-sm text-muted">Lo que falta subir todavía no cambia lo que suena.</p>}
      {problem && <p role="alert" className={errorText}>{problem}</p>}
    </section>
  )
}
