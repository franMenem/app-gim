import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { db } from '../db'
import { createRepos } from '../createRepos'
import type { ReminderDraft } from '../repositories'

const { reminders } = createRepos()
const DAY = '2027-01-05'
const at = (iso: string) => vi.setSystemTime(new Date(iso))
const STOCK = { unit: 'g', dose: 5, warnDays: 3 }
const base: ReminderDraft = { name: 'Creatina', timeOfDay: '09:00', days: [1, 2, 3, 4, 5, 6, 7] }
const times = (...list: string[]) => list.map(time => ({ time }))
const view = async (id: string) => (await reminders.view(id))!
const hours = async (id: string) => (await view(id)).times

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  at(`${DAY}T08:00:00`)
  await db.delete()
  await db.open()
})
afterEach(() => vi.useRealTimers())

describe('varias horas', () => {
  test('una sola hora y sin cuenta no escribe plan', async () => {
    const { id } = await reminders.create(base)
    expect(await db.reminderPlans.count()).toBe(0)
    expect(await hours(id)).toEqual([{ slot: '', time: '09:00' }])
  })

  test('la primera es la de siempre, las otras llevan identificador propio y las dos filas la misma fecha', async () => {
    const created = await reminders.create({ ...base, times: times('09:00', '21:00', '15:00') })
    const plan = (await db.reminderPlans.get(created.id))!
    expect(plan).toMatchObject({ mainSlot: '', mainTime: '09:00', updatedAt: created.updatedAt })
    const found = await hours(created.id)
    expect(found.map(t => t.time)).toEqual(['09:00', '15:00', '21:00'])
    expect(found[0].slot).toBe('')
    expect(new Set(found.map(t => t.slot)).size).toBe(3)
    expect(found.every(t => !t.slot.includes(':'))).toBe(true)
  })

  test('cambiar una hora conserva su identificador y lo marcado', async () => {
    const { id } = await reminders.create({ ...base, times: times('09:00', '21:00') })
    const [main, night] = await hours(id)
    await reminders.markTaken(id, DAY, night.slot)
    await reminders.update(id, { ...base, times: [main, { ...night, time: '22:00' }] })
    expect(await hours(id)).toEqual([main, { slot: night.slot, time: '22:00' }])
    expect(await db.reminderLogs.get(`${id}:${DAY}:${night.slot}`)).toBeDefined()
  })

  test('borrar la principal: la que queda conserva su identificador y su estado, y el vacío no vuelve', async () => {
    const { id } = await reminders.create({ ...base, times: times('09:00', '21:00') })
    const [main, night] = await hours(id)
    await reminders.markTaken(id, DAY, main.slot)
    await reminders.markTaken(id, DAY, night.slot)
    await reminders.update(id, { ...base, times: [night] })
    expect(await hours(id)).toEqual([night])
    expect((await db.reminders.get(id))!.timeOfDay).toBe('21:00')
    expect(await db.reminderPlans.get(id)).toMatchObject({ mainSlot: night.slot, mainTime: '21:00', moreTimes: [] })
    expect(await db.reminderLogs.count()).toBe(2)

    await reminders.update(id, { ...base, times: [night, { time: '08:00' }], stock: null })
    expect((await hours(id)).some(t => t.slot === '')).toBe(false)
  })

  test('volver a una sola hora, la de siempre, borra el plan con la misma fecha', async () => {
    const { id } = await reminders.create({ ...base, times: times('09:00', '21:00') })
    at(`${DAY}T08:01:00`)
    await reminders.update(id, { ...base, times: [(await hours(id))[0]] })
    expect(await db.reminderPlans.count()).toBe(0)
    const note = await db.outbox.get(`reminderPlans:${id}`)
    expect(note).toMatchObject({ op: 'delete', updatedAt: (await db.reminders.get(id))!.updatedAt })
  })

  test('sin lista de horas, guardar cambia la principal y deja las demás', async () => {
    const { id } = await reminders.create({ ...base, times: times('09:00', '21:00') })
    await reminders.update(id, { ...base, timeOfDay: '10:00' })
    expect((await hours(id)).map(t => t.time)).toEqual(['10:00', '21:00'])
  })

  test('horas repetidas, más de 6 o mal escritas no se guardan', async () => {
    for (const bad of [times('09:00', '09:00'), times(), times('9:00'), times('01:00', '02:00', '03:00', '04:00', '05:00', '06:00', '07:00')]) {
      await expect(reminders.create({ ...base, times: bad })).rejects.toThrow('Aviso inválido')
    }
    expect(await db.reminders.count()).toBe(0)
  })

  test('marcar por hora guarda cuántas había, y deshacer saca solo esa', async () => {
    const { id } = await reminders.create({ ...base, times: times('09:00', '21:00') })
    const night = (await hours(id))[1]
    expect(await reminders.markTaken(id, DAY, night.slot)).toMatchObject({ id: `${id}:${DAY}:${night.slot}`, dayTimes: 2 })
    expect(await reminders.markTaken(id, DAY)).toMatchObject({ id: `${id}:${DAY}`, dayTimes: 2 })
    await reminders.undoTaken(id, DAY, night.slot)
    expect((await db.reminderLogs.toArray()).map(l => l.id)).toEqual([`${id}:${DAY}`])
  })

  test('pausar desde un aparato atrasado no revierte las horas extra ni la principal del plan', async () => {
    const { id } = await reminders.create({ ...base, times: times('09:00', '21:00') })
    // the new plan arrived and the reminder not yet
    const plan = (await db.reminderPlans.get(id))!
    await db.reminderPlans.put({ ...plan, mainTime: '10:00', updatedAt: new Date(Date.parse(plan.updatedAt) + 1000).toISOString() })
    at(`${DAY}T08:05:00`)
    await reminders.setActive(id, false)
    expect((await db.reminders.get(id))!.timeOfDay).toBe('10:00')
    expect((await hours(id)).map(t => t.time)).toEqual(['10:00', '21:00'])
    expect((await db.outbox.get(`reminderPlans:${id}`))!.updatedAt).toBe(plan.updatedAt)
  })

  test('borrar la principal anota su hora: pausar desde un aparato atrasado no la revive ni pierde la que quedó', async () => {
    const { id } = await reminders.create({ ...base, times: times('09:00', '21:00') })
    const [, night] = await hours(id)
    const stale = (await db.reminders.get(id))!
    await reminders.update(id, { ...base, times: [night] })
    expect((await db.reminderPlans.get(id))!.removedTimes).toEqual(['09:00'])
    // what comes down when the other device pauses without having seen the change: its old time, newer than the plan
    await db.reminders.put({ ...stale, isActive: false, updatedAt: '2027-02-01T00:00:00.000Z' })
    expect(await hours(id)).toEqual([night])
    await reminders.setActive(id, true)
    expect((await db.reminders.get(id))!.timeOfDay).toBe('21:00')
  })

  test('si una hora borrada vuelve a ser la principal, deja de estar anotada', async () => {
    const { id } = await reminders.create({ ...base, times: times('09:00', '21:00') })
    const [, night] = await hours(id)
    await reminders.update(id, { ...base, times: [night] })
    await reminders.update(id, { ...base, times: [{ ...night, time: '09:00' }] })
    expect((await db.reminderPlans.get(id))!.removedTimes).toBeUndefined()
    expect((await hours(id)).map(t => t.time)).toEqual(['09:00'])
  })

  test('las vistas salen por la primera hora y después el nombre', async () => {
    await reminders.create({ ...base, name: 'Zinc', timeOfDay: '07:00' })
    await reminders.create({ ...base, name: 'Magnesio', times: times('21:00', '06:00') })
    expect((await reminders.views()).map(v => v.reminder.name)).toEqual(['Magnesio', 'Zinc'])
  })
})

