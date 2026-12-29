import type { GymDb } from '../db'
import { newId } from '../../lib/id'
import type { RoutineRepo } from '../repositories'
import { nextStamp, trackDelete, trackPut } from '../sync/track'
import type { RoutineDay, RoutineItem, RoutineTree } from '../../domain/types'

const now = () => new Date().toISOString()
/** Dos filas pueden quedar con la misma `position` (cambios de dos dispositivos): desempata el `id`. */
const bySortedPosition = <T extends { position: number; id: string }>(rows: T[]): T[] =>
  [...rows].sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
const clamp = (n: number, min: number, max: number) => Math.min(Math.max(n, min), max)

export function createRoutineRepo(db: GymDb): RoutineRepo {
  async function buildTree(routineId: string): Promise<RoutineTree | undefined> {
    const routine = await db.routines.get(routineId)
    if (!routine) return undefined
    const days: RoutineDay[] = bySortedPosition(await db.routineDays.where('routineId').equals(routineId).toArray())
    const items = await db.routineItems.where('dayId').anyOf(days.map(d => d.id)).toArray()
    return { routine, days: days.map(day => ({ ...day, items: bySortedPosition(items.filter(i => i.dayId === day.id)) })) }
  }

  /** Reescribe `position` como 0..n-1 en el orden recibido, tocando solo los que cambian. */
  async function renumber(ordered: RoutineItem[], stamp: string): Promise<void> {
    const changed = ordered
      .map((item, position) => ({ item, position }))
      .filter(({ item, position }) => item.position !== position)
      .map(({ item, position }) => ({ ...item, position, updatedAt: stamp }))
    if (changed.length === 0) return
    await db.routineItems.bulkPut(changed)
    await trackPut(db, 'routineItems', changed)
  }

  /** Apaga la rutina activa, si hay una, y la anota. */
  async function deactivateAll(stamp: string): Promise<void> {
    const changed = (await db.routines.toArray()).filter(r => r.isActive).map(r => ({ ...r, isActive: false, updatedAt: stamp }))
    await db.routines.bulkPut(changed)
    await trackPut(db, 'routines', changed)
  }

  async function dayItems(dayId: string): Promise<RoutineItem[]> {
    return bySortedPosition(await db.routineItems.where('dayId').equals(dayId).toArray())
  }

  return {
    async importDraft(draft, name, durationWeeks) {
      return db.transaction('rw', [db.routines, db.routineDays, db.routineItems, db.outbox, db.meta], async () => {
        const at = now()
        const stamp = await nextStamp(db)
        const routine = {
          id: newId(), name, formatVersion: 1 as const, isActive: true, activatedAt: at, createdAt: at, updatedAt: stamp,
          ...(durationWeeks !== undefined ? { durationWeeks } : {}),
        }
        const days: RoutineDay[] = []
        const items: RoutineItem[] = []
        draft.days.forEach((d, dayPosition) => {
          const day: RoutineDay = {
            id: newId(), routineId: routine.id, position: dayPosition, name: d.name, createdAt: at, updatedAt: stamp,
            ...(d.title !== undefined ? { title: d.title } : {}),
            ...(d.notice !== undefined ? { notice: d.notice } : {}),
          }
          days.push(day)
          d.items.forEach((item, position) => {
            items.push({ ...item, id: newId(), dayId: day.id, position, createdAt: at, updatedAt: stamp })
          })
        })
        await deactivateAll(stamp)
        await db.routines.add(routine)
        await db.routineDays.bulkAdd(days)
        await db.routineItems.bulkAdd(items)
        await trackPut(db, 'routines', [routine])
        await trackPut(db, 'routineDays', days)
        await trackPut(db, 'routineItems', items)
        return routine
      })
    },

    async list() {
      return (await db.routines.toArray()).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    },

    async getActiveTree() {
      const active = (await db.routines.toArray()).find(r => r.isActive)
      return active ? buildTree(active.id) : undefined
    },

    getTree: buildTree,

    async activate(routineId) {
      await db.transaction('rw', db.routines, db.outbox, db.meta, async () => {
        const target = await db.routines.get(routineId)
        if (!target) throw new Error('La rutina no existe')
        if (target.isActive) return
        const stamp = await nextStamp(db)
        await deactivateAll(stamp)
        const activated = { ...target, isActive: true, activatedAt: now(), updatedAt: stamp }
        await db.routines.put(activated)
        await trackPut(db, 'routines', [activated])
      })
    },

    async setDuration(routineId, weeks) {
      await db.transaction('rw', db.routines, db.outbox, db.meta, async () => {
        const routine = await db.routines.get(routineId)
        if (!routine) throw new Error('La rutina no existe')
        const { durationWeeks: _previous, ...rest } = routine
        const changed = { ...rest, ...(weeks !== undefined ? { durationWeeks: weeks } : {}), updatedAt: await nextStamp(db) }
        await db.routines.put(changed)
        await trackPut(db, 'routines', [changed])
      })
    },

    async setWeek(routineId, week, startedAt) {
      await db.transaction('rw', db.routines, db.outbox, db.meta, async () => {
        const routine = await db.routines.get(routineId)
        if (!routine) throw new Error('La rutina no existe')
        const changed = { ...routine, currentWeek: week, weekStartedAt: startedAt ?? now(), updatedAt: await nextStamp(db) }
        await db.routines.put(changed)
        await trackPut(db, 'routines', [changed])
      })
    },

    async remove(routineId) {
      await db.transaction('rw', [db.routines, db.routineDays, db.routineItems, db.outbox, db.meta], async () => {
        const dayIds = (await db.routineDays.where('routineId').equals(routineId).primaryKeys()) as string[]
        const itemIds = (await db.routineItems.where('dayId').anyOf(dayIds).primaryKeys()) as string[]
        const routineIds = (await db.routines.get(routineId)) ? [routineId] : []
        await db.routineItems.bulkDelete(itemIds)
        await db.routineDays.bulkDelete(dayIds)
        await db.routines.bulkDelete(routineIds)
        const stamp = await nextStamp(db)
        const deleted = (ids: string[]) => ids.map(id => ({ id, updatedAt: stamp }))
        await trackDelete(db, 'routines', deleted(routineIds))
        await trackDelete(db, 'routineDays', deleted(dayIds))
        await trackDelete(db, 'routineItems', deleted(itemIds))
      })
    },

    async countDays() {
      const counts: Record<string, number> = {}
      await db.routineDays.each(day => void (counts[day.routineId] = (counts[day.routineId] ?? 0) + 1))
      return counts
    },

    getItem: itemId => db.routineItems.get(itemId),

    async updateItem(item) {
      await db.transaction('rw', db.routineItems, db.outbox, db.meta, async () => {
        const stored = await db.routineItems.get(item.id)
        if (!stored) throw new Error('El ejercicio no existe')
        const changed = { ...item, createdAt: stored.createdAt, updatedAt: await nextStamp(db) }
        await db.routineItems.put(changed)
        await trackPut(db, 'routineItems', [changed])
      })
    },

    async addItem(dayId, draft, position) {
      return db.transaction('rw', [db.routineDays, db.routineItems, db.outbox, db.meta], async () => {
        if (!(await db.routineDays.get(dayId))) throw new Error('El día no existe')
        const stamp = await nextStamp(db)
        const existing = await dayItems(dayId)
        const at = clamp(position, 0, existing.length)
        const item: RoutineItem = { ...draft, id: newId(), dayId, position: at, createdAt: now(), updatedAt: stamp }
        await db.routineItems.add(item)
        await trackPut(db, 'routineItems', [item])
        const ordered = [...existing.slice(0, at), item, ...existing.slice(at)]
        await renumber(ordered, stamp)
        return item
      })
    },

    async removeItem(itemId) {
      await db.transaction('rw', db.routineItems, db.outbox, db.meta, async () => {
        const item = await db.routineItems.get(itemId)
        if (!item) return
        const stamp = await nextStamp(db)
        await db.routineItems.delete(itemId)
        await trackDelete(db, 'routineItems', [{ id: itemId, updatedAt: stamp }])
        await renumber(await dayItems(item.dayId), stamp)
      })
    },

    async moveItem(itemId, toPosition) {
      await db.transaction('rw', db.routineItems, db.outbox, db.meta, async () => {
        const item = await db.routineItems.get(itemId)
        if (!item) throw new Error('El ejercicio no existe')
        const others = (await dayItems(item.dayId)).filter(i => i.id !== itemId)
        const at = clamp(toPosition, 0, others.length)
        await renumber([...others.slice(0, at), item, ...others.slice(at)], await nextStamp(db))
      })
    },
  }
}
