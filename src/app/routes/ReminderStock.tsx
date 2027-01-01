/** The count of a supplement: what is left, buying, correcting and the movements. */
import { useId, useState, type FormEvent } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { ListCard } from '../../components/ListCard'
import { errorText, row, SAVE_FAILED, sectionTitle } from '../../components/reminderStyles'
import { ScreenHeader } from '../../components/ScreenHeader'
import { cancelButton, primaryButton, Sheet } from '../../components/Sheet'
import { useReminderView, useStockEvents } from '../../data/hooks'
import type { ReminderView } from '../../data/repositories'
import { useRepos } from '../../data/ReposProvider'
import { formatAmount } from '../../domain/food/numbers'
import { DEFAULT_WARN_DAYS } from '../../domain/stock'
import type { StockEvent } from '../../domain/types'
import { amountError, parseStockAmount } from '../stockInput'
import { useSyncOnce } from '../useSyncOnce'
import { capitalize, formatDoseDays, formatQuantity, formatShortDate, parseDay, plural } from '../../lib/format'

export function ReminderStock() {
  const { id = '' } = useParams()
  return <Screen key={id} id={id} />
}

function Screen({ id }: { id: string }) {
  // the notification may arrive before the count does: before leaving, a sync is requested
  const [missing, setMissing] = useState(false)
  const synced = useSyncOnce(missing)
  const { view, fresh } = useReminderView(id, synced)
  if (!missing && view !== undefined && view?.plan?.unit === undefined) setMissing(true)

  if (view === undefined) return null
  if (view === null || view.plan?.unit === undefined) {
    if (synced && fresh) return <Navigate to="/avisos" replace />
    return (
      <Page title={view?.reminder.name ?? 'Cuenta'}>
        <p role="status" className="m-0 font-semibold text-muted">actualizando…</p>
      </Page>
    )
  }
  return <Account view={view} unit={view.plan.unit} />
}

function Page({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-[22px] px-5 pb-10 pt-6">
      <ScreenHeader title={title} back="/avisos" backLabel="Volver a Avisos" />
      {children}
    </main>
  )
}

type Open = { kind: 'add' } | { kind: 'count' } | { kind: 'delete'; event: StockEvent }

