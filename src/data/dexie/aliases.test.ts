import { beforeEach, describe, expect, test, vi } from 'vitest'
import { db } from '../db'
import { createRepos } from '../createRepos'
import type { ItemEdit, RenameResult } from '../repositories'
import type { RoutineDraft, RoutineItem } from '../../domain/types'
import { exerciseNames } from '../../domain/aliases'
import { bodyResolver } from '../../domain/bodyweight'

const { routines, sessions, history, maxes, aliases, meta } = createRepos()

const item = (name: string, alternatives: string[] = []) =>
  ({ block: 'A', name, sets: 3, reps: '5', alternatives: alternatives.map((alternative) => ({ name: alternative })) })

/** Dos días en la rutina activa y otra rutina, inactiva, que también usa el ejercicio. */
const draft: RoutineDraft = {
  days: [
    { name: 'Lunes', items: [item('Sentadila'), item('Remo', ['Sentadila', 'Jalón'])] },
    { name: 'Jueves', items: [item('Sentadila'), item('Press', ['Fondos'])] },
  ],
}

beforeEach(async () => {
  vi.restoreAllMocks()
  await db.delete()
  await db.open()
  await routines.importDraft({ days: [{ name: 'Viernes', items: [item('Sentadila')] }] }, 'Vieja')
  await routines.importDraft(draft, 'Actual')
})

const allItems = () => db.routineItems.toArray()
const find = async (day: string, position: number): Promise<RoutineItem> => {
  const days = await db.routineDays.toArray()
  const dayId = days.find((d) => d.name === day)!.id
  return (await allItems()).find((i) => i.dayId === dayId && i.position === position)!
}
/** "Día: ejercicio (alternativas)" de todo, en orden estable. */
async function picture(): Promise<string[]> {
  const days = new Map((await db.routineDays.toArray()).map((d) => [d.id, d.name]))
  return (await allItems())
    .map((i) => `${days.get(i.dayId)} ${i.position}: ${i.name}${i.alternatives.length ? ` (${i.alternatives.map((a) => a.name).join(', ')})` : ''}`)
    .sort()
}
const table = async () => (await db.exerciseAliases.toArray()).map((a) => `${a.id}>${a.toName}`).sort()
const names = async () => exerciseNames(await aliases.list())

/** Guarda un nombre como lo hace el editor: con el nombre con el que se abrió. */
async function rename(day: string, position: number, to: string, answer?: 'same' | 'other'): Promise<RenameResult> {
  const stored = await find(day, position)
  const edit: ItemEdit = { name: { openedWith: stored.name }, keepAlternatives: true }
  const result = await routines.updateItem({ ...stored, name: to }, edit)
  if (result.status !== 'question' || answer === undefined) return result
  return routines.updateItem({ ...stored, name: to }, { ...edit, name: { openedWith: stored.name, answer: { kind: result.question.kind, same: answer === 'same', current: result.question.current } } })
}

let setNumber = 0
async function log(exerciseName: string, weightKg: number, doneAt: string) {
  const open = (await sessions.getOpen()) ?? (await sessions.start('r', 'd'))
  return sessions.logSet({ sessionId: open.id, exerciseName, weightKg, reps: 5, setNumber: ++setNumber, doneAt })
}
const addMax = (exerciseName: string, weightKg: number) => maxes.add({ exerciseName, weightKg, source: 'manual' })
const raw = async () => ({ logs: await db.setLogs.toArray(), maxes: await db.exerciseMaxes.toArray() })
const weights = async (name: string) => (await history.logsForExercise(name)).map((l) => l.weightKg)

