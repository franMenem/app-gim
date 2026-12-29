import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { db } from '../db'
import { createRepos } from '../createRepos'
import { ReminderLimitError } from './reminders'

const { reminders } = createRepos()
const draft = (name = 'Creatina 5 g') => ({ name, timeOfDay: '09:00', days: [1, 2, 3, 4, 5, 6, 7] })
const DAY = '2026-12-28'

beforeEach(async () => {
  await db.delete()
  await db.open()
})
afterEach(() => vi.useRealTimers())

const ops = async () => (await db.outbox.toArray()).map(o => [o.key, o.op]).sort()

describe('repositorio de avisos', () => {
  test('crear: queda activo, con el nombre sin espacios en las puntas y los días ordenados', async () => {
    const created = await reminders.create({ name: '  Magnesio ', timeOfDay: '22:00', days: [5, 1, 5] })
    expect(created).toMatchObject({ name: 'Magnesio', timeOfDay: '22:00', days: [1, 5], isActive: true })
    expect(await reminders.get(created.id)).toEqual(created)
    expect(await ops()).toEqual([[`reminders:${created.id}`, 'put']])
  })

  test('lo inválido no se guarda', async () => {
    for (const bad of [{ name: '   ' }, { name: 'a'.repeat(81) }, { timeOfDay: '24:00' }, { days: [] }, { days: [8] }]) {
      await expect(reminders.create({ ...draft(), ...bad })).rejects.toThrow('Aviso inválido')
    }
    const created = await reminders.create(draft())
    await expect(reminders.update(created.id, { ...draft(), name: '' })).rejects.toThrow('Aviso inválido')
    expect(await db.reminders.toArray()).toEqual([created])
  })

  test('listar: por hora y después nombre, con los pausados', async () => {
    await reminders.create(draft('Zinc'))
    await reminders.create({ ...draft('Magnesio'), timeOfDay: '22:00' })
    const paused = await reminders.create(draft('Creatina'))
    await reminders.setActive(paused.id, false)
    expect((await reminders.list()).map(r => [r.name, r.isActive])).toEqual([['Creatina', false], ['Zinc', true], ['Magnesio', true]])
  })

  test('cambiar, pausar y activar', async () => {
    const created = await reminders.create(draft())
    await reminders.update(created.id, { name: 'Zinc', timeOfDay: '10:30', days: [2] })
    await reminders.setActive(created.id, false)
    const changed = (await reminders.get(created.id))!
    expect(changed).toMatchObject({ name: 'Zinc', timeOfDay: '10:30', days: [2], isActive: false, createdAt: created.createdAt })
    expect(changed.updatedAt > created.updatedAt).toBe(true)
    await reminders.setActive(created.id, true)
    expect((await reminders.get(created.id))!.isActive).toBe(true)
    await expect(reminders.update('no-existe', draft())).rejects.toThrow('El aviso no existe')
    await expect(reminders.setActive('no-existe', true)).rejects.toThrow('El aviso no existe')
  })

  test('marcar dos veces deja uno, conserva la primera hora y el nombre que tenía', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-28T09:01:00.000Z'))
    const created = await reminders.create(draft())
    const first = await reminders.markTaken(created.id, DAY)
    expect(first).toMatchObject({ id: `${created.id}:${DAY}`, reminderId: created.id, name: 'Creatina 5 g', day: DAY, takenAt: '2026-12-28T09:01:00.000Z' })
    await reminders.update(created.id, draft('Otro nombre'))
    vi.setSystemTime(new Date('2026-12-28T12:00:00.000Z'))
    await db.outbox.clear()
    expect(await reminders.markTaken(created.id, DAY)).toEqual(first)
    expect(await db.reminderLogs.toArray()).toEqual([first])
    expect(await db.outbox.count()).toBe(0)
    await expect(reminders.markTaken('no-existe', DAY)).rejects.toThrow('El aviso no existe')
    await expect(reminders.markTaken(created.id, '2026-02-30')).rejects.toThrow('Día inválido')
  })

  test('deshacer borra lo tomado y lo anota; sin nada que deshacer no anota', async () => {
    const created = await reminders.create(draft())
    await reminders.markTaken(created.id, DAY)
    await db.outbox.clear()
    await reminders.undoTaken(created.id, DAY)
    expect(await db.reminderLogs.count()).toBe(0)
    expect(await ops()).toEqual([[`reminderLogs:${created.id}:${DAY}`, 'delete']])
    await db.outbox.clear()
    await reminders.undoTaken(created.id, DAY)
    expect(await db.outbox.count()).toBe(0)
  })

  test('borrar el aviso no borra lo tomado', async () => {
    const created = await reminders.create(draft())
    const log = await reminders.markTaken(created.id, DAY)
    await db.outbox.clear()
    await reminders.remove(created.id)
    await reminders.remove('no-existe')
    expect(await reminders.get(created.id)).toBeUndefined()
    expect(await db.reminderLogs.toArray()).toEqual([log])
    expect(await ops()).toEqual([[`reminders:${created.id}`, 'delete']])
  })

  test('lo tomado de un día y de un mes', async () => {
    const created = await reminders.create(draft())
    for (const day of ['2026-11-30', '2026-12-01', '2026-12-28', '2026-12-31', '2027-01-01']) await reminders.markTaken(created.id, day)
    expect((await reminders.logsForDay(DAY)).map(l => l.day)).toEqual([DAY])
    expect((await reminders.logsForMonth('2026-12')).map(l => l.day)).toEqual(['2026-12-01', '2026-12-28', '2026-12-31'])
  })

  test('qué avisos tienen algo sin subir: propio o de lo tomado, también borrado', async () => {
    const [a, b, c] = [await reminders.create(draft('a')), await reminders.create(draft('b')), await reminders.create(draft('c'))]
    await db.outbox.clear()
    expect(await reminders.unsyncedIds()).toEqual([])
    await reminders.markTaken(a.id, DAY)
    await reminders.remove(b.id)
    await db.outbox.update(`reminders:${b.id}`, { blocked: 'rechazado' })
    expect(await reminders.unsyncedIds()).toEqual([a.id, b.id].sort())
    expect(await reminders.unsyncedIds()).not.toContain(c.id)
  })
})

