import { describe, expect, test } from 'vitest'
import { backupFileName, validateBackup, validateBackupText, type BackupV1 } from './backup'
import mainBackup from './fixtures/main-backup.json'
import shared from './fixtures/validation.json'

const stamp = { createdAt: '2026-10-20T10:00:00.000Z', updatedAt: '2026-10-20T10:00:00.000Z' }

function validBackup(): BackupV1 {
  return {
    app: 'app-gimnasio', version: 1, exportedAt: '2026-10-21T08:00:00.000Z',
    routines: [{ id: 'r1', ...stamp, name: 'Rutina', formatVersion: 1, durationWeeks: 6, isActive: true, activatedAt: '2026-10-20T10:00:00.000Z' }],
    routineDays: [{ id: 'd1', ...stamp, routineId: 'r1', position: 0, name: 'Lunes', title: 'Gym A', notice: 'Calentá' }],
    routineItems: [{
      id: 'i1', ...stamp, dayId: 'd1', position: 0, block: 'Fuerza', name: 'Back Squat', sets: 4, reps: '5', tempo: '30X0',
      targetLoad: '75 kg', restSeconds: 180, groupKey: 'A', notes: 'ok', alternatives: [{ name: 'Front Squat', note: 'si duele' }, { name: 'Goblet' }],
    }],
    sessions: [
      { id: 's1', ...stamp, routineId: 'r1', dayId: 'd1', startedAt: '2026-10-20T10:00:00.000Z', finishedAt: '2026-10-20T11:00:00.000Z', heelPain: 3, kneePain: 0, notes: 'bien', overrides: { swaps: { i1: 'Front Squat' }, joins: [['i1', 'i2']] } },
      { id: 's2', ...stamp, routineId: 'r1', dayId: 'd1', startedAt: '2026-10-21T10:00:00.000Z', overrides: { swaps: {}, joins: [] } },
    ],
    setLogs: [
      { id: 'l1', ...stamp, sessionId: 's1', itemId: 'i1', exerciseName: 'Front Squat', exerciseKey: 'front squat', setNumber: 1, weightKg: 72.5, reps: 5, doneAt: '2026-10-20T10:05:00.000Z' },
      { id: 'l2', ...stamp, sessionId: 's1', exerciseName: 'Plancha', exerciseKey: 'plancha', setNumber: 1, durationSeconds: 30, doneAt: '2026-10-20T10:20:00.000Z' },
    ],
    exerciseMaxes: [
      { id: 'm1', ...stamp, exerciseName: 'Front Squat', exerciseKey: 'front squat', weightKg: 82.5, source: 'manual', setAt: '2026-10-20T10:30:00.000Z' },
    ],
    reminders: [{ id: 'a1', ...stamp, name: 'Creatina 5 g', timeOfDay: '09:00', days: [1, 3, 5], isActive: true }],
    reminderLogs: [{ id: 'a1:2026-10-20', ...stamp, reminderId: 'a1', name: 'Creatina 5 g', day: '2026-10-20', takenAt: '2026-10-20T12:00:00.000Z', amount: 5, dayTimes: 2 }],
    reminderPlans: [{ id: 'a1', ...stamp, mainSlot: '', mainTime: '09:00', moreTimes: [{ slot: 'b', time: '21:00' }], unit: 'g', dose: 5, warnDays: 3 }],
    stockEvents: [{ id: 'a1:e1', ...stamp, reminderId: 'a1', kind: 'count', amount: 300, unit: 'g', day: '2026-10-20', happenedAt: '2026-10-20T11:00:00.000Z' }],
    foodEntries: [
      { id: 'f1', ...stamp, day: '2026-10-20', meal: 'lunch', foodId: 'arroz', name: 'Arroz', grams: 150, kcalPer100: 130, proteinPer100: 2.5, measure: 'g' },
      { id: 'f2', ...stamp, day: '2026-10-20', meal: 'dinner', foodId: 'huevo', name: 'Huevo', grams: 100, kcalPer100: 150, units: 2, unitName: 'unidad/unidades', measure: 'g' },
    ],
    customFoods: [{ id: 'c1', ...stamp, name: 'Barrita', basis: 'portion', kcal: 132, protein: 10, portionGrams: 30, measure: 'g' }],
    calorieGoals: [
      { id: '2026-10-20', ...stamp, day: '2026-10-20', kcal: 2200 },
      { id: '2026-10-21', ...stamp, day: '2026-10-21' },
    ],
    waterLogs: [{ id: 'w1', ...stamp, day: '2026-10-20', ml: 250 }],
    waterGoals: [
      { id: '0001-01-01', ...stamp, day: '0001-01-01', glassMl: 300, bottleMl: 750 },
      { id: '2026-10-20', ...stamp, day: '2026-10-20', ml: 2000 },
      { id: '2026-10-21', ...stamp, day: '2026-10-21' },
    ],
    exerciseAliases: [{ id: 'sentadila', ...stamp, fromName: 'Sentadila', toName: 'Sentadilla', renamedAt: '2026-10-20T10:40:00.000Z' }],
    injuries: [{ id: 'x1', ...stamp, name: 'Hombro', isActive: true }],
    bodyWeights: [{ id: '2026-10-20', ...stamp, day: '2026-10-20', kg: 80 }],
    bodyweightExercises: [{ id: 'dominadas', ...stamp, exerciseName: 'Dominadas' }],
    dietDays: [{ id: 'dd1', ...stamp, name: 'Mi dieta', position: 0, weekdays: [], meals: { breakfast: [{ id: 'o1', items: [
      { id: 'x1', name: 'Pan', foodId: 'pan', grams: 60, kcalPer100: 250, measure: 'g' }, { id: 'x2', name: 'Fruta' },
    ] }] } }],
    dietNotes: [{ id: 'pautas', ...stamp, text: 'De base: verduras.' }],
    foodMarks: [{ id: 'k1', ...stamp, day: '2026-10-20', meal: 'lunch', name: 'Fruta', itemId: 'x2' }],
    runs: [
      { id: 'c1', ...stamp, day: '2026-10-20', name: 'Ronda lunar', distanceMeters: 5000, durationSeconds: 1880, notes: 'suave' },
      { id: 'c2', ...stamp, day: '2026-10-21', name: 'Ronda solar', intervals: [{ distanceMeters: 400, durationSeconds: 105 }, {}], restSeconds: 90 },
    ],
    labReports: [{
      id: 'lab1', ...stamp, day: '2026-10-20', lab: 'Ficticio', note: 'nota', source: 'manual',
      results: [
        { id: 'res1', name: 'Glucosa', sample: 'sangre', valueText: '104', unit: 'mg/dL', refText: '70 a 110', labMark: 'H', labAlert: false },
        { id: 'res2', name: 'Leucocitos', sample: 'orina', valueText: 'No detectable' },
      ],
    }],
  }
}

