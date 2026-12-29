/** Avisos: este teléfono, la lista y, al llegar desde una notificación (`?aviso=&dia=`), ese aviso en grande. */
import { useEffect, useId, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ListCard } from '../../components/ListCard'
import { PhoneCard } from '../../components/PhoneCard'
import { errorText, LIMIT_TEXT, reminderName, row, SAVE_FAILED, sectionTitle, UNSYNCED_TEXT } from '../../components/reminderStyles'
import { ScreenHeader } from '../../components/ScreenHeader'
import { Switch } from '../../components/Switch'
import { DayReminderList, TakenButton } from '../../components/TakenRows'
import { ReminderLimitError } from '../../data/dexie/reminders'
import {
  useDayReminders, useLingeringUnsynced, useMonthReminderLogs, usePhoneReminders, useReminder, useReminders, useToday,
} from '../../data/hooks'
import type { PhoneError } from '../../data/reminders/phone'
import { useRepos } from '../../data/ReposProvider'
import { formatDays, isCalendarDay, localDay } from '../../domain/reminders'
import type { Reminder } from '../../domain/types'
import { capitalize, formatShortDate, formatTimeOfDay, parseDay } from '../../lib/format'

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
  const overview = <Overview ready={ready} />

  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-[22px] px-5 pb-10 pt-6">
      <ScreenHeader title="Avisos" back="/" backLabel="Volver a Hoy" />
      {id && isCalendarDay(day) ? <Focus id={id} day={day}>{overview}</Focus> : overview}
    </main>
  )
}

/** El aviso de la notificación, con lo tomado de su día. Si no existe, `children`. */
function Focus({ id, day, children }: { id: string; day: string; children: ReactNode }) {
  const reminder = useReminder(id)
  const today = useToday()
  const items = useDayReminders(day)
  // por mes y no por `items`: un aviso pausado no está entre los del día
  const logs = useMonthReminderLogs(day.slice(0, 7))
  const unsynced = useLingeringUnsynced()
  const nameId = useId()

  if (reminder === null) return <>{children}</>
  if (!reminder || !items || !logs) return null

  const yesterday = parseDay(today)
  yesterday.setDate(yesterday.getDate() - 1)
  const relative = day === today ? 'hoy' : day === localDay(yesterday) ? 'ayer' : undefined
  const date = formatShortDate(parseDay(day))
  const rest = items.filter(item => item.reminder.id !== id)

  return (
    <>
      <section className="flex flex-col gap-4 rounded-2xl border border-accent bg-surface p-5">
        <div>
          <span className="text-sm text-muted">
            {capitalize(relative ?? date)} a las {formatTimeOfDay(reminder.timeOfDay)}
            {unsynced.has(id) && ` · ${UNSYNCED_TEXT}`}
          </span>
          <h2 id={nameId} className="m-0 mt-0.5 font-display text-[40px] font-bold leading-none [overflow-wrap:anywhere]">{reminder.name}</h2>
        </div>
        <TakenButton reminderId={id} day={day} log={logs.find(log => log.reminderId === id && log.day === day)} describedBy={nameId} large />
      </section>
      {rest.length > 0 && (
        <section aria-labelledby="lo-demas" className="flex flex-col gap-2">
          <h2 id="lo-demas" className={sectionTitle}>Lo demás {relative ? `de ${relative}` : `del ${date}`}</h2>
          <DayReminderList items={rest} day={day} unsynced={unsynced} />
        </section>
      )}
    </>
  )
}

function Overview({ ready }: { ready: boolean }) {
  const { status, busy, error, enable, disable, sendTest } = usePhoneReminders()
  const reminders = useReminders()
  const unsynced = useLingeringUnsynced()
  /** La última acción fue la prueba: su resultado va junto a su botón y no junto al interruptor. */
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

function ReminderList({ reminders, unsynced }: { reminders: Reminder[]; unsynced: ReadonlySet<string> }) {
  const repos = useRepos()
  const [problem, setProblem] = useState<string>()

  const toggle = ({ id, isActive }: Reminder) => {
    setProblem(undefined)
    repos.reminders.setActive(id, !isActive)
      .catch((error: unknown) => setProblem(error instanceof ReminderLimitError ? LIMIT_TEXT : SAVE_FAILED))
  }

  return (
    <section aria-labelledby="mis-avisos" className="flex flex-col gap-2">
      <h2 id="mis-avisos" className={sectionTitle}>Mis avisos</h2>
      {reminders.length === 0 ? (
        <p className="m-0 text-sm text-muted">Todavía no creaste ninguno.</p>
      ) : (
        <>
          <ListCard>
            {/* los que están en pausa, al final */}
            {[...reminders].sort((a, b) => Number(b.isActive) - Number(a.isActive)).map(reminder => (
              <li key={reminder.id} className={row}>
                <Link to={`/avisos/${reminder.id}`} className="flex min-h-11 min-w-0 flex-1 flex-col justify-center text-fg">
                  <span className={`${reminderName} ${reminder.isActive ? '' : 'text-muted'}`}>{reminder.name}</span>
                  <span className="text-sm text-muted">
                    {[
                      formatTimeOfDay(reminder.timeOfDay),
                      formatDays(reminder.days),
                      !reminder.isActive && 'en pausa',
                      unsynced.has(reminder.id) && UNSYNCED_TEXT,
                    ].filter(Boolean).join(' · ')}
                  </span>
                </Link>
                <Switch label={reminder.name} checked={reminder.isActive} onClick={() => toggle(reminder)} />
              </li>
            ))}
          </ListCard>
          <p className="m-0 text-sm text-muted">Tocá el nombre para cambiarlo o borrarlo.</p>
        </>
      )}
      {/* también por lo borrado, que ya no tiene fila */}
      {unsynced.size > 0 && <p className="m-0 text-sm text-muted">Lo que falta subir todavía no cambia lo que suena.</p>}
      {problem && <p role="alert" className={errorText}>{problem}</p>}
    </section>
  )
}