describe('preguntar antes de cambiar un nombre', () => {
  test('un nombre distinto pregunta y no escribe nada hasta la respuesta', async () => {
    await log('Sentadila', 70, '2026-10-01T10:00:00.000Z')
    await addMax('Sentadila', 80)
    const before = await picture()
    const result = await rename('Lunes', 0, 'Sentadilla')
    expect(result).toMatchObject({
      status: 'question',
      question: { kind: 'ask', from: 'Sentadila', to: 'Sentadilla', old: { sessions: 1, maxKg: 80 }, next: { sessions: 0 } },
    })
    if (result.status !== 'question') return
    expect(result.question.places.map((p) => [p.routine, p.day]).sort()).toEqual(
      [['Actual', 'Jueves'], ['Actual', 'Lunes'], ['Actual', 'Lunes'], ['Vieja', 'Viernes']])
    expect(await picture()).toEqual(before)
    expect(await table()).toEqual([])
  })

  test('"Sí": cambia en todos lados, guarda la equivalencia y no toca series ni RM', async () => {
    await log('Sentadila', 70, '2026-10-01T10:00:00.000Z')
    await addMax('Sentadila', 80)
    const before = await raw()
    expect((await rename('Lunes', 0, 'Sentadilla', 'same')).status).toBe('saved')
    expect(await picture()).toEqual([
      'Jueves 0: Sentadilla', 'Jueves 1: Press (Fondos)', 'Lunes 0: Sentadilla', 'Lunes 1: Remo (Sentadilla, Jalón)', 'Viernes 0: Sentadilla',
    ])
    expect(await table()).toEqual(['sentadila>Sentadilla'])
    expect(await raw()).toEqual(before)
    expect(await weights('Sentadilla')).toEqual([70])
    expect((await maxes.forExercise('sentadilla')).map((m) => m.weightKg)).toEqual([80])
    expect((await maxes.list()).map((m) => m.exerciseKey)).toEqual(['sentadilla'])
    expect((await history.allLogs()).map((l) => l.exerciseKey)).toEqual(['sentadilla'])
    expect((await db.outbox.toArray()).map((o) => o.table)).toContain('exerciseAliases')
  })

  test('"No, es otro": solo ese ejercicio y ninguna equivalencia', async () => {
    expect((await rename('Lunes', 0, 'Hack', 'other')).status).toBe('saved')
    expect((await find('Lunes', 0)).name).toBe('Hack')
    expect((await find('Jueves', 0)).name).toBe('Sentadila')
    expect(await table()).toEqual([])
  })

  test('cambiar mayúsculas o acentos sin equivalencias no pregunta y toca solo ese', async () => {
    expect((await rename('Lunes', 0, 'sentadíla')).status).toBe('saved')
    expect((await find('Lunes', 0)).name).toBe('sentadíla')
    expect((await find('Jueves', 0)).name).toBe('Sentadila')
  })

  test('las series de las dos claves salen juntas y en orden de hora', async () => {
    await log('Sentadilla', 90, '2026-10-02T10:00:00.000Z')
    await log('Sentadila', 70, '2026-10-01T10:00:00.000Z')
    await log('Sentadila', 75, '2026-10-03T10:00:00.000Z')
    const result = await rename('Lunes', 0, 'Sentadilla')
    expect(result).toMatchObject({ question: { old: { sessions: 1 }, next: { sessions: 1 } } })
    await rename('Lunes', 0, 'Sentadilla', 'same')
    expect(await weights('Sentadila')).toEqual([70, 90, 75])
  })

  test('el RM que se carga después cuenta contra todo el grupo y guarda la clave del nombre recibido', async () => {
    await addMax('Sentadila', 80)
    await rename('Lunes', 0, 'Sentadilla', 'same')
    const saved = await addMax('Sentadilla', 85)
    expect(saved.exerciseKey).toBe('sentadilla')
    expect((await maxes.forExercise('sentadila')).map((m) => m.weightKg)).toEqual([85, 80])
  })

  test('al juntar no quedan alternativas repetidas ni iguales al ejercicio', async () => {
    const press = await find('Jueves', 1)
    await routines.updateItem({ ...press, alternatives: [{ name: 'Fondos' }, { name: 'Sentadila' }, { name: 'Sentadilla' }] })
    const remo = await find('Lunes', 1)
    await routines.updateItem({ ...remo, name: 'Sentadilla', alternatives: [{ name: 'Sentadila' }, { name: 'Jalón' }] })
    await rename('Lunes', 0, 'Sentadilla', 'same')
    expect((await find('Jueves', 1)).alternatives.map((a) => a.name)).toEqual(['Fondos', 'Sentadilla'])
    expect((await find('Lunes', 1)).alternatives.map((a) => a.name)).toEqual(['Jalón'])
  })

  test('"en su lugar hiciste" no lista el propio ejercicio después de juntarlo con esa alternativa', async () => {
    const remo = await find('Lunes', 1)
    const session = await sessions.start('r', 'd')
    await sessions.logSet({ sessionId: session.id, exerciseName: 'Sentadila', setNumber: 1, doneAt: '2026-10-01T10:00:00.000Z' })
    await sessions.setOverrides(session.id, { swaps: { [remo.id]: 'Sentadila' }, joins: [] })
    expect(await history.doneInstead('Remo')).toEqual([{ name: 'Sentadila', count: 1 }])
    await rename('Lunes', 1, 'Sentadilla', 'same') // Remo pasa a ser la misma que la alternativa que se hizo
    await rename('Lunes', 0, 'Sentadilla', 'same')
    expect(await history.doneInstead('Sentadilla')).toEqual([])
  })
})