function mutate(change: (b: Record<string, any>) => void): unknown {
  const copy = JSON.parse(JSON.stringify(validBackup()))
  change(copy)
  return copy
}

function parse(input: string): unknown {
  try { return JSON.parse(input) } catch { return input }
}

const NOT_BACKUP = 'Este archivo no es un respaldo de la app.'
const NEWER = 'Este respaldo es de una versión más nueva de la app. Actualizala e intentá de nuevo.'
const DAMAGED = 'El respaldo está incompleto o dañado. No se cambió nada.'

describe('validateBackup', () => {
  test('accepts a valid backup (also after a JSON round trip) and counts routines, sessions and sets', () => {
    const result = validateBackup(JSON.parse(JSON.stringify(validBackup())))
    expect(result).toEqual({ ok: true, backup: validBackup(), counts: { routines: 1, sessions: 2, sets: 2 } })
  })

  test('a finished session can point to a routine that no longer exists (they are kept when routines are deleted)', () => {
    const backup = validBackup()
    backup.sessions[0] = { ...backup.sessions[0], routineId: 'borrada', dayId: 'borrado' }
    expect(validateBackup(JSON.parse(JSON.stringify(backup))).ok).toBe(true)
  })

  test('accepts an empty backup', () => {
    const empty: BackupV1 = {
      ...validBackup(), routines: [], routineDays: [], routineItems: [], sessions: [], setLogs: [], exerciseMaxes: [], reminders: [], reminderLogs: [],
      foodEntries: [], customFoods: [], calorieGoals: [], waterLogs: [], waterGoals: [],
    }
    expect(validateBackup(empty)).toEqual({ ok: true, backup: empty, counts: { routines: 0, sessions: 0, sets: 0 } })
  })

  test('accepts a backup without the reminder lists (made before reminders existed)', () => {
    const { reminders: _r, reminderLogs: _l, ...old } = validBackup()
    expect(validateBackup(old).ok).toBe(true)
  })

  test.each([
    ['text that is not JSON', parse('texto que no es JSON'), NOT_BACKUP],
    ['{"app":"otra"}', parse('{"app":"otra"}'), NOT_BACKUP],
    ['an array', [], NOT_BACKUP],
    ['null', null, NOT_BACKUP],
    ['a number', 42, NOT_BACKUP],
    ['{"app":"app-gimnasio","version":2}', parse('{"app":"app-gimnasio","version":2}'), NEWER],
    ['a complete version 7 backup', mutate(b => { b.version = 7 }), NEWER],
    ['missing version', mutate(b => { delete b.version }), DAMAGED],
    ['version 0', mutate(b => { b.version = 0 }), DAMAGED],
    ['version as text', mutate(b => { b.version = '1' }), DAMAGED],
    ['backup with a session without id', mutate(b => { delete b.sessions[0].id }), DAMAGED],
    ['backup without the sets table', mutate(b => { delete b.setLogs }), DAMAGED],
    ['a table that is not an array', mutate(b => { b.routines = {} }), DAMAGED],
    ['missing exportedAt', mutate(b => { delete b.exportedAt }), DAMAGED],
    ['a row that is not an object', mutate(b => { b.routineDays = [null] }), DAMAGED],
    ['exercise with sets as text', mutate(b => { b.routineItems[0].sets = '4' }), DAMAGED],
    ['exercise without alternatives', mutate(b => { delete b.routineItems[0].alternatives }), DAMAGED],
    ['alternative without a name', mutate(b => { b.routineItems[0].alternatives = [{ note: 'x' }] }), DAMAGED],
    ['optional field with null', mutate(b => { b.sessions[0].heelPain = null }), DAMAGED],
    ['session without overrides', mutate(b => { delete b.sessions[0].overrides }), DAMAGED],
    ['malformed overrides.joins', mutate(b => { b.sessions[0].overrides.joins = ['i1'] }), DAMAGED],
    ['set without a time', mutate(b => { delete b.setLogs[0].doneAt }), DAMAGED],
    ['routine with isActive as text', mutate(b => { b.routines[0].isActive = 'si' }), DAMAGED],
    ['repeated ids in a table', mutate(b => { b.setLogs[1].id = 'l1' }), DAMAGED],
    ['two open sessions', mutate(b => { delete b.sessions[0].finishedAt }), DAMAGED],
    ['exportedAt with a date that does not exist', mutate(b => { b.exportedAt = 'ayer' }), DAMAGED],
    ['routine with invalid createdAt', mutate(b => { b.routines[0].createdAt = 'nunca' }), DAMAGED],
    ['routine with invalid activatedAt', mutate(b => { b.routines[0].activatedAt = '31/02/2026' }), DAMAGED],
    ['day with invalid updatedAt', mutate(b => { b.routineDays[0].updatedAt = '' }), DAMAGED],
    ['exercise with invalid createdAt', mutate(b => { b.routineItems[0].createdAt = 'xx' }), DAMAGED],
    ['session with invalid startedAt', mutate(b => { b.sessions[0].startedAt = 'xx' }), DAMAGED],
    ['session with invalid finishedAt', mutate(b => { b.sessions[0].finishedAt = 'xx' }), DAMAGED],
    ['set with invalid doneAt', mutate(b => { b.setLogs[0].doneAt = 'xx' }), DAMAGED],
    ['set with invalid createdAt', mutate(b => { b.setLogs[1].createdAt = 'xx' }), DAMAGED],
    ['open session of a routine that is not in the backup', mutate(b => { b.sessions[1].routineId = 'otra' }), DAMAGED],
    ['open session of a day that is not in the backup', mutate(b => { b.sessions[1].dayId = 'otro' }), DAMAGED],
    ['open session with a day of another routine', mutate(b => {
      b.routines.push({ ...b.routines[0], id: 'r2', isActive: false })
      b.routineDays.push({ ...b.routineDays[0], id: 'd2', routineId: 'r2' })
      b.sessions[1].dayId = 'd2'
    }), DAMAGED],
    ['1RM table that is not an array', mutate(b => { b.exerciseMaxes = null }), DAMAGED],
    ['1RM without weight', mutate(b => { delete b.exerciseMaxes[0].weightKg }), DAMAGED],
    ['1RM without exercise key', mutate(b => { delete b.exerciseMaxes[0].exerciseKey }), DAMAGED],
    ['1RM without source', mutate(b => { delete b.exerciseMaxes[0].source }), DAMAGED],
    ['1RM without date', mutate(b => { delete b.exerciseMaxes[0].setAt }), DAMAGED],
    ['two 1RMs with the same id', mutate(b => { b.exerciseMaxes.push(b.exerciseMaxes[0]) }), DAMAGED],
    ['food table that is not an array', mutate(b => { b.foodEntries = null }), DAMAGED],
    ['custom foods that are not an array', mutate(b => { b.customFoods = {} }), DAMAGED],
    ['entry without a day', mutate(b => { delete b.foodEntries[0].day }), DAMAGED],
    ['entry without a meal', mutate(b => { delete b.foodEntries[0].meal }), DAMAGED],
    ['entry without a food', mutate(b => { delete b.foodEntries[0].foodId }), DAMAGED],
    ['entry without a name', mutate(b => { delete b.foodEntries[0].name }), DAMAGED],
    ['entry without grams', mutate(b => { delete b.foodEntries[0].grams }), DAMAGED],
    ['entry without calories', mutate(b => { delete b.foodEntries[0].kcalPer100 }), DAMAGED],
    ['entry without a measure', mutate(b => { delete b.foodEntries[0].measure }), DAMAGED],
    ['unit name that is not text', mutate(b => { b.foodEntries[1].unitName = 2 }), DAMAGED],
    ['custom food without basis', mutate(b => { delete b.customFoods[0].basis }), DAMAGED],
    ['custom food without calories', mutate(b => { delete b.customFoods[0].kcal }), DAMAGED],
    ['goal without a day', mutate(b => { delete b.calorieGoals[0].day }), DAMAGED],
    ['two entries with the same id', mutate(b => { b.foodEntries.push(b.foodEntries[0]) }), DAMAGED],
    ['two goals for the same day', mutate(b => { b.calorieGoals.push(b.calorieGoals[0]) }), DAMAGED],
    ['glass without ml', mutate(b => { delete b.waterLogs[0].ml }), DAMAGED],
    ['glass of 0 ml', mutate(b => { b.waterLogs[0].ml = 0 }), DAMAGED],
    ['glass without a day', mutate(b => { delete b.waterLogs[0].day }), DAMAGED],
    ['glass size 0', mutate(b => { b.waterGoals[0].glassMl = 0 }), DAMAGED],
    ['two water goals for the same day', mutate(b => { b.waterGoals.push(b.waterGoals[1]) }), DAMAGED],
    ['two active routines', mutate(b => { b.routines.push({ ...b.routines[0], id: 'r2' }) }), DAMAGED],
    ['reminders that are not an array', mutate(b => { b.reminders = {} }), DAMAGED],
    ['taken logs set to null', mutate(b => { b.reminderLogs = null }), DAMAGED],
    ['reminder without isActive', mutate(b => { delete b.reminders[0].isActive }), DAMAGED],
    ['taken log without a reminder', mutate(b => { delete b.reminderLogs[0].reminderId }), DAMAGED],
    ['reminders with a repeated id', mutate(b => { b.reminders.push(b.reminders[0]) }), DAMAGED],
  ])('rejects %s', (_label, input, message) => {
    expect(validateBackup(input)).toEqual({ ok: false, message })
  })
})

