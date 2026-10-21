import type { GymDb } from '../db'
import type { RoutineRepo } from '../repositories'
import type { RoutineDay, RoutineItem, RoutineTree } from '../../domain/types'

const now = () => new Date().toISOString()
const bySortedPosition = <T extends { position: number }>(rows: T[]): T[] => [...rows].sort((a, b) => a.position - b.position)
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
    if (changed.length > 0) await db.routineItems.bulkPut(changed)
  }

  async function dayItems(dayId: string): Promise<RoutineItem[]> {
    return bySortedPosition(await db.routineItems.where('dayId').equals(dayId).toArray())
  }

  return {
    async importDraft(draft, name, durationWeeks) {
      const stamp = now()
      const routine = {
        id: crypto.randomUUID(), name, formatVersion: 1 as const, isActive: true, activatedAt: stamp, createdAt: stamp, updatedAt: stamp,
        ...(durationWeeks !== undefined ? { durationWeeks } : {}),
      }
      const days: RoutineDay[] = []
      const items: RoutineItem[] = []
      draft.days.forEach((d, dayPosition) => {
        const day: RoutineDay = {
          id: crypto.randomUUID(), routineId: routine.id, position: dayPosition, name: d.name, createdAt: stamp, updatedAt: stamp,
          ...(d.title !== undefined ? { title: d.title } : {}),
          ...(d.notice !== undefined ? { notice: d.notice } : {}),
        }
        days.push(day)
        d.items.forEach((item, position) => {
          items.push({ ...item, id: crypto.randomUUID(), dayId: day.id, position, createdAt: stamp, updatedAt: stamp })
        })
      })
      await db.transaction('rw', db.routines, db.routineDays, db.routineItems, async () => {
        const active = (await db.routines.toArray()).filter(r => r.isActive)
        await db.routines.bulkPut(active.map(r => ({ ...r, isActive: false, updatedAt: stamp })))
        await db.routines.add(routine)
        await db.routineDays.bulkAdd(days)
        await db.routineItems.bulkAdd(items)
      })
      return routine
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
      await db.transaction('rw', db.routines, async () => {
        const target = await db.routines.get(routineId)
        if (!target) throw new Error('La rutina no existe')
        if (target.isActive) return
        const stamp = now()
        const active = (await db.routines.toArray()).filter(r => r.isActive)
        await db.routines.bulkPut(active.map(r => ({ ...r, isActive: false, updatedAt: stamp })))
        await db.routines.put({ ...target, isActive: true, activatedAt: stamp, updatedAt: stamp })
      })
    },

    async setDuration(routineId, weeks) {
      await db.transaction('rw', db.routines, async () => {
        const routine = await db.routines.get(routineId)
        if (!routine) throw new Error('La rutina no existe')
        const { durationWeeks: _previous, ...rest } = routine
        await db.routines.put({ ...rest, ...(weeks !== undefined ? { durationWeeks: weeks } : {}), updatedAt: now() })
      })
    },

    async remove(routineId) {
      await db.transaction('rw', db.routines, db.routineDays, db.routineItems, async () => {
        const dayIds = (await db.routineDays.where('routineId').equals(routineId).primaryKeys()) as string[]
        await db.routineItems.where('dayId').anyOf(dayIds).delete()
        await db.routineDays.where('routineId').equals(routineId).delete()
        await db.routines.delete(routineId)
      })
    },

    getItem: itemId => db.routineItems.get(itemId),

    async updateItem(item) {
      await db.transaction('rw', db.routineItems, async () => {
        const stored = await db.routineItems.get(item.id)
        if (!stored) throw new Error('El ejercicio no existe')
        await db.routineItems.put({ ...item, createdAt: stored.createdAt, updatedAt: now() })
      })
    },

    async addItem(dayId, draft, position) {
      return db.transaction('rw', db.routineDays, db.routineItems, async () => {
        if (!(await db.routineDays.get(dayId))) throw new Error('El día no existe')
        const stamp = now()
        const existing = await dayItems(dayId)
        const at = clamp(position, 0, existing.length)
        const item: RoutineItem = { ...draft, id: crypto.randomUUID(), dayId, position: at, createdAt: stamp, updatedAt: stamp }
        await db.routineItems.add(item)
        const ordered = [...existing.slice(0, at), item, ...existing.slice(at)]
        await renumber(ordered, stamp)
        return item
      })
    },

    async removeItem(itemId) {
      await db.transaction('rw', db.routineItems, async () => {
        const item = await db.routineItems.get(itemId)
        if (!item) return
        await db.routineItems.delete(itemId)
        await renumber((await dayItems(item.dayId)), now())
      })
    },

    async moveItem(itemId, toPosition) {
      await db.transaction('rw', db.routineItems, async () => {
        const item = await db.routineItems.get(itemId)
        if (!item) throw new Error('El ejercicio no existe')
        const others = (await dayItems(item.dayId)).filter(i => i.id !== itemId)
        const at = clamp(toPosition, 0, others.length)
        await renumber([...others.slice(0, at), item, ...others.slice(at)], now())
      })
    },
  }
}