describe('con equivalencias', () => {
  beforeEach(async () => {
    await log('Sentadila', 70, '2026-10-01T10:00:00.000Z')
    await rename('Lunes', 0, 'Sentadilla', 'same')
  })

  test('volver al nombre anterior no pregunta y alcanza todo el grupo', async () => {
    expect((await rename('Lunes', 0, 'Sentadila')).status).toBe('saved')
    expect(await picture()).toEqual([
      'Jueves 0: Sentadila', 'Jueves 1: Press (Fondos)', 'Lunes 0: Sentadila', 'Lunes 1: Remo (Sentadila, Jalón)', 'Viernes 0: Sentadila',
    ])
    // la equivalencia vieja queda, ignorada: un cambio hecho sin señal desde el otro nombre no puede soltar la historia
    expect(await table()).toEqual(['sentadila>Sentadilla', 'sentadilla>Sentadila'])
    expect((await names()).show('Sentadilla')).toBe('Sentadila')
    expect(await weights('Sentadilla')).toEqual([70])
  })

  test('actualizar un ejercicio que quedó con el nombre viejo tampoco pregunta', async () => {
    const thursday = await find('Jueves', 0)
    await routines.updateItem({ ...thursday, name: 'Sentadila' })
    expect((await rename('Jueves', 0, 'Sentadilla')).status).toBe('saved')
    expect((await find('Jueves', 0)).name).toBe('Sentadilla')
    expect(await table()).toEqual(['sentadila>Sentadilla'])
  })

  test('corregir acentos en el nombre actual cambia la equivalencia sin cambiar su orden', async () => {
    const [before] = await aliases.list()
    expect((await rename('Lunes', 0, 'Sentadílla')).status).toBe('saved')
    const [after] = await aliases.list()
    expect(after).toMatchObject({ toName: 'Sentadílla', renamedAt: before.renamedAt })
    expect((await find('Viernes', 0)).name).toBe('Sentadílla')
  })

  test('corregir acentos de un nombre anterior toca solo donde figura, sin cambiar equivalencias', async () => {
    const thursday = await find('Jueves', 0)
    await routines.updateItem({ ...thursday, name: 'Sentadila' })
    const before = await aliases.list()
    expect((await rename('Jueves', 0, 'Sentadíla')).status).toBe('saved')
    expect((await find('Jueves', 0)).name).toBe('Sentadíla')
    expect((await find('Lunes', 0)).name).toBe('Sentadilla')
    expect(await aliases.list()).toEqual(before)
  })

  test('deshacer todo: volver a escribir el nombre viejo y separar el otro', async () => {
    await rename('Lunes', 0, 'Sentadila')
    await aliases.separate('sentadilla')
    expect(await table()).toEqual([])
    expect(await weights('Sentadila')).toEqual([70])
    expect((await db.outbox.toArray()).some((o) => o.table === 'exerciseAliases' && o.op === 'delete')).toBe(true)
  })

  test('un nombre anterior de otro ejercicio queda reservado: juntar toma el nombre actual de ese otro', async () => {
    const result = await rename('Jueves', 1, 'sentadila')
    expect(result).toMatchObject({ status: 'question', question: { kind: 'reserved', current: 'Sentadilla' } })
    if (result.status !== 'question') return
    expect(result.question.places.map((p) => p.day).sort()).toEqual(['Jueves'])
    await rename('Jueves', 1, 'sentadila', 'same')
    expect((await find('Jueves', 1)).name).toBe('Sentadilla')
    expect((await find('Lunes', 0)).name).toBe('Sentadilla')
    expect(await table()).toEqual(['press>Sentadilla', 'sentadila>Sentadilla'])
  })

  test('"Sí" desde un ejercicio que quedó con el nombre viejo mueve todo el grupo', async () => {
    const thursday = await find('Jueves', 0)
    await routines.updateItem({ ...thursday, name: 'Sentadila' })
    await rename('Jueves', 0, 'Hack', 'same')
    for (const [day, position] of [['Jueves', 0], ['Lunes', 0], ['Viernes', 0]] as const) {
      expect((await find(day, position)).name).toBe('Hack')
    }
    expect((await names()).show('Sentadilla')).toBe('Hack')
    expect(await weights('Hack')).toEqual([70])
  })

  test('"Juntar" renombra también los del otro grupo escritos de otra forma', async () => {
    const at = '2026-10-01T09:00:00.000Z'
    await db.exerciseAliases.add({ id: 'hack viejo', fromName: 'Hack viejo', toName: 'Hack', renamedAt: at, createdAt: at, updatedAt: at })
    const remo = await find('Lunes', 1)
    await routines.updateItem({ ...remo, name: 'Hack Viejo', alternatives: [] })
    const press = await find('Jueves', 1)
    await routines.updateItem({ ...press, name: 'HACK', alternatives: [] })
    await rename('Lunes', 0, 'Hack', 'same')
    expect((await find('Lunes', 1)).name).toBe('Hack')
    expect((await find('Jueves', 1)).name).toBe('Hack')
  })

  test('un RM cargado después de juntar es posterior a todos los del grupo, aunque este reloj atrase', async () => {
    await addMax('Sentadila', 80)
    const [max] = await db.exerciseMaxes.toArray()
    await db.exerciseMaxes.put({ ...max, setAt: '2099-01-01T00:00:00.000Z' })
    const saved = await addMax('Sentadilla', 85)
    expect(Date.parse(saved.setAt)).toBeGreaterThan(Date.parse('2099-01-01T00:00:00.000Z'))
    expect((await maxes.forExercise('sentadilla')).map((m) => m.weightKg)).toEqual([85, 80])
  })

  test('un cambio nuevo queda después de los ya vistos, aunque este reloj atrase', async () => {
    const [first] = await aliases.list()
    await db.exerciseAliases.put({ ...first, renamedAt: '2099-01-01T00:00:00.000Z' })
    await rename('Lunes', 0, 'Hack', 'same')
    const newest = (await db.exerciseAliases.get('sentadilla'))!
    expect(Date.parse(newest.renamedAt)).toBeGreaterThan(Date.parse('2099-01-01T00:00:00.000Z'))
    expect((await names()).show('Sentadila')).toBe('Hack')
  })

  test('corregir acentos de un nombre anterior alcanza los que quedaron con ese nombre, y no los actuales', async () => {
    for (const day of ['Jueves', 'Viernes']) await routines.updateItem({ ...(await find(day, 0)), name: 'Sentadila' })
    await rename('Jueves', 0, 'Sentadíla')
    expect((await find('Viernes', 0)).name).toBe('Sentadíla')
    expect((await find('Lunes', 0)).name).toBe('Sentadilla')
  })

  test('si el nombre actual del otro cambió entre la hoja y la respuesta, no escribe nada', async () => {
    const press = await find('Jueves', 1)
    const edit: ItemEdit = { name: { openedWith: press.name }, keepAlternatives: true }
    const asked = await routines.updateItem({ ...press, name: 'Sentadila' }, edit)
    if (asked.status !== 'question') throw new Error('tenía que preguntar')
    await rename('Lunes', 0, 'Hack', 'same')
    const before = await picture()
    const result = await routines.updateItem({ ...press, name: 'Sentadila' },
      { ...edit, name: { openedWith: press.name, answer: { kind: 'reserved', same: true, current: asked.question.current } } })
    expect(result.status).toBe('changed')
    expect(await picture()).toEqual(before)
  })

  test('al quitar una alternativa repetida, su nota pasa a la que queda', async () => {
    const press = await find('Jueves', 1)
    await routines.updateItem({ ...press, alternatives: [{ name: 'Sentadilla' }, { name: 'Sentadila', note: 'Con pausa' }, { name: 'Fondos' }] })
    await rename('Jueves', 0, 'Sentadila')
    expect((await find('Jueves', 1)).alternatives).toEqual([{ name: 'Sentadila', note: 'Con pausa' }, { name: 'Fondos' }])
  })

  test('separar después de juntar deja series y RM como estaban', async () => {
    await log('Press', 40, '2026-10-02T10:00:00.000Z')
    await addMax('Press', 50)
    const before = await raw()
    await rename('Jueves', 1, 'Sentadilla', 'same')
    expect(await weights('Press')).toEqual([70, 40])
    await aliases.separate('press')
    expect(await weights('Press')).toEqual([40])
    expect(await weights('Sentadilla')).toEqual([70])
    expect((await maxes.forExercise('press')).map((m) => m.weightKg)).toEqual([50])
    expect(await maxes.forExercise('sentadilla')).toEqual([])
    expect(await raw()).toEqual(before)
  })
})

