import type { GymDb } from '../db'
import { readNotes } from '../sync/outbox'
import type { ReminderDraft, ReminderRepo, ReminderView, StockDraft } from '../repositories'
import { nextStamp, trackDelete, trackPut } from '../sync/track'
import {
  byName, isCalendarDay, isTimeOfDay, localDay, mainTimeOf, MAX_TIMES, normalizeDays, planNeeded, reminderLogId, reminderTimes, sortReminders,
  validateReminder,
  type ReminderTime,
} from '../../domain/reminders'
import { hasTwoDecimals, isDose, MAX_WARN_DAYS, stockOf } from '../../domain/stock'
import { newId } from '../../lib/id'
import type { Reminder, ReminderLog, ReminderPlan, StockEvent } from '../../domain/types'

/** El servidor planea hasta acá. */
export const MAX_ACTIVE_REMINDERS = 50

export class ReminderLimitError extends Error {
  constructor() {
    super(`No se pueden tener más de ${MAX_ACTIVE_REMINDERS} avisos activos`)
    this.name = 'ReminderLimitError'
  }
}

const invalid = () => new Error('Aviso inválido')
const isAmount = (n: number) => Number.isFinite(n) && n >= 0 && hasTwoDecimals(n)
const validStock = ({ unit, dose, warnDays, count }: StockDraft) =>
  unit !== '' && isDose(dose) && Number.isInteger(warnDays) && warnDays >= 1 && warnDays <= MAX_WARN_DAYS && (count === undefined || isAmount(count))

/** Solo los campos del aviso, ya prolijos; lanza si no son válidos. */
function clean(draft: ReminderDraft) {
  const fields = { name: draft.name.trim(), timeOfDay: draft.times?.[0]?.time ?? draft.timeOfDay, days: normalizeDays(draft.days) }
  if (!validateReminder(fields)) throw invalid()
  if (draft.times) {
    const all = draft.times.map(t => t.time)
    if (all.length === 0 || all.length > MAX_TIMES || new Set(all).size !== all.length || !all.every(isTimeOfDay)) throw invalid()
  }
  if (draft.stock && !validStock(draft.stock)) throw invalid()
  return fields
}

/** El identificador de una hora extra: corto y sin `:`, que separa las partes del id de lo tomado. */
const newSlot = () => newId().replace(/-/g, '').slice(0, 8)

/**
 * Las horas que quedan al guardar. `current` son las de ahora (ninguna al crear). Las que traen identificador lo
 * conservan y la principal sigue siendo la misma; si se borró, pasa a serlo la más temprana. Las nuevas nunca reciben
 * `''`, salvo la primera de un aviso nuevo.
 */
function nextTimes(draft: ReminderDraft, current: ReminderTime[], mainSlot: string): { main: ReminderTime; more: ReminderTime[] } {
  const wanted: Array<{ slot?: string; time: string }> = draft.times
    ?? (current.length === 0
      ? [{ time: draft.timeOfDay }]
      : current.map(t => (t.slot === mainSlot ? { slot: t.slot, time: draft.timeOfDay } : t)))
  const known = new Set(current.map(t => t.slot))
  const used = new Set<string>()
  const list = wanted.map(({ slot, time }, index): ReminderTime => {
    const kept = slot !== undefined && known.has(slot) && !used.has(slot) ? slot : current.length === 0 && index === 0 ? '' : newSlot()
    used.add(kept)
    return { slot: kept, time }
  })
  if (new Set(list.map(t => t.time)).size !== list.length) throw invalid()
  const sorted = [...list].sort((a, b) => a.time.localeCompare(b.time))
  const main = list.find(t => t.slot === mainSlot) ?? sorted[0]
  return { main, more: sorted.filter(t => t !== main) }
}

