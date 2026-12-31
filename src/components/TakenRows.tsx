/** "Tomado" and what surrounds it: on "Hoy", in the large reminder and in that day's other ones. */
import { useId, useState } from 'react'
import type { DayReminder } from '../data/hooks'
import type { ReminderView } from '../data/repositories'
import { useRepos } from '../data/ReposProvider'
import type { ReminderLog } from '../domain/types'
import { formatDoseDays, formatQuantity, formatTime, formatTimeOfDay } from '../lib/format'
import { ListCard } from './ListCard'
import { errorText, reminderName, row, SAVE_FAILED, UNSYNCED_TEXT } from './reminderStyles'

/** Always marks or undoes on `day`, the one the screen shows: never the clock's day at the time of the tap. */
export function TakenButton({ reminderId, day, slot, log, describedBy, large }: {
  reminderId: string
  slot: string
  day: string
  log?: ReminderLog
  describedBy?: string
  large?: boolean
}) {
  const { reminders } = useRepos()
  const [failed, setFailed] = useState(false)
  const toggle = () => {
    setFailed(false)
    const done = log ? reminders.undoTaken(reminderId, day, slot) : reminders.markTaken(reminderId, day, slot)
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
      {items.map(item => <DayReminderRow key={`${item.reminder.id}:${item.slot}`} {...item} day={day} unsynced={unsynced.has(item.reminder.id)} />)}
    </ListCard>
  )
}

/** "5 g", a supplement's dose; nothing if it does not keep a count. */
export function doseText({ plan }: ReminderView): string | undefined {
  return plan?.unit !== undefined && plan.dose !== undefined ? formatQuantity(plan.dose, plan.unit) : undefined
}

/** In the "Hoy" row, what is left is only said if it is low. */
function lowText({ reminder, stock }: ReminderView): string | undefined {
  if (!stock?.low || !reminder.isActive) return
  if (stock.remaining === 0) return 'no queda nada'
  return `${stock.days > 1 ? 'quedan' : 'queda'} ${formatDoseDays(stock.days)}`
}

function DayReminderRow({ reminder, slot, time, view, log, day, unsynced }: DayReminder & { day: string; unsynced: boolean }) {
  const nameId = useId()
  return (
    <li className={`${row} flex-wrap`}>
      <div className="flex min-w-0 flex-1 flex-col">
        <span id={nameId} className={reminderName}>{reminder.name}</span>
        <span className="text-sm text-muted">
          {[formatTimeOfDay(time), doseText(view), lowText(view), unsynced && UNSYNCED_TEXT].filter(Boolean).join(' · ')}
        </span>
      </div>
      <TakenButton reminderId={reminder.id} day={day} slot={slot} log={log} describedBy={nameId} />
    </li>
  )
}