test('a backup without the 1RM table is valid: it predates that table', () => {
  expect(validateBackup(mutate(b => { delete b.exerciseMaxes })).ok).toBe(true)
})

test('a backup without the previous names table is valid: it predates that table', () => {
  expect(validateBackup(mutate(b => { delete b.exerciseAliases })).ok).toBe(true)
})

test.each(['id', 'fromName', 'toName', 'renamedAt'])('rejects a previous name without %s', field => {
  expect(validateBackup(mutate(b => { delete b.exerciseAliases[0][field] })).ok).toBe(false)
})

test.each(['reminderPlans', 'stockEvents'])('a backup without the %s table is valid: it predates that table', table => {
  expect(validateBackup(mutate(b => { delete b[table] })).ok).toBe(true)
})

test('a reminder with extra times may leave out the stock tracking, and an old dose has no amount', () => {
  expect(validateBackup(mutate(b => {
    delete b.reminderPlans[0].unit
    delete b.reminderPlans[0].dose
    delete b.reminderPlans[0].warnDays
    delete b.reminderLogs[0].amount
    delete b.reminderLogs[0].dayTimes
  })).ok).toBe(true)
})

test.each([{ slot: 'b' }, { time: '21:00' }, { slot: 'b', time: '9:00' }, { slot: 1, time: '21:00' }, null, '21:00'])('rejects a malformed extra time: %j', extra => {
  expect(validateBackup(mutate(b => { b.reminderPlans[0].moreTimes = [extra] })).ok).toBe(false)
})