describe('la cuenta', () => {
  const tracked = () => reminders.create({ ...base, stock: { ...STOCK, count: 300 } })
  const left = async (id: string) => (await view(id)).stock?.remaining

  test('activarla carga lo que hay, marcar resta una dosis y desmarcar la devuelve', async () => {
    const { id } = await tracked()
    expect(await left(id)).toBe(300)
    at(`${DAY}T09:00:00`)
    await reminders.markTaken(id, DAY)
    expect(await left(id)).toBe(295)
    await reminders.undoTaken(id, DAY)
    expect(await left(id)).toBe(300)
  })

  test('cambiar la dosis no cambia lo que ya se descontó', async () => {
    const { id } = await tracked()
    at(`${DAY}T09:00:00`)
    expect(await reminders.markTaken(id, DAY)).toMatchObject({ amount: 5 })
    await reminders.update(id, { ...base, stock: { ...STOCK, dose: 10 } })
    expect(await left(id)).toBe(295)
  })

  test('una dosis de menos de 0,01 o con más de 2 decimales no se guarda', async () => {
    for (const dose of [0, 0.009, 1.005, -1]) {
      await expect(reminders.create({ ...base, stock: { ...STOCK, dose, count: 1 } })).rejects.toThrow('Aviso inválido')
    }
    for (const bad of [{ warnDays: 0 }, { warnDays: 61 }, { warnDays: 1.5 }, { unit: '' }, { count: -1 }]) {
      await expect(reminders.create({ ...base, stock: { ...STOCK, ...bad } })).rejects.toThrow('Aviso inválido')
    }
    expect(await db.reminders.count()).toBe(0)
    expect(await db.stockEvents.count()).toBe(0)
  })

  test('con el reloj atrasado, lo anotado después de un conteo sigue contando', async () => {
    at(`${DAY}T10:00:00`)
    const { id } = await tracked()
    at(`${DAY}T09:00:00`)
    const bought = await reminders.addStock(id, 100)
    expect(await left(id)).toBe(400)
    const [count] = (await reminders.stockEvents(id)).filter(e => e.kind === 'count')
    expect(Date.parse(bought.happenedAt)).toBe(Date.parse(count.happenedAt) + 1)
  })

  test('con el reloj atrasado, un conteo queda después de lo que ya estaba tomado', async () => {
    at(`${DAY}T10:00:00`)
    const { id } = await tracked()
    at(`${DAY}T11:00:00`)
    await reminders.markTaken(id, DAY)
    at(`${DAY}T09:00:00`)
    await reminders.countStock(id, 50)
    expect(await left(id)).toBe(50)
  })

  test('comprar, corregir y borrar un movimiento', async () => {
    const { id } = await tracked()
    at(`${DAY}T10:00:00`)
    const bought = await reminders.addStock(id, 100)
    expect(bought).toMatchObject({ kind: 'add', amount: 100, unit: 'g', day: DAY, reminderId: id })
    expect(bought.id.startsWith(`${id}:`)).toBe(true)
    expect(await left(id)).toBe(400)
    at(`${DAY}T11:00:00`)
    await reminders.countStock(id, 120)
    expect(await left(id)).toBe(120)
    await reminders.removeStockEvent(bought.id)
    expect((await reminders.stockEvents(id)).map(e => e.kind)).toEqual(['count', 'count'])
    expect((await db.outbox.get(`stockEvents:${bought.id}`))!.op).toBe('delete')
  })

  test('sin cuenta no se puede anotar una compra', async () => {
    const { id } = await reminders.create(base)
    await expect(reminders.addStock(id, 1)).rejects.toThrow()
  })

  test('apagarla deja el plan solo si hace falta, y no borra los movimientos', async () => {
    const { id } = await tracked()
    await reminders.update(id, { ...base, stock: null })
    expect(await db.reminderPlans.count()).toBe(0)
    expect(await db.stockEvents.count()).toBe(1)
    expect((await view(id)).stock).toBeUndefined()
  })

  test('guardar sin tocar la cuenta la conserva', async () => {
    const { id } = await tracked()
    await reminders.update(id, { ...base, name: 'Otra' })
    expect(await db.reminderPlans.get(id)).toMatchObject(STOCK)
  })

  test('borrar el aviso borra el plan y los movimientos, no lo tomado, y todo queda por subir', async () => {
    const { id } = await reminders.create({ ...base, times: times('09:00', '21:00'), stock: { ...STOCK, count: 30 } })
    const night = (await hours(id))[1]
    await reminders.markTaken(id, DAY, night.slot)
    await reminders.remove(id)
    expect(await db.reminderPlans.count()).toBe(0)
    expect(await db.stockEvents.count()).toBe(0)
    expect(await db.reminderLogs.count()).toBe(1)
    expect(await reminders.unsyncedIds()).toEqual([id])
  })
})