test.each([
  ['de dos', ['Dos', 'Uno'], 'dos'],
  ['de tres', ['Dos', 'Tres', 'Uno'], 'dos'],
])('con un círculo %s, separar no los vuelve a unir', async (_, chain, key) => {
  const full = ['Uno', ...chain]
  for (let i = 0; i + 1 < full.length; i++) {
    const at = `2026-10-01T10:0${i}:00.000Z`
    await db.exerciseAliases.add({ id: full[i].toLowerCase(), fromName: full[i], toName: full[i + 1], renamedAt: at, createdAt: at, updatedAt: at })
  }
  await aliases.separate(key)
  const found = await names()
  expect(found.keyOf(key)).not.toBe(found.keyOf('Uno'))
})

describe('con el editor abierto', () => {
  test('sin tocar el nombre se conserva el que llegó, y sin tocar las alternativas, las que llegaron', async () => {
    const opened = await find('Lunes', 1)
    await routines.updateItem({ ...opened, name: 'Remo con barra', alternatives: [{ name: 'Polea' }] })
    const result = await routines.updateItem({ ...opened, sets: 5 }, { keepAlternatives: true })
    expect(result.status).toBe('saved')
    expect(await find('Lunes', 1)).toMatchObject({ name: 'Remo con barra', sets: 5, alternatives: [{ name: 'Polea' }] })
    expect(await table()).toEqual([])
  })

  test('tocado cuando del otro lado respondieron "Sí": el grupo ya incluye ese nombre y se mueve junto', async () => {
    const opened = await find('Lunes', 0)
    await rename('Jueves', 0, 'Sentadilla', 'same')
    const edit: ItemEdit = { name: { openedWith: opened.name }, keepAlternatives: true }
    const result = await routines.updateItem({ ...opened, name: 'Sentadilla trasera' }, edit)
    expect(result).toMatchObject({ status: 'question', question: { kind: 'ask' } })
    await routines.updateItem({ ...opened, name: 'Sentadilla trasera' }, { ...edit, name: { openedWith: opened.name, answer: { kind: 'ask', same: true, current: 'Sentadilla trasera' } } })
    expect((await find('Jueves', 0)).name).toBe('Sentadilla trasera')
    expect((await names()).show('Sentadila')).toBe('Sentadilla trasera')
  })

  test('tocado cuando del otro lado respondieron "No": el otro nombre queda aparte', async () => {
    const opened = await find('Lunes', 0)
    await routines.updateItem({ ...opened, name: 'Hack' })
    await routines.updateItem({ ...opened, name: 'Sentadilla' }, { name: { openedWith: opened.name, answer: { kind: 'ask', same: true, current: 'Sentadilla' } } })
    expect((await find('Lunes', 0)).name).toBe('Sentadilla')
    expect((await names()).keyOf('Hack')).toBe('hack')
  })

  test('si la situación cambió entre la hoja y la respuesta, no escribe nada', async () => {
    const opened = await find('Lunes', 0)
    const before = await picture()
    // la hoja era la 1; mientras tanto el nombre nuevo pasó a ser un nombre anterior de otro ejercicio
    const at = '2026-10-01T10:00:00.000Z'
    await db.exerciseAliases.add({ id: 'sentadilla', fromName: 'Sentadilla', toName: 'Prensa', renamedAt: at, createdAt: at, updatedAt: at })
    const result = await routines.updateItem({ ...opened, name: 'Sentadilla' }, { name: { openedWith: opened.name, answer: { kind: 'ask', same: true, current: 'Sentadilla' } } })
    expect(result.status).toBe('changed')
    expect(await picture()).toEqual(before)
    // sin la respuesta vieja, el editor recibe la pregunta que corresponde ahora
    const asked = await routines.updateItem({ ...opened, name: 'Sentadilla' }, { name: { openedWith: opened.name } })
    expect(asked).toMatchObject({ status: 'question', question: { kind: 'reserved' } })
    expect(await table()).toEqual(['sentadilla>Prensa'])
  })

  test('si ya no hace falta preguntar, tampoco aplica la respuesta vieja', async () => {
    const opened = await find('Lunes', 0)
    const at = '2026-10-01T10:00:00.000Z'
    await db.exerciseAliases.add({ id: 'sentadilla', fromName: 'Sentadilla', toName: 'Sentadila', renamedAt: at, createdAt: at, updatedAt: at })
    const before = await picture()
    const result = await routines.updateItem({ ...opened, name: 'Sentadilla' }, { name: { openedWith: opened.name, answer: { kind: 'ask', same: false, current: 'Sentadilla' } } })
    expect(result.status).toBe('changed')
    expect(await picture()).toEqual(before)
  })

  test('si falla a mitad de camino no queda nada escrito', async () => {
    const before = await picture()
    vi.spyOn(db.exerciseAliases, 'put').mockRejectedValueOnce(new Error('sin lugar'))
    await expect(rename('Lunes', 0, 'Sentadilla', 'same')).rejects.toThrow()
    expect(await picture()).toEqual(before)
    expect(await table()).toEqual([])
  })
})

