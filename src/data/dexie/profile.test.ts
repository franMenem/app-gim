import { beforeEach, describe, expect, test } from 'vitest'
import { repos, resetDb, seedRoutine } from '../../test/renderScreen'
import { validateBackup } from '../../domain/backup'
import type { Routine, RoutineTree } from '../../domain/types'
import { offerFor } from '../accounts/transfer'
import { exportBackup, importBackup } from '../backupService'
import { db } from '../db'

let routine: Routine
let tree: RoutineTree

beforeEach(async () => {
  await resetDb()
  ;({ routine, tree } = await seedRoutine())
})

/** A finished session with these answers. */
async function done(pains: Record<string, number>) {
  const session = await repos.sessions.start(routine.id, tree.days[0].id)
  await repos.sessions.finish(session.id, { pains })
  return session.id
}
const names = async () => (await repos.profile.injuries()).map((i) => [i.name, i.isActive])
const idOf = async (name: string) => (await repos.profile.injuries()).find((i) => i.name === name)!.id
const notes = async () => (await db.outbox.toArray()).map((o) => `${o.table}:${o.op}`)

describe('injuries', () => {
  test('on finishing, "Talón" and "Rodilla" go to their columns and custom ones to pains', async () => {
    expect(await repos.profile.addInjury(' Hombro ')).toBe('saved')
    const own = await idOf('Hombro')
    const id = await done({ heel: 3, knee: 0, [own]: 5 })
    expect(await db.sessions.get(id)).toMatchObject({ heelPain: 3, kneePain: 0, pains: { [own]: 5 } })
  })

  test('without rows, the fixed ones appear only if some session answered them, and opening the list writes nothing', async () => {
    expect(await names()).toEqual([])
    await done({ knee: 2 })
    const before = await db.outbox.count()
    expect(await names()).toEqual([['Rodilla', true]])
    expect(await db.outbox.count()).toBe(before)
    expect(await db.injuries.count()).toBe(0)
  })

  test('renaming or ceasing to ask about a fixed one creates its row', async () => {
    await done({ heel: 1, knee: 1 })
    expect(await repos.profile.renameInjury('heel', 'Tobillo')).toBe('saved')
    await repos.profile.setInjuryActive('knee', false)
    expect(await names()).toEqual([['Rodilla', false], ['Tobillo', true]])
    expect((await db.injuries.toArray()).map((i) => i.id).sort()).toEqual(['heel', 'knee'])
  })

  test('the name is not repeated among active ones, nor against virtual ones, on creating, renaming or reactivating', async () => {
    await done({ heel: 1 })
    expect(await repos.profile.addInjury('talon')).toBe('taken')
    expect(await repos.profile.addInjury('x'.repeat(41))).toBe('invalid')
    await repos.profile.addInjury('Codo')
    const elbow = await idOf('Codo')
    expect(await repos.profile.renameInjury(elbow, 'TALÓN')).toBe('taken')
    await repos.profile.setInjuryActive(elbow, false)
    expect(await repos.profile.addInjury('codo')).toBe('saved')
    expect(await repos.profile.setInjuryActive(elbow, true)).toBe('taken')
  })

  test('deleting along with its answers removes the column or key from all sessions and records them', async () => {
    await repos.profile.addInjury('Hombro')
    const own = await idOf('Hombro')
    const first = await done({ heel: 3, [own]: 5 })
    const second = await done({ [own]: 1 })
    await db.outbox.clear()
    expect(await repos.profile.answersOf(own)).toBe(2)

    await repos.profile.removeInjury(own)
    expect(await db.sessions.get(first)).toMatchObject({ heelPain: 3 })
    expect(await db.sessions.get(first)).not.toHaveProperty('pains')
    expect(await db.sessions.get(second)).not.toHaveProperty('pains')
    expect((await notes()).sort()).toEqual(['injuries:delete', 'sessions:put', 'sessions:put'])

    // a fixed one without a row: only the sessions
    await repos.profile.removeInjury('heel')
    expect(await db.sessions.get(first)).not.toHaveProperty('heelPain')
    expect(await names()).toEqual([])
  })

  test('an answer without an injury is not shown and stays saved', async () => {
    const id = await done({ 'no-existe': 4 })
    expect(await names()).toEqual([])
    expect(await db.sessions.get(id)).toMatchObject({ pains: { 'no-existe': 4 } })
  })
})

