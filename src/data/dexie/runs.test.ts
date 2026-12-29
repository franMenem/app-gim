import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createRepos } from '../createRepos'
import { db } from '../db'
import { setLogId, type OutboxRow } from '../sync/track'
import type { RoutineDraft } from '../../domain/types'
import { RunGoneError } from './runs'

/* Datos inventados. */
const { routines, sessions, runs } = createRepos()

const item = (name: string, sets: number, reps: string) => ({ block: 'Principal', name, sets, reps, alternatives: [] })
const DRAFT: RoutineDraft = { days: [{ name: 'Lunes', items: [item('Ronda lunar', 3, '400 m'), item('Vuelta larga', 1, '20 min')] }] }
const DATA = { day: '2026-12-29', name: 'Ronda lunar', intervals: [{ distanceMeters: 400, durationSeconds: 105 }, { distanceMeters: 400 }], restSeconds: 90 }

beforeEach(async () => {
  await db.delete()
  await db.open()
})
afterEach(() => vi.restoreAllMocks())

async function start() {
  const routine = await routines.importDraft(DRAFT, 'R')
  const tree = (await routines.getTree(routine.id))!
  const session = await sessions.start(routine.id, tree.days[0].id)
  const [short, long] = tree.days[0].items
  return { session, short, long, mark: { sessionId: session.id, itemId: short.id } }
}
const sets = async () => (await db.setLogs.toArray()).sort((a, b) => a.setNumber - b.setNumber)
const queued = async () => (await db.outbox.where('key').startsWith('runs:').toArray() as OutboxRow[]).map((o) => [o.id, o.op])

describe('guardar, editar y borrar', () => {
  test('guarda, anota para subir y lista la más reciente primero', async () => {
    const older = await runs.save({ day: '2026-12-20', name: 'Vuelta larga', distanceMeters: 5000 })
    const newer = await runs.save(DATA)
    expect(await runs.list()).toEqual([newer, older])
    expect(await runs.get(newer.id)).toEqual(newer)
    expect(newer).toMatchObject(DATA)
    expect((await queued()).sort()).toEqual([[older.id, 'put'], [newer.id, 'put']].sort())
  })

  test('editar reemplaza la fila entera y conserva cuándo se anotó; las series no se tocan', async () => {
    const { mark } = await start()
    const saved = await runs.save(DATA, mark)
    const before = await sets()

    await runs.update(saved.id, { day: '2026-12-28', name: 'Ronda lunar', distanceMeters: 1000 })

    const found = (await runs.get(saved.id))!
    expect(found).toEqual({ id: saved.id, createdAt: saved.createdAt, updatedAt: found.updatedAt, day: '2026-12-28', name: 'Ronda lunar', distanceMeters: 1000 })
    expect(found.updatedAt > saved.updatedAt).toBe(true)
    expect(await sets()).toEqual(before)
  })

  test('borrar la anota como borrado y deja las series', async () => {
    const { mark } = await start()
    const saved = await runs.save(DATA, mark)
    await runs.remove(saved.id)
    expect(await runs.list()).toEqual([])
    expect(await queued()).toEqual([[saved.id, 'delete']])
    expect(await db.setLogs.count()).toBe(3)
  })

  test('editar una que ya no está no la revive', async () => {
    const saved = await runs.save(DATA)
    await runs.remove(saved.id)
    await expect(runs.update(saved.id, DATA)).rejects.toThrow(RunGoneError)
    expect(await db.runs.count()).toBe(0)
    expect(await queued()).toEqual([[saved.id, 'delete']])
  })
})

describe('tildar el ejercicio', () => {
  test('da por hechas todas las series pendientes, sin valores, sin pisar las tildadas', async () => {
    const { session, short, mark } = await start()
    const ticked = await sessions.logSet({ sessionId: session.id, itemId: short.id, exerciseName: 'Ronda lunar', setNumber: 2, reps: 1, doneAt: '2026-12-29T10:00:00.000Z' })

    await runs.save(DATA, mark)

    const found = await sets()
    expect(found.map((s) => s.id)).toEqual([1, 2, 3].map((n) => setLogId(session.id, short.id, n)))
    expect(found[1]).toEqual(ticked)
    for (const set of [found[0], found[2]]) {
      expect(set).toMatchObject({ exerciseName: 'Ronda lunar', exerciseKey: 'ronda lunar' })
      expect(set).not.toHaveProperty('durationSeconds')
      expect(set).not.toHaveProperty('reps')
      expect(set).not.toHaveProperty('weightKg')
    }
    expect(await db.outbox.where('key').startsWith('setLogs:').count()).toBe(3)
  })

  test('una sola serie por tiempo queda con la duración total', async () => {
    const { session, long } = await start()
    await runs.save({ ...DATA, name: 'Vuelta larga', intervals: Array.from({ length: 6 }, () => ({ distanceMeters: 400, durationSeconds: 105 })) },
      { sessionId: session.id, itemId: long.id })
    expect(await sets()).toMatchObject([{ itemId: long.id, durationSeconds: 630 }])
  })

  test('con el nombre de la alternativa que se está haciendo', async () => {
    const { mark } = await start()
    await runs.save({ ...DATA, name: 'Cuesta' }, mark)
    expect((await sets()).map((s) => s.exerciseKey)).toEqual(['cuesta', 'cuesta', 'cuesta'])
  })

  test.each(['terminada', 'borrada'])('con la sesión %s guarda la carrera y no tilda nada', async (how) => {
    const { session, mark } = await start()
    if (how === 'terminada') await sessions.finish(session.id, {})
    else await sessions.discard(session.id)
    await runs.save(DATA, mark)
    expect(await db.runs.count()).toBe(1)
    expect(await db.setLogs.count()).toBe(0)
  })

  test('todo o nada: si falla una serie no queda ni la carrera', async () => {
    const { mark } = await start()
    vi.spyOn(db.setLogs, 'put').mockImplementation(() => { throw new Error('sin lugar') })
    await expect(runs.save(DATA, mark)).rejects.toThrow('sin lugar')
    expect(await db.runs.count()).toBe(0)
    expect(await queued()).toEqual([])
  })
})
