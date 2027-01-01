/** What was taken, by name and one month at a time. */
import { useState } from 'react'
import { ListCard } from '../../components/ListCard'
import { row, sectionTitle } from '../../components/reminderStyles'
import { ScreenHeader } from '../../components/ScreenHeader'
import { useMonthReminderLogs, useReminders, useToday } from '../../data/hooks'
import { localDay, monthSummary, type ReminderSummary } from '../../domain/reminders'
import type { ReminderLog } from '../../domain/types'
import { capitalize, formatShortDate, formatTime, parseDay, plural } from '../../lib/format'

const MONTH = new Intl.DateTimeFormat('es-AR', { month: 'long' })
const LAST = 3

/** "AAAA-MM" shifted by `delta` months. */
function shift(month: string, delta: number): string {
  const date = parseDay(`${month}-01`)
  date.setMonth(date.getMonth() + delta)
  return localDay(date).slice(0, 7)
}

export function ReminderHistory() {
  const today = useToday()
  const [shown, setShown] = useState<string>()
  const [chosen, setChosen] = useState<string>()
  const month = shown ?? today.slice(0, 7)
  const reminders = useReminders()
  const logs = useMonthReminderLogs(month)

  // with the current name: renaming a reminder does not split its history
  const current = new Map(reminders?.map(r => [r.id, r.name]))
  const summary = logs && monthSummary(logs, month, current)
  // the active ones in their order, and then what remained taken from a paused, deleted or renamed one
  const names = [...new Set([
    ...(reminders?.filter(r => r.isActive).map(r => r.name) ?? []),
    ...(summary?.map(s => s.name) ?? []),
    ...(chosen === undefined ? [] : [chosen]),
  ])]
  const selected = chosen ?? names[0]

  const move = (delta: number) => {
    setChosen(selected)
    setShown(shift(month, delta))
  }

  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-[22px] px-5 pb-10 pt-6">
      <ScreenHeader title="Historial" back="/avisos" backLabel="Volver a Avisos" />
      {names.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {names.map(name => (
            <button
              key={name}
              type="button"
              aria-pressed={name === selected}
              onClick={() => setChosen(name)}
              className={`min-h-11 min-w-11 max-w-full rounded-[22px] border py-1 text-[15px] [overflow-wrap:anywhere] ${
                name === selected ? 'border-accent bg-accent px-4 font-bold text-onaccent' : 'border-line2 px-3.5 font-semibold'
              }`}
            >
              {name}
            </button>
          ))}
        </div>
      )}
      {reminders && logs && (
        <Month
          month={month}
          today={today}
          logs={logs.filter(log => (current.get(log.reminderId) ?? log.name) === selected)}
          days={summary?.find(s => s.name === selected)?.days ?? []}
          onMove={move}
        />
      )}
    </main>
  )
}

const arrow = 'flex h-11 w-11 items-center justify-center text-fg disabled:text-line2'

function Arrow({ d }: { d: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

/** The calendar and the latest ones of a name: `logs` and `days` are already only its own. */
function Month({ month, today, logs, days, onMove }: {
  month: string
  today: string
  logs: ReminderLog[]
  days: ReminderSummary['days']
  onMove(delta: number): void
}) {
  const first = parseDay(`${month}-01`)
  const current = month === today.slice(0, 7)
  const sameYear = month.slice(0, 4) === today.slice(0, 4)
  const monthName = MONTH.format(first)
  // what has not happened yet is not drawn
  const length = current ? Number(today.slice(8)) : new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  const blanks = (first.getDay() + 6) % 7
  const counts = new Map(days.map(d => [d.day, d]))
  const last = [...logs].sort((a, b) => b.day.localeCompare(a.day) || b.takenAt.localeCompare(a.takenAt)).slice(0, LAST)
  const inMonth = sameYear ? monthName : `${monthName} de ${month.slice(0, 4)}`

  return (
    <>
      <section className="flex flex-col gap-3.5 rounded-2xl bg-surface p-4">
        <div className="flex items-center justify-between">
          <button type="button" aria-label="Mes anterior" onClick={() => onMove(-1)} className={arrow}><Arrow d="M15 5l-7 7 7 7" /></button>
          <h2 className="m-0 text-[17px] font-bold">{capitalize(monthName)}{!sameYear && ` ${month.slice(0, 4)}`}</h2>
          <button type="button" aria-label="Mes siguiente" disabled={current} onClick={() => onMove(1)} className={arrow}><Arrow d="M9 5l7 7-7 7" /></button>
        </div>
        <div className="grid grid-cols-7 gap-1.5">
          {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((letter, i) => (
            <span key={i} className="text-center text-[13px] text-muted">{letter}</span>
          ))}
          {Array.from({ length: blanks }, (_, i) => <span key={`hueco-${i}`} />)}
          {Array.from({ length }, (_, i) => {
            const day = `${month}-${String(i + 1).padStart(2, '0')}`
            const { count = 0, expected = 0 } = counts.get(day) ?? {}
            return <Cell key={day} number={i + 1} count={count} expected={expected} isToday={day === today} />
          })}
        </div>
        <p className="m-0 font-semibold">
          {counts.size === 0 ? `Nada tomado en ${inMonth}` : `Tomado ${plural(counts.size, 'día', 'días')} en ${inMonth}`}
        </p>
      </section>
      {last.length > 0 && (
        <section aria-labelledby="latest" className="flex flex-col gap-2">
          <h2 id="latest" className={sectionTitle}>Últimos</h2>
          <ListCard>
            {last.map(log => (
              <li key={log.id} className={row}>
                <div className="flex flex-col">
                  <span className="font-semibold">{log.day === today ? 'Hoy' : capitalize(formatShortDate(parseDay(log.day)))}</span>
                  <span className="text-sm text-muted">Tomado a las {formatTime(log.takenAt)}</span>
                </div>
              </li>
            ))}
          </ListCard>
        </section>
      )}
    </>
  )
}

function Cell({ number, count, expected, isToday }: { number: number; count: number; expected: number; isToday: boolean }) {
  const partial = count > 0 && count < expected
  const state = count === 0 ? 'sin tomar' : partial ? `tomado ${count} de ${expected}` : count === 1 ? 'tomado' : `tomado ${count} veces`
  return (
    <span
      role="img"
      aria-label={`${number}: ${isToday ? 'hoy, ' : ''}${state}`}
      className={`flex h-10 min-w-0 items-center justify-center gap-0.5 rounded-[10px] text-sm font-semibold ${
        count > 0 ? 'bg-donebg text-done' : 'text-muted'
      } ${isToday ? 'border-2 border-accent' : ''}`}
    >
      {count === 0 ? number : partial ? `${count}/${expected}` : (
        <>
          <svg width={count > 1 ? 14 : 18} height={count > 1 ? 14 : 18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
          {count > 1 && count}
        </>
      )}
    </span>
  )
}