test.each(['manual', 'ia', 'pdf'])('a lab report with source %s is valid', source => {
  expect(validateBackup(mutate(b => { b.labReports[0].source = source })).ok).toBe(true)
})

test('a lab report with an unknown source is not valid', () => {
  expect(validateBackup(mutate(b => { b.labReports[0].source = 'foto' })).ok).toBe(false)
})

test('the source of a 1RM is free text, so that new values can be added', () => {
  expect(validateBackup(mutate(b => { b.exerciseMaxes[0].source = 'medido' })).ok).toBe(true)
})

test.each(['foodEntries', 'customFoods', 'calorieGoals', 'waterLogs', 'waterGoals'])('a backup without the %s table is valid: it predates that table', table => {
  expect(validateBackup(mutate(b => { delete b[table] })).ok).toBe(true)
})

test('the meal, the measure and the basis are free text, so that new values can be added', () => {
  expect(validateBackup(mutate(b => {
    b.foodEntries[0].meal = 'brunch'
    b.foodEntries[0].measure = 'oz'
    b.customFoods[0].basis = 'package'
    delete b.customFoods[0].portionGrams
  })).ok).toBe(true)
})

// `server/tests/test_validation.py` goes through the same list: the backup and the server accept the same things.
describe.each(Object.entries(shared))('same as the server: %s', (_kind, { campos: fieldNames, validos: valid, invalidos: invalid }) => {
  const fields = Object.entries(fieldNames).flatMap(([table, names]) => (names as string[]).map(field => [table, field]))
  test.each(fields)('%s.%s', (table, field) => {
    const withValue = (value: unknown) => mutate(b => {
      b[table][0][field] = value
      // two open sessions would make the backup fail for a different reason
      if (field === 'finishedAt') b.sessions[1].finishedAt = b.sessions[1].startedAt
    })
    for (const value of valid) expect([value, validateBackup(withValue(value)).ok]).toEqual([value, true])
    for (const value of invalid) expect([value, validateBackup(withValue(value)).ok]).toEqual([value, false])
  })
})

