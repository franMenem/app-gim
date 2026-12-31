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

/** The server plans up to here. */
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

/** Only the reminder's fields, already tidied; throws if they are not valid. */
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

/** The identifier of an extra time: short and without `:`, which separates the parts of a taken log's id. */
const newSlot = () => newId().replace(/-/g, '').slice(0, 8)

/**
 * The times that remain on saving. `current` are the present ones (none on create). Those that bring an identifier keep
 * it and the main one stays the same; if it was deleted, the earliest one becomes it. New ones never get `''`, except
 * the first of a new reminder.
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

  /** Runs inside the transaction: two tabs cannot go over the cap at the same time. */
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

  /** After everything already known about the reminder: with a slow clock, what was just recorded still counts. */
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

  /** Saves the reminder and its plan together, with the same date (see `reminderTimes`). */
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

    // the deleted main one stays recorded: a device that is behind writes it again on pausing (see `mainTimeOf`)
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
    // each one with the main time in force, which may be the plan's
    list: () => read(async () => {
      const plans = new Map((await db.reminderPlans.toArray()).map(p => [p.id, p]))
      return sortReminders((await db.reminders.toArray()).map(r => ({ ...r, timeOfDay: mainTimeOf(r, plans.get(r.id)) })))
    }),
    get: id => db.reminders.get(id),

    views: () => read(async () => {
      const plans = new Map((await db.reminderPlans.toArray()).map(p => [p.id, p]))
      const views = await Promise.all((await db.reminders.toArray()).map(r => viewOf(r, plans.get(r.id))))
      // by the first time of day and then by name
      return views.sort((a, b) => a.times[0].time.localeCompare(b.times[0].time) || byName(a.reminder.name, b.reminder.name))
    }),
    view: id => read(async () => {
      const reminder = await db.reminders.get(id)
      return reminder && viewOf(reminder, await db.reminderPlans.get(id))
    }),

    // `async` on the function: without it Dexie does not follow the `await`s and the transaction closes early
    create: draft => write(async () => store(newId(), draft)),

    update(id, draft) {
      return write(async () => { await store(id, draft, await existing(id)) })
    },

    setActive(id, isActive) {
      return write(async () => {
        const stored = await existing(id)
        if (stored.isActive === isActive) return
        // only the reminder's row, with the time in force: it does not overwrite a plan edited on another device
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
        if (stored) return stored // the first recorded time stands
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
      // what is recorded may be deleted: the reminder is the first part of its id (`<aviso>`,
      // `<aviso>:<día>[:<hora>]`…)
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