describe('bodyweight and marks', () => {
  test('one weight per day, and the newest first', async () => {
    await repos.profile.setWeight('2026-12-20', 80)
    await repos.profile.setWeight('2026-12-27', 82)
    await repos.profile.setWeight('2026-12-20', 79.5)
    expect((await repos.profile.weights()).map((w) => [w.id, w.kg])).toEqual([['2026-12-27', 82], ['2026-12-20', 79.5]])
  })

  test('deleting weights writes no 1RM', async () => {
    await repos.profile.setWeight('2026-12-20', 80)
    await repos.profile.setWeight('2026-12-27', 82)
    await repos.maxes.add({ exerciseName: 'Back Squat', weightKg: 30, source: 'manual', countsBody: true })
    const maxes = await db.exerciseMaxes.toArray()
    await db.outbox.clear()
    await repos.profile.removeWeight('2026-12-20')
    await repos.profile.removeAllWeights()
    expect(await db.bodyWeights.count()).toBe(0)
    expect(await db.exerciseMaxes.toArray()).toEqual(maxes)
    expect((await notes()).every((n) => n === 'bodyWeights:delete')).toBe(true)
    expect(maxes[0]).toMatchObject({ weightKg: 30, countsBody: true })
  })

  test("marking creates the row with the name's key and unmarking deletes those of the whole group", async () => {
    await repos.profile.setMarked('Dominadas', true)
    expect((await repos.profile.marks()).map((m) => m.id)).toEqual(['dominadas'])
    const at = '2026-12-01T10:00:00.000Z'
    await db.exerciseAliases.add({ id: 'dominadas', fromName: 'Dominadas', toName: 'Pull up', renamedAt: at, createdAt: at, updatedAt: at })
    await repos.profile.setMarked('Pull up', true)
    await repos.profile.setMarked('Pull up', false)
    expect(await repos.profile.marks()).toEqual([])
  })
})

describe('backup and transfer', () => {
  async function seedProfile() {
    await repos.profile.addInjury('Hombro')
    await repos.profile.setWeight('2026-12-20', 80)
    await repos.profile.setMarked('Dominadas', true)
    await repos.maxes.add({ exerciseName: 'Dominadas', weightKg: 0, source: 'manual', countsBody: true })
  }

  test('the new backup carries the three tables, pains and countsBody, and comes back the same', async () => {
    await seedProfile()
    await done({ [await idOf('Hombro')]: 2 })
    const backup = JSON.parse(JSON.stringify(await exportBackup()))
    expect(validateBackup(backup)).toMatchObject({ ok: true })
    await resetDb()
    await importBackup(backup)
    expect(await db.injuries.toArray()).toEqual(backup.injuries)
    expect(await db.bodyWeights.toArray()).toEqual(backup.bodyWeights)
    expect(await db.bodyweightExercises.toArray()).toEqual(backup.bodyweightExercises)
    expect((await db.sessions.toArray())[0].pains).toBeDefined()
    expect((await db.exerciseMaxes.toArray())[0].countsBody).toBe(true)
  })

  test('an old backup does not touch the new tables', async () => {
    await seedProfile()
    const { injuries: _i, bodyWeights: _w, bodyweightExercises: _m, ...old } = await exportBackup()
    await importBackup(JSON.parse(JSON.stringify(old)))
    expect([await db.injuries.count(), await db.bodyWeights.count(), await db.bodyweightExercises.count()]).toEqual([1, 1, 1])
  })

  test.each([
    ['injuries', { name: 1 }],
    ['bodyWeights', { kg: 0 }],
    ['bodyWeights', { day: 'ayer' }],
    ['bodyweightExercises', { exerciseName: null }],
    ['sessions', { pains: { x: 1.5 } }],
    ['exerciseMaxes', { countsBody: 'sí' }],
  ])('rejects an invalid row of %s: %j', async (table, change) => {
    await seedProfile()
    await done({})
    const backup = JSON.parse(JSON.stringify(await exportBackup()))
    Object.assign(backup[table][0], change)
    expect(validateBackup(backup)).toMatchObject({ ok: false })
  })

  test('with only profile data, adding it to the account is also offered', async () => {
    await resetDb()
    expect((await offerFor(db, 'a1')).free).toBeNull()
    await repos.profile.setWeight('2026-12-20', 80)
    expect((await offerFor(db, 'a1')).free).toEqual({ routines: 0, sessions: 0, sets: 0, profile: 1 })
  })
})
