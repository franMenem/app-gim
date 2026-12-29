import type { GymDb } from '../db'
import { readNotes } from '../sync/outbox'
import type { ReminderDraft, ReminderRepo } from '../repositories'
import { nextStamp, trackDelete, trackPut } from '../sync/track'
import { isCalendarDay, normalizeDays, reminderLogId, sortReminders, validateReminder } from '../../domain/reminders'
import { newId } from '../../lib/id'
import type { Reminder } from '../../domain/types'

/** El servidor planea hasta acá. */
export const MAX_ACTIVE_REMINDERS = 50

export class ReminderLimitError extends Error {
  constructor() {
    super(`No se pueden tener más de ${MAX_ACTIVE_REMINDERS} avisos activos`)
    this.name = 'ReminderLimitError'
  }
}

/** Solo los campos del aviso, ya prolijos; lanza si no son válidos. */
function clean(draft: ReminderDraft) {
  const fields = { name: draft.name.trim(), timeOfDay: draft.timeOfDay, days: normalizeDays(draft.days) }
  if (!validateReminder(fields)) throw new Error('Aviso inválido')
  return fields
}

export function createReminderRepo(db: GymDb): ReminderRepo {
  const write = <T>(run: () => Promise<T>) => db.transaction('rw', db.reminders, db.reminderLogs, db.outbox, db.meta, run)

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

  return {
    list: async () => sortReminders(await db.reminders.toArray()),
    get: id => db.reminders.get(id),

    create(draft) {
      return write(async () => {
        const row = {
          ...clean(draft), id: newId(), isActive: draft.isActive ?? true,
          createdAt: new Date().toISOString(), updatedAt: await nextStamp(db),
        }
        await save(row)
        return row
      })
    },

    update(id, draft) {
      return write(async () => {
        const stored = await existing(id)
        await save({ ...stored, ...clean(draft), isActive: draft.isActive ?? stored.isActive, updatedAt: await nextStamp(db) })
      })
    },

    setActive(id, isActive) {
      return write(async () => {
        const stored = await existing(id)
        if (stored.isActive !== isActive) await save({ ...stored, isActive, updatedAt: await nextStamp(db) })
      })
    },

    remove(id) {
      return write(async () => {
        if (!(await db.reminders.get(id))) return
        await db.reminders.delete(id)
        await trackDelete(db, 'reminders', [{ id, updatedAt: await nextStamp(db) }])
      })
    },

    markTaken(reminderId, day) {
      return write(async () => {
        if (!isCalendarDay(day)) throw new Error('Día inválido')
        const id = reminderLogId(reminderId, day)
        const stored = await db.reminderLogs.get(id)
        if (stored) return stored // vale la primera hora
        const { name } = await existing(reminderId)
        const at = new Date().toISOString()
        const row = { id, reminderId, name, day, takenAt: at, createdAt: at, updatedAt: await nextStamp(db) }
        await db.reminderLogs.add(row)
        await trackPut(db, 'reminderLogs', [row])
        return row
      })
    },

    undoTaken(reminderId, day) {
      return write(async () => {
        const id = reminderLogId(reminderId, day)
        if (!(await db.reminderLogs.get(id))) return
        await db.reminderLogs.delete(id)
        await trackDelete(db, 'reminderLogs', [{ id, updatedAt: await nextStamp(db) }])
      })
    },

    logsForDay: day => db.reminderLogs.where('day').equals(day).toArray(),
    logsForMonth: month => db.reminderLogs.where('day').startsWith(`${month}-`).sortBy('day'),

    async unsyncedIds() {
      const notes = await db.transaction('r', [db.reminders, db.reminderLogs, db.outbox, db.meta], () => readNotes(db, ['reminders', 'reminderLogs']))
      // lo tomado puede estar borrado: el aviso sale de su id (`<reminderId>:<day>`)
      return [...new Set(notes.map(o => (o.table === 'reminders' ? o.id : o.id.slice(0, o.id.lastIndexOf(':')))))].sort()
    },
  }
}