export function createReminderRepo(db: GymDb): ReminderRepo {
  const tables = [db.reminders, db.reminderLogs, db.reminderPlans, db.stockEvents]
  const write = <T>(run: () => Promise<T>) => db.transaction('rw', [...tables, db.outbox, db.meta], run)
  const read = <T>(run: () => Promise<T>) => db.transaction('r', tables, run)

  /** Va dentro de la transacción: dos pestañas no pueden pasarse del tope a la vez. */
  async function save(row: Reminder): Promise<void> {
    if (row.isActive) {
      const others = await db.reminders.filter(r => r.isActive && r.id !== row.id).count()
      if (others >= MAX_ACTIVE_REMINDERS) throw new ReminderLimitError()
    }
    await db.reminders.put(row)
    await trackPut(db, 'reminders', [row])
  }

  async function existing(id: string): Promise<Reminder> {
    const reminder = await db.reminders.get(id)
    if (!reminder) throw new Error('El aviso no existe')
    return reminder
  }

  /** Después de todo lo que ya se conoce del aviso: con el reloj atrasado, lo recién anotado igual cuenta. */
  async function momentAfterKnown(reminderId: string, now: Date): Promise<string> {
    const known = [
      ...(await eventsOf(reminderId)).map(e => e.happenedAt),
      ...(await logsOf(reminderId)).map(l => l.takenAt),
    ]
    return new Date(known.reduce((at, moment) => Math.max(at, Date.parse(moment) + 1), now.getTime())).toISOString()
  }

  async function addEvent(reminderId: string, kind: StockEvent['kind'], amount: number, unit: string): Promise<StockEvent> {
    const now = new Date()
    const row: StockEvent = {
      id: `${reminderId}:${newId()}`, reminderId, kind, amount, unit, day: localDay(now),
      happenedAt: await momentAfterKnown(reminderId, now), createdAt: now.toISOString(), updatedAt: await nextStamp(db),
    }
    await db.stockEvents.add(row)
    await trackPut(db, 'stockEvents', [row])
    return row
  }

  /** Guarda el aviso y su plan juntos, con la misma fecha (ver `reminderTimes`). */
  async function store(id: string, draft: ReminderDraft, stored?: Reminder): Promise<Reminder> {
    const fields = clean(draft)
    const plan = await db.reminderPlans.get(id)
    const current = stored ? reminderTimes(stored, plan) : []
    const { main, more } = nextTimes(draft, current, plan?.mainSlot ?? '')
    const now = new Date().toISOString()
    const stamp = await nextStamp(db)
    const row: Reminder = {
      id, createdAt: stored?.createdAt ?? now, ...fields, timeOfDay: main.time,
      isActive: draft.isActive ?? stored?.isActive ?? true, updatedAt: stamp,
    }
    await save(row)

    // la principal borrada queda anotada: un aparato atrasado la vuelve a escribir al pausar (ver `mainTimeOf`)
    const gone = current.length > 0 && !more.concat(main).some(t => t.slot === (plan?.mainSlot ?? ''))
      ? [mainTimeOf(stored!, plan)]
      : []
    const removed = [...new Set([...(plan?.removedTimes ?? []), ...gone])].filter(time => time !== main.time)

    const tracked = draft.stock === undefined ? plan : draft.stock ?? undefined
    const next: ReminderPlan = {
      id, createdAt: plan?.createdAt ?? now, updatedAt: stamp, mainSlot: main.slot, mainTime: main.time, moreTimes: more,
      ...(removed.length > 0 && { removedTimes: removed }),
      ...(tracked?.unit !== undefined && { unit: tracked.unit, dose: tracked.dose, warnDays: tracked.warnDays }),
    }
    if (planNeeded(next)) {
      await db.reminderPlans.put(next)
      await trackPut(db, 'reminderPlans', [next])
    } else if (plan) {
      await db.reminderPlans.delete(id)
      await trackDelete(db, 'reminderPlans', [{ id, updatedAt: stamp }])
    }
    if (draft.stock?.count !== undefined) await addEvent(id, 'count', draft.stock.count, draft.stock.unit)
    return row
  }

  const eventsOf = (id: string) => db.stockEvents.where('reminderId').equals(id).toArray()
  const logsOf = (id: string): Promise<ReminderLog[]> => db.reminderLogs.where('id').startsWith(`${id}:`).toArray()

  async function viewOf(reminder: Reminder, plan?: ReminderPlan): Promise<ReminderView> {
    const times = reminderTimes(reminder, plan)
    const stock = plan?.unit === undefined ? undefined : stockOf(plan, times.length, await eventsOf(reminder.id), await logsOf(reminder.id))
    return { reminder, times, ...(plan && { plan }), ...(stock && { stock }) }
  }

  return {
    // cada uno con la hora principal que rige, que puede ser la del plan
    list: () => read(async () => {
      const plans = new Map((await db.reminderPlans.toArray()).map(p => [p.id, p]))
      return sortReminders((await db.reminders.toArray()).map(r => ({ ...r, timeOfDay: mainTimeOf(r, plans.get(r.id)) })))
    }),
    get: id => db.reminders.get(id),

    views: () => read(async () => {
      const plans = new Map((await db.reminderPlans.toArray()).map(p => [p.id, p]))
      const views = await Promise.all((await db.reminders.toArray()).map(r => viewOf(r, plans.get(r.id))))
      // por la primera hora y después nombre
      return views.sort((a, b) => a.times[0].time.localeCompare(b.times[0].time) || byName(a.reminder.name, b.reminder.name))
    }),
    view: id => read(async () => {
      const reminder = await db.reminders.get(id)
      return reminder && viewOf(reminder, await db.reminderPlans.get(id))
    }),

    // `async` en la función: sin eso Dexie no sigue los `await` y la transacción se cierra antes
    create: draft => write(async () => store(newId(), draft)),

    update(id, draft) {
      return write(async () => { await store(id, draft, await existing(id)) })
    },

    setActive(id, isActive) {
      return write(async () => {
        const stored = await existing(id)
        if (stored.isActive === isActive) return
        // solo la fila del aviso, con la hora que rige: no pisa un plan editado en otro aparato
        const timeOfDay = mainTimeOf(stored, await db.reminderPlans.get(id))
        await save({ ...stored, isActive, timeOfDay, updatedAt: await nextStamp(db) })
      })
    },

    remove(id) {
      return write(async () => {
        if (!(await db.reminders.get(id))) return
        const updatedAt = await nextStamp(db)
        const events = (await eventsOf(id)).map(e => e.id)
        await db.reminders.delete(id)
        await trackDelete(db, 'reminders', [{ id, updatedAt }])
        if (await db.reminderPlans.get(id)) {
          await db.reminderPlans.delete(id)
          await trackDelete(db, 'reminderPlans', [{ id, updatedAt }])
        }
        await db.stockEvents.bulkDelete(events)
        await trackDelete(db, 'stockEvents', events.map(eventId => ({ id: eventId, updatedAt })))
      })
    },

    markTaken(reminderId, day, slot = '') {
      return write(async () => {
        if (!isCalendarDay(day)) throw new Error('Día inválido')
        const id = reminderLogId(reminderId, day, slot)
        const stored = await db.reminderLogs.get(id)
        if (stored) return stored // vale la primera hora
        const reminder = await existing(reminderId)
        const plan = await db.reminderPlans.get(reminderId)
        const at = new Date().toISOString()
        const row: ReminderLog = {
          id, reminderId, name: reminder.name, day, takenAt: at, createdAt: at, updatedAt: await nextStamp(db),
          dayTimes: reminderTimes(reminder, plan).length, ...(plan?.dose !== undefined && { amount: plan.dose }),
        }
        await db.reminderLogs.add(row)
        await trackPut(db, 'reminderLogs', [row])
        return row
      })
    },

    undoTaken(reminderId, day, slot = '') {
      return write(async () => {
        const id = reminderLogId(reminderId, day, slot)
        if (!(await db.reminderLogs.get(id))) return
        await db.reminderLogs.delete(id)
        await trackDelete(db, 'reminderLogs', [{ id, updatedAt: await nextStamp(db) }])
      })
    },

    addStock: (id, amount) => write(async () => move(id, 'add', amount)),
    countStock: (id, amount) => write(async () => move(id, 'count', amount)),
    stockEvents: async id => (await eventsOf(id)).sort((a, b) => b.happenedAt.localeCompare(a.happenedAt)),

    removeStockEvent(eventId) {
      return write(async () => {
        if (!(await db.stockEvents.get(eventId))) return
        await db.stockEvents.delete(eventId)
        await trackDelete(db, 'stockEvents', [{ id: eventId, updatedAt: await nextStamp(db) }])
      })
    },

    logsForDay: day => db.reminderLogs.where('day').equals(day).toArray(),
    logsForMonth: month => db.reminderLogs.where('day').startsWith(`${month}-`).sortBy('day'),

    async unsyncedIds() {
      const own = ['reminders', 'reminderLogs', 'reminderPlans', 'stockEvents'] as const
      const notes = await db.transaction('r', [...own.map(t => db.table(t)), db.outbox, db.meta], () => readNotes(db, own))
      // lo anotado puede estar borrado: el aviso es la primera parte de su id (`<aviso>`, `<aviso>:<día>[:<hora>]`…)
      return [...new Set(notes.map(o => o.id.split(':')[0]))].sort()
    },
  }

  async function move(id: string, kind: StockEvent['kind'], amount: number): Promise<StockEvent> {
    await existing(id)
    const unit = (await db.reminderPlans.get(id))?.unit
    if (unit === undefined || !isAmount(amount)) throw invalid()
    return addEvent(id, kind, amount, unit)
  }
}
