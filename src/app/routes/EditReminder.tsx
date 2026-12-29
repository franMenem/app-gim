/** Agregar o cambiar un aviso. */
import { useRef, useState, type FormEvent } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { errorText, LIMIT_TEXT, SAVE_FAILED } from '../../components/reminderStyles'
import { ScreenHeader } from '../../components/ScreenHeader'
import { cancelButton, primaryButton, Sheet } from '../../components/Sheet'
import { ReminderLimitError } from '../../data/dexie/reminders'
import { useReminder } from '../../data/hooks'
import { useRepos } from '../../data/ReposProvider'
import { validateReminder } from '../../domain/reminders'
import type { Reminder } from '../../domain/types'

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
  const reminder = useReminder(id)
  if (reminder === null) return <Navigate to="/avisos" replace />
  return reminder ? <Form reminder={reminder} /> : null
}

function Form({ reminder }: { reminder?: Reminder }) {
  const { reminders } = useRepos()
  const navigate = useNavigate()
  const [name, setName] = useState(reminder?.name ?? '')
  const [timeOfDay, setTimeOfDay] = useState(reminder?.timeOfDay ?? '09:00')
  const [days, setDays] = useState(reminder?.days ?? WEEK)
  const [problem, setProblem] = useState<string>()
  const [deleting, setDeleting] = useState(false)
  const busy = useRef(false)

  const draft = { name: name.trim(), timeOfDay, days }
  const valid = validateReminder(draft)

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
    if (valid) void run(() => (reminder ? reminders.update(reminder.id, draft) : reminders.create(draft)))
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

        <label className={label}>
          A qué hora
          <input
            type="time"
            value={timeOfDay}
            onChange={e => setTimeOfDay(e.target.value)}
            className={`h-16 appearance-none text-[28px] leading-[normal] [&::-webkit-date-and-time-value]:text-left ${field}`}
          />
        </label>

        <div className={label}>
          <div className="flex items-center justify-between">
            <span id="que-dias">Qué días</span>
            <button type="button" onClick={() => setDays(WEEK)} className="-my-3 h-11 text-sm font-semibold text-accent">Todos los días</button>
          </div>
          <div role="group" aria-labelledby="que-dias" className="grid grid-cols-7 gap-1.5">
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

        <p className="m-0 text-sm text-muted">Avisa una sola vez, a la hora de este teléfono. Si viajás, se acomoda cuando abrís la app.</p>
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
