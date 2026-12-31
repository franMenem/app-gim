/** Add or change a reminder. */
import { useRef, useState, type FormEvent } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { errorText, LIMIT_TEXT, SAVE_FAILED } from '../../components/reminderStyles'
import { ScreenHeader } from '../../components/ScreenHeader'
import { Switch } from '../../components/Switch'
import { cancelButton, primaryButton, Sheet } from '../../components/Sheet'
import { ReminderLimitError } from '../../data/dexie/reminders'
import { useReminderView } from '../../data/hooks'
import type { ReminderDraft, ReminderView } from '../../data/repositories'
import { useRepos } from '../../data/ReposProvider'
import { formatAmount } from '../../domain/food/numbers'
import { isTimeOfDay, MAX_TIMES, validateReminder } from '../../domain/reminders'
import { DEFAULT_WARN_DAYS, MAX_WARN_DAYS, UNITS } from '../../domain/stock'
import { newId } from '../../lib/id'
import { amountError, DECIMALS_TEXT, doseError, parseStockAmount } from '../stockInput'

const EXAMPLES = ['Creatina', 'Proteína', 'Omega 3', 'Vitamina D']
const WEEK = [1, 2, 3, 4, 5, 6, 7]
const DAYS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']

const label = 'flex flex-col gap-1.5 text-sm font-semibold text-soft'
const field = 'w-full min-w-0 rounded-xl border border-line2 bg-surface2 px-3.5 font-semibold text-fg'

export function EditReminder() {
  const { id } = useParams()
  return id ? <Existing key={id} id={id} /> : <Form />
}

function Existing({ id }: { id: string }) {
  const { view } = useReminderView(id)
  if (view === null) return <Navigate to="/avisos" replace />
  return view ? <Form view={view} /> : null
}

/** `key` belongs only to the screen: new times do not have an identifier yet. */
type TimeField = { key: string; slot?: string; time: string }