test('a backup made with the released version of the app (main branch) still imports', () => {
  const result = validateBackupText(JSON.stringify(mainBackup))
  expect(result.ok && result.counts).toEqual({ routines: 1, sessions: 2, sets: 2 })
})

describe('validateBackupText', () => {
  test('reads the file text and validates it; if it is not JSON, says it is not a backup', () => {
    expect(validateBackupText('texto que no es JSON')).toEqual({ ok: false, message: NOT_BACKUP })
    expect(validateBackupText('')).toEqual({ ok: false, message: NOT_BACKUP })
    expect(validateBackupText('nombre,ejercicio\r\nLunes,Squat')).toEqual({ ok: false, message: NOT_BACKUP })
    const ok = validateBackupText(JSON.stringify(validBackup()))
    expect(ok.ok && ok.counts).toEqual({ routines: 1, sessions: 2, sets: 2 })
  })

  test('tolerates a BOM at the start', () => {
    expect(validateBackupText('﻿' + JSON.stringify(validBackup())).ok).toBe(true)
  })
})

describe('backupFileName', () => {
  test('respaldo-gimnasio-YYYY-MM-DD.json with the local date', () => {
    expect(backupFileName(new Date(2026, 9, 21, 8, 30))).toBe('respaldo-gimnasio-2026-10-21.json')
    expect(backupFileName(new Date(2026, 0, 5, 23, 59))).toBe('respaldo-gimnasio-2026-01-05.json')
  })
})