function Account({ view: { reminder, times, plan, stock }, unit }: { view: ReminderView; unit: string }) {
  const { reminders } = useRepos()
  const events = useStockEvents(reminder.id)
  const [open, setOpen] = useState<Open>()
  const [failed, setFailed] = useState(false)
  const close = () => setOpen(undefined)
  const run = (action: Promise<unknown>) => {
    setFailed(false)
    action.then(close).catch(() => {
      close()
      setFailed(true)
    })
  }
  const lastBuy = events?.find(e => e.kind === 'add' && e.unit === unit)

  return (
    <Page title={reminder.name}>
      <div className="flex flex-col items-center gap-1 text-center">
        {stock ? (
          <>
            <span className="font-display text-[56px] font-bold leading-none">{formatQuantity(stock.remaining, unit)}</span>
            <span className="font-semibold">Alcanza para {formatDoseDays(stock.days)} de toma</span>
          </>
        ) : (
          <span className="font-semibold">Falta cargar cuánto tenés</span>
        )}
        <span className="text-sm text-muted">
          {formatQuantity(plan!.dose!, unit)} cada vez · {times.length} por día · avisa a los {plural(plan!.warnDays ?? DEFAULT_WARN_DAYS, 'día', 'días')}
        </span>
      </div>

      {stock ? (
        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={() => setOpen({ kind: 'add' })} className={primaryButton}>Compré más</button>
          <button type="button" onClick={() => setOpen({ kind: 'count' })} className="min-h-14 rounded-xl border border-line2 px-3 font-bold">
            Corregir cantidad
          </button>
        </div>
      ) : (
        // without knowing how much there is, a purchase cannot be added to anything
        <button type="button" onClick={() => setOpen({ kind: 'count' })} className={primaryButton}>Cargar cuánto tengo</button>
      )}
      {failed && <p role="alert" className={errorText}>{SAVE_FAILED}</p>}

      {events && events.length > 0 && (
        <section aria-labelledby="movements" className="flex flex-col gap-2">
          <h2 id="movements" className={sectionTitle}>Movimientos</h2>
          <ListCard>
            {events.map(event => (
              <li key={event.id} className={row}>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="font-semibold">
                    {event.kind === 'add' ? `Compré + ${formatQuantity(event.amount, event.unit)}` : `Tenía ${formatQuantity(event.amount, event.unit)}`}
                  </span>
                  <span className="text-sm text-muted">{capitalize(formatShortDate(parseDay(event.day)))}</span>
                </div>
                <button
                  type="button"
                  aria-label={`Borrar ${event.kind === 'add' ? 'la compra' : 'la cantidad'} de ${formatQuantity(event.amount, event.unit)}`}
                  onClick={() => setOpen({ kind: 'delete', event })}
                  className="h-11 flex-none px-2 font-semibold text-warn"
                >
                  Borrar
                </button>
              </li>
            ))}
          </ListCard>
        </section>
      )}
      <p className="m-0 text-sm text-muted">Las tomas se ven en el historial.</p>

      {open?.kind === 'add' && (
        <AmountSheet
          label="Compré más"
          question="¿Cuánto trae?"
          empty="Escribí cuánto trae."
          unit={unit}
          start={lastBuy ? formatAmount(lastBuy.amount) : ''}
          onSave={amount => run(reminders.addStock(reminder.id, amount))}
          onClose={close}
        />
      )}
      {open?.kind === 'count' && (
        <AmountSheet
          label="Corregir cantidad"
          question="¿Cuánto tenés ahora?"
          empty="Escribí cuánto tenés."
          note="Si ya tomaste la de hoy, marcala antes."
          unit={unit}
          start=""
          onSave={amount => run(reminders.countStock(reminder.id, amount))}
          onClose={close}
        />
      )}
      {open?.kind === 'delete' && (
        <Sheet
          label="Borrar movimiento"
          title="¿Borrar este movimiento?"
          description="La cantidad se vuelve a calcular sin él."
          onClose={close}
          footer={(
            <>
              <button type="button" onClick={() => run(reminders.removeStockEvent(open.event.id))} className="flex h-14 flex-none items-center justify-center rounded-xl bg-warn text-[17px] font-bold text-ground">
                Sí, borrar
              </button>
              <button type="button" onClick={close} className={cancelButton}>Cancelar</button>
            </>
          )}
        >
          <p className="m-0 font-semibold">
            {open.event.kind === 'add' ? 'Compré' : 'Tenía'} {formatQuantity(open.event.amount, open.event.unit)}
          </p>
        </Sheet>
      )}
    </Page>
  )
}

function AmountSheet({ label, question, empty, note, unit, start, onSave, onClose }: {
  label: string
  question: string
  empty: string
  note?: string
  unit: string
  start: string
  onSave(amount: number): void
  onClose(): void
}) {
  const [text, setText] = useState(start)
  const [tried, setTried] = useState(false)
  const inputId = useId()
  const amount = parseStockAmount(text)
  const problem = amountError(amount, empty)

  function save(event: FormEvent) {
    event.preventDefault()
    setTried(true)
    if (typeof amount === 'number' && !problem) onSave(amount)
  }

  return (
    <Sheet
      label={label}
      title={label}
      onClose={onClose}
      footer={(
        <>
          <button type="submit" form="stock-amount" className={primaryButton}>Guardar</button>
          <button type="button" onClick={onClose} className={cancelButton}>Cancelar</button>
        </>
      )}
    >
      <form id="stock-amount" onSubmit={save} className="flex flex-col gap-2 p-1">
        <div className="flex flex-col gap-1.5 text-sm font-semibold text-soft">
          <label htmlFor={inputId}>{question}</label>
          <span className="flex items-center gap-2">
            <input
              id={inputId}
              type="text"
              inputMode="decimal"
              value={text}
              onChange={e => setText(e.target.value)}
              className="h-[52px] w-full min-w-0 rounded-xl border border-line2 bg-surface2 px-3.5 text-[17px] font-semibold text-fg"
            />
            <span aria-hidden="true">{unit}</span>
          </span>
        </div>
        {note && <p className="m-0 text-sm text-muted">{note}</p>}
        {tried && problem && <p role="alert" className={errorText}>{problem}</p>}
      </form>
    </Sheet>
  )
}