function Form({ view }: { view?: ReminderView }) {
  const reminder = view?.reminder
  const plan = view?.plan
  const { reminders } = useRepos()
  const navigate = useNavigate()
  const [name, setName] = useState(reminder?.name ?? '')
  const [times, setTimes] = useState<TimeField[]>(() => view?.times.map(t => ({ key: t.slot, ...t })) ?? [{ key: 'primera', time: '09:00' }])
  const [days, setDays] = useState(reminder?.days ?? WEEK)
  const [tracking, setTracking] = useState(plan?.unit !== undefined)
  const [unit, setUnit] = useState<string>(plan?.unit ?? UNITS[0])
  const [dose, setDose] = useState(plan?.dose === undefined ? '' : formatAmount(plan.dose))
  const [count, setCount] = useState('')
  const [warn, setWarn] = useState(String(plan?.warnDays ?? DEFAULT_WARN_DAYS))
  const [tried, setTried] = useState(false)
  const [problem, setProblem] = useState<string>()
  const [deleting, setDeleting] = useState(false)
  const busy = useRef(false)

  const repeated = new Set(times.map(t => t.time)).size !== times.length
  const fields = { name: name.trim(), timeOfDay: times[0].time, days }
  const valid = validateReminder(fields) && times.every(t => isTimeOfDay(t.time)) && !repeated

  // how much there is gets asked when the count is turned on or the unit changes
  const asksCount = tracking && unit !== plan?.unit
  const doseValue = parseStockAmount(dose)
  const countValue = parseStockAmount(count)
  const warnValue = /^\d+$/.test(warn.trim()) ? Number(warn) : 0
  const doseProblem = tracking ? doseError(doseValue, 'Escribí cuánto tomás.') : undefined
  const countProblem = asksCount ? amountError(countValue, 'Escribí cuánto tenés.') : undefined
  const warnProblem = tracking && !(warnValue >= 1 && warnValue <= MAX_WARN_DAYS) ? `Escribí un número de 1 a ${MAX_WARN_DAYS}.` : undefined
  // what is missing is said on trying to save; extra decimals, right away
  const show = (problem: string | undefined) => (problem !== undefined && (tried || problem === DECIMALS_TEXT) ? problem : undefined)

  const draft = (): ReminderDraft => ({
    ...fields,
    times: times.map(({ slot, time }) => ({ slot, time })),
    stock: tracking
      ? { unit, dose: doseValue as number, warnDays: warnValue, ...(asksCount && { count: countValue as number }) }
      : null,
  })
  const setTime = (key: string, time: string) => setTimes(times.map(t => (t.key === key ? { ...t, time } : t)))

  async function run(action: () => Promise<unknown>) {
    if (busy.current) return
    busy.current = true
    setProblem(undefined)
    try {
      await action()
      navigate('/avisos', { replace: true })
    } catch (error) {
      setDeleting(false)
      setProblem(error instanceof ReminderLimitError ? LIMIT_TEXT : SAVE_FAILED)
    } finally {
      busy.current = false
    }
  }

  function save(event: FormEvent) {
    event.preventDefault()
    setTried(true)
    if (!valid || doseProblem || countProblem || warnProblem) return
    void run(() => (reminder ? reminders.update(reminder.id, draft()) : reminders.create(draft())))
  }

  const toggleDay = (day: number) => setDays(days.includes(day) ? days.filter(d => d !== day) : [...days, day])

  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-[22px] px-5 pb-10 pt-6">
      <ScreenHeader title={reminder ? 'Cambiar aviso' : 'Nuevo aviso'} back="/avisos" backLabel="Volver a Avisos" />
      <form onSubmit={save} className="flex flex-col gap-[22px]">
        <div className="flex flex-col gap-3">
          <label className={label}>
            Qué te recuerdo
            <input type="text" value={name} maxLength={80} onChange={e => setName(e.target.value)} className={`h-[52px] text-[17px] ${field}`} />
          </label>
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map(example => (
              <button key={example} type="button" onClick={() => setName(example)} className="h-11 rounded-full border border-line2 px-3.5 text-[15px] font-semibold">
                {example}
              </button>
            ))}
          </div>
        </div>

        <div className={label}>
          <span aria-hidden="true">A qué hora</span>
          {times.map(({ key, time }, index) => (
            <div key={key} className="flex items-center gap-2">
              <input
                type="time"
                aria-label={index === 0 ? 'A qué hora' : `Hora ${index + 1}`}
                value={time}
                onChange={e => setTime(key, e.target.value)}
                className={`h-16 appearance-none text-[28px] leading-[normal] [&::-webkit-date-and-time-value]:text-left ${field}`}
              />
              {times.length > 1 && (
                <button
                  type="button"
                  aria-label={`Quitar la hora ${index + 1}`}
                  onClick={() => setTimes(times.filter(t => t.key !== key))}
                  className="flex h-11 w-11 flex-none items-center justify-center text-muted"
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              )}
            </div>
          ))}
          {times.length < MAX_TIMES && (
            <button type="button" onClick={() => setTimes([...times, { key: newId(), time: nextFree(times) }])} className="h-11 self-start text-[15px] font-semibold text-accent">
              + Agregar otra hora
            </button>
          )}
          {repeated && <p className={errorText}>Hay dos horas iguales.</p>}
          <p className="m-0 font-normal text-muted">Si viajás, se acomoda cuando abrís la app.</p>
        </div>

        <div className={label}>
          <div className="flex items-center justify-between">
            <span id="which-days">Qué días</span>
            <button type="button" onClick={() => setDays(WEEK)} className="-my-3 h-11 text-sm font-semibold text-accent">Todos los días</button>
          </div>
          <div role="group" aria-labelledby="which-days" className="grid grid-cols-7 gap-1.5">
            {DAYS.map((dayName, i) => {
              const on = days.includes(i + 1)
              return (
                <button
                  key={dayName}
                  type="button"
                  aria-pressed={on}
                  aria-label={dayName}
                  onClick={() => toggleDay(i + 1)}
                  className={`h-11 min-w-0 rounded-xl border text-[15px] font-bold ${on ? 'border-accent bg-accent text-onaccent' : 'border-line2 text-soft'}`}
                >
                  {dayName.charAt(0).toUpperCase()}
                </button>
              )
            })}
          </div>
          {days.length === 0 && <p className={errorText}>Elegí al menos un día.</p>}
        </div>

        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <span className="font-semibold">Llevar la cuenta</span>
            <Switch label="Llevar la cuenta" checked={tracking} onClick={() => setTracking(!tracking)} />
          </div>
          {tracking && (
            <>
              <label className={label}>
                Unidad
                <select value={unit} onChange={e => setUnit(e.target.value)} className={`h-[52px] text-[17px] ${field}`}>
                  {[...new Set([...UNITS, unit])].map(u => <option key={u}>{u}</option>)}
                </select>
              </label>
              <AmountField text="Cuánto tomo cada vez" value={dose} onChange={setDose} problem={show(doseProblem)} />
              {asksCount && (
                <>
                  <AmountField text="Cuánto tengo ahora" value={count} onChange={setCount} problem={show(countProblem)} />
                  <p className="m-0 text-sm text-muted">Si ya tomaste la de hoy, marcala antes.</p>
                </>
              )}
              <AmountField text="Avisarme cuando queden (días)" value={warn} onChange={setWarn} problem={show(warnProblem)} />
            </>
          )}
        </div>

        <p className="m-0 text-sm text-muted">Avisa una vez en cada hora, a la hora de este teléfono.</p>
        {problem && <p role="alert" className={errorText}>{problem}</p>}
        <div className="flex flex-col gap-3">
          <button type="submit" disabled={!valid} className={primaryButton}>Guardar</button>
          {reminder && (
            <button type="button" onClick={() => setDeleting(true)} className="h-12 font-semibold text-warn">Borrar aviso</button>
          )}
        </div>
      </form>

      {reminder && deleting && (
        <Sheet
          label="Borrar aviso"
          title="¿Borrar este aviso?"
          description="Deja de estar en la lista. Lo que ya marcaste como tomado queda en el historial."
          onClose={() => setDeleting(false)}
          footer={(
            <>
              <button type="button" onClick={() => void run(() => reminders.remove(reminder.id))} className="flex h-14 flex-none items-center justify-center rounded-xl bg-warn text-[17px] font-bold text-ground">
                Sí, borrar
              </button>
              <button type="button" onClick={() => setDeleting(false)} className={cancelButton}>Cancelar</button>
            </>
          )}
        >
          <p className="m-0 font-semibold [overflow-wrap:anywhere]">{reminder.name}</p>
        </Sheet>
      )}
    </main>
  )
}

/** The first time on the list that is not taken, so that a new one does not start out duplicated. */
function nextFree(times: TimeField[]): string {
  const used = new Set(times.map(t => t.time))
  return ['21:00', '15:00', '12:00', '18:00', '07:00', '23:00', '09:00'].find(time => !used.has(time)) ?? ''
}

function AmountField({ text, value, onChange, problem }: { text: string; value: string; onChange(value: string): void; problem?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <label className={label}>
        {text}
        <input type="text" inputMode="decimal" value={value} onChange={e => onChange(e.target.value)} className={`h-[52px] text-[17px] ${field}`} />
      </label>
      {problem && <p role="alert" className={errorText}>{problem}</p>}
    </div>
  )
}