describe('the diet in the backup', () => {
  const withDay = (change: (day: Record<string, any>) => void) => mutate((b) => change(b.dietDays[0]))
  const ok = (json: unknown) => validateBackup(json).ok
  const items = (day: Record<string, any>) => day.meals.breakfast[0].items

  test('an earlier backup has none of the three tables', () => {
    expect(ok(mutate((b) => { delete b.dietDays; delete b.dietNotes; delete b.foodMarks }))).toBe(true)
  })

  test('accepts texts and amounts above the screen limits, and an empty or full list of weekdays', () => {
    expect(ok(withDay((d) => {
      d.name = 'x'.repeat(200)
      d.weekdays = [1, 2, 3, 4, 5, 6, 7]
      d.meals.breakfast[0].items = Array.from({ length: 250 }, (_, i) => ({ id: `i${i}`, name: 'y'.repeat(300) }))
    }))).toBe(true)
    expect(ok(mutate((b) => { b.dietNotes[0].text = 'z'.repeat(9000) }))).toBe(true)
  })

  test.each<[string, (day: Record<string, any>) => void]>([
    ['a line with only part of the quantity', (d) => { delete items(d)[0].measure }],
    ['grams without a food', (d) => { items(d)[1].grams = 10 }],
    ['units on a line without a quantity', (d) => { items(d)[1].units = 1 }],
    ['zero grams', (d) => { items(d)[0].grams = 0 }],
    ['negative kcal', (d) => { items(d)[0].kcalPer100 = -1 }],
    ['a line without id', (d) => { delete items(d)[1].id }],
    ['an option without lines', (d) => { delete d.meals.breakfast[0].items }],
    ['a weekday 8', (d) => { d.weekdays = [8] }],
    ['a repeated day', (d) => { d.weekdays = [2, 2] }],
    ['without meals', (d) => { delete d.meals }],
  ])('rejects %s', (_name, change) => {
    expect(ok(withDay(change))).toBe(false)
  })
})

describe('runs in the backup', () => {
  const ok = (json: unknown) => validateBackup(json).ok
  const withRun = (change: (run: Record<string, any>) => void) => mutate((b) => change(b.runs[1]))

  test('an earlier backup does not include them', () => {
    expect(ok(mutate((b) => { delete b.runs }))).toBe(true)
  })

  test('accepts more than a hundred intervals: the screen limits do not apply here', () => {
    expect(ok(withRun((r) => { r.intervals = Array.from({ length: 101 }, () => ({ distanceMeters: 100 })) }))).toBe(true)
  })

  test.each<[string, (run: Record<string, any>) => void]>([
    ['an empty list of intervals', (r) => { r.intervals = [] }],
    ['intervals that are not a list', (r) => { r.intervals = {} }],
    ['an interval that is not an object', (r) => { r.intervals = [400] }],
    ['meters with decimals', (r) => { r.intervals[0].distanceMeters = 1.5 }],
    ['seconds as text', (r) => { r.intervals[0].durationSeconds = '105' }],
    ['a null inside', (r) => { r.intervals[0].distanceMeters = null }],
    ['a day that does not exist', (r) => { r.day = '2026-02-30' }],
    ['without a name', (r) => { delete r.name }],
  ])('rejects %s', (_name, change) => {
    expect(ok(withRun(change))).toBe(false)
  })
})