describe('renombrar un ejercicio con peso corporal', () => {
  test('la pregunta trae el RM como se lee: lastre de hoy y total', async () => {
    const { profile } = createRepos()
    await profile.setMarked('Sentadila', true)
    await profile.setWeight('2026-01-01', 80)
    await maxes.add({ exerciseName: 'Sentadila', weightKg: 0, source: 'manual', countsBody: true })
    const result = await rename('Lunes', 0, 'Sentadilla')
    expect(result).toMatchObject({ status: 'question', question: { old: { maxKg: 0, totalKg: 80 } } })
  })

  test.each([
    ['uno marcado y el otro no', true, false, true],
    ['los dos marcados', true, true, false],
    ['ninguno', false, false, false],
  ])('al juntar %s la pregunta lo sabe', async (_, old, next, mixed) => {
    const { profile } = createRepos()
    await profile.setMarked('Sentadila', old)
    await profile.setMarked('Prensa', next)
    await addMax('Sentadila', 30)
    await addMax('Prensa', 100)
    const result = await rename('Lunes', 0, 'Prensa')
    if (result.status !== 'question') throw new Error(result.status)
    expect(result.question.mixedBody ?? false).toBe(mixed)
  })

  test.each(['marcado antes de renombrar', 'marcado después'])('%s: al separar, los dos siguen contando el cuerpo', async (when) => {
    const { profile } = createRepos()
    await profile.setWeight('2026-01-01', 80)
    await addMax('Sentadila', 30)
    if (when === 'marcado antes de renombrar') await profile.setMarked('Sentadila', true)
    await rename('Lunes', 0, 'Sentadilla', 'same')
    if (when === 'marcado después') await profile.setMarked('Sentadilla', true)
    await db.outbox.clear()
    await meta.set('cloudConnectedAt', '2026-10-22T11:00:00.000Z')

    await aliases.separate('sentadila')

    const resolve = bodyResolver(await profile.weights(), await profile.marks(), await names(), new Date())
    expect([resolve('Sentadila').marked, resolve('Sentadilla').marked]).toEqual([true, true])
    expect((await db.outbox.toArray()).map((o) => o.table).sort()).toEqual(['bodyweightExercises', 'exerciseAliases'])
  })

  test('separar sin marcas no marca nada', async () => {
    await addMax('Sentadila', 30)
    await rename('Lunes', 0, 'Sentadilla', 'same')
    await aliases.separate('sentadila')
    expect(await db.bodyweightExercises.count()).toBe(0)
  })
})