describe('no más de 50 activos', () => {
  async function fill(count: number): Promise<string[]> {
    const ids: string[] = []
    for (let i = 0; i < count; i++) ids.push((await reminders.create(draft(`a${i}`))).id)
    return ids
  }

  test('crear o activar el 51 falla; pausado sí, y pausar libera lugar', async () => {
    const ids = await fill(50)
    await expect(reminders.create(draft('de más'))).rejects.toBeInstanceOf(ReminderLimitError)
    expect(await db.reminders.count()).toBe(50)
    const paused = await reminders.create({ ...draft('pausado'), isActive: false })
    await expect(reminders.setActive(paused.id, true)).rejects.toBeInstanceOf(ReminderLimitError)
    await reminders.update(paused.id, draft('pausado y cambiado'))
    await reminders.update(ids[0], draft('uno de los 50'))
    await reminders.setActive(ids[1], true)
    await reminders.setActive(ids[0], false)
    await reminders.setActive(paused.id, true)
    expect((await reminders.get(paused.id))!.isActive).toBe(true)
  })

  test('si la sincronización dejó más de 50, cambiar uno activo falla y pausarlo no', async () => {
    const ids = await fill(50)
    const extra = { ...(await reminders.get(ids[0]))!, id: 'de-otro-telefono' }
    await db.reminders.add(extra)
    await expect(reminders.update(extra.id, draft('x'))).rejects.toBeInstanceOf(ReminderLimitError)
    await reminders.setActive(extra.id, false)
    await reminders.update(ids[0], draft('x'))
  })
})
