/** "Tomado" y lo que lo rodea: en Hoy, en el aviso grande y en lo demás de ese día. */
import { useId, useState } from 'react'
import type { DayReminder } from '../data/hooks'
import { useRepos } from '../data/ReposProvider'
import type { ReminderLog } from '../domain/types'
import { formatTime, formatTimeOfDay } from '../lib/format'
import { ListCard } from './ListCard'
import { errorText, reminderName, row, SAVE_FAILED, UNSYNCED_TEXT } from './reminderStyles'

/** Marca o deshace siempre sobre `day`, el que muestra la pantalla: nunca el del reloj al tocar. */
export function TakenButton({ reminderId, day, log, describedBy, large }: {
  reminderId: string
  day: string
  log?: ReminderLog
  describedBy?: string
  large?: boolean
}) {
  const { reminders } = useRepos()
  const [failed, setFailed] = useState(false)
  const toggle = () => {
    setFailed(false)
    const done = log ? reminders.undoTaken(reminderId, day) : reminders.markTaken(reminderId, day)
    done.catch(() => setFailed(true))
  }
  const size = large ? 'h-14 w-full justify-center text-[17px]' : 'h-11 flex-none text-[15px]'

  return (
    <>
      {log ? (
        <button
          type="button"
          aria-label={`Tomado a las ${formatTime(log.takenAt)}. Tocar para deshacer`}
          aria-describedby={describedBy}
          onClick={toggle}
          className={`flex items-center gap-1.5 rounded-xl bg-donebg px-3 font-bold text-done ${size}`}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
          {formatTime(log.takenAt)}
        </button>
      ) : (
        <button
          type="button"
          aria-describedby={describedBy}
          onClick={toggle}
          className={`flex items-center rounded-xl bg-accent px-4 font-bold text-onaccent ${size}`}
        >
          Tomado
        </button>
      )}
      {failed && <p role="alert" className={errorText}>{SAVE_FAILED}</p>}
    </>
  )
}

export function DayReminderList({ items, day, unsynced }: { items: DayReminder[]; day: string; unsynced: ReadonlySet<string> }) {
  return (
    <ListCard>
      {items.map(item => <DayReminderRow key={item.reminder.id} {...item} day={day} unsynced={unsynced.has(item.reminder.id)} />)}
    </ListCard>
  )
}

function DayReminderRow({ reminder, log, day, unsynced }: DayReminder & { day: string; unsynced: boolean }) {
  const nameId = useId()
  return (
    <li className={`${row} flex-wrap`}>
      <div className="flex min-w-0 flex-1 flex-col">
        <span id={nameId} className={reminderName}>{reminder.name}</span>
        <span className="text-sm text-muted">
          {formatTimeOfDay(reminder.timeOfDay)}
          {unsynced && ` · ${UNSYNCED_TEXT}`}
        </span>
      </div>
      <TakenButton reminderId={reminder.id} day={day} log={log} describedBy={nameId} />
    </li>
  )
}
