import { describe, expect, test } from 'vitest'
import { backupFileName, validateBackup, validateBackupText, type BackupV1 } from './backup'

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
  test('acepta un respaldo válido (también después de pasar por JSON) y cuenta rutinas, sesiones y series', () => {
    const result = validateBackup(JSON.parse(JSON.stringify(validBackup())))
    expect(result).toEqual({ ok: true, backup: validBackup(), counts: { routines: 1, sessions: 2, sets: 2 } })
  })

  test('acepta un respaldo vacío', () => {
    const empty: BackupV1 = { ...validBackup(), routines: [], routineDays: [], routineItems: [], sessions: [], setLogs: [] }
    expect(validateBackup(empty)).toEqual({ ok: true, backup: empty, counts: { routines: 0, sessions: 0, sets: 0 } })
  })

  test.each([
    ['texto que no es JSON', parse('texto que no es JSON'), NOT_BACKUP],
    ['{"app":"otra"}', parse('{"app":"otra"}'), NOT_BACKUP],
    ['un arreglo', [], NOT_BACKUP],
    ['null', null, NOT_BACKUP],
    ['un número', 42, NOT_BACKUP],
    ['{"app":"app-gimnasio","version":2}', parse('{"app":"app-gimnasio","version":2}'), NEWER],
    ['un respaldo de versión 7 completo', mutate(b => { b.version = 7 }), NEWER],
    ['versión ausente', mutate(b => { delete b.version }), DAMAGED],
    ['versión 0', mutate(b => { b.version = 0 }), DAMAGED],
    ['versión como texto', mutate(b => { b.version = '1' }), DAMAGED],
    ['respaldo con una sesión sin id', mutate(b => { delete b.sessions[0].id }), DAMAGED],
    ['respaldo sin la tabla de series', mutate(b => { delete b.setLogs }), DAMAGED],
    ['tabla que no es arreglo', mutate(b => { b.routines = {} }), DAMAGED],
    ['exportedAt ausente', mutate(b => { delete b.exportedAt }), DAMAGED],
    ['fila que no es objeto', mutate(b => { b.routineDays = [null] }), DAMAGED],
    ['ejercicio con series en texto', mutate(b => { b.routineItems[0].sets = '4' }), DAMAGED],
    ['ejercicio sin alternativas', mutate(b => { delete b.routineItems[0].alternatives }), DAMAGED],
    ['alternativa sin nombre', mutate(b => { b.routineItems[0].alternatives = [{ note: 'x' }] }), DAMAGED],
    ['campo opcional con null', mutate(b => { b.sessions[0].heelPain = null }), DAMAGED],
    ['sesión sin overrides', mutate(b => { delete b.sessions[0].overrides }), DAMAGED],
    ['overrides.joins mal formado', mutate(b => { b.sessions[0].overrides.joins = ['i1'] }), DAMAGED],
    ['serie sin hora', mutate(b => { delete b.setLogs[0].doneAt }), DAMAGED],
    ['rutina con isActive en texto', mutate(b => { b.routines[0].isActive = 'si' }), DAMAGED],
    ['ids repetidos en una tabla', mutate(b => { b.setLogs[1].id = 'l1' }), DAMAGED],
    ['dos sesiones abiertas', mutate(b => { delete b.sessions[0].finishedAt }), DAMAGED],
    ['dos rutinas activas', mutate(b => { b.routines.push({ ...b.routines[0], id: 'r2' }) }), DAMAGED],
  ])('rechaza %s', (_label, input, message) => {
    expect(validateBackup(input)).toEqual({ ok: false, message })
  })
})

describe('validateBackupText', () => {
  test('lee el texto del archivo y valida; si no es JSON dice que no es un respaldo', () => {
    expect(validateBackupText('texto que no es JSON')).toEqual({ ok: false, message: NOT_BACKUP })
    expect(validateBackupText('')).toEqual({ ok: false, message: NOT_BACKUP })
    expect(validateBackupText('nombre,ejercicio\r\nLunes,Squat')).toEqual({ ok: false, message: NOT_BACKUP })
    const ok = validateBackupText(JSON.stringify(validBackup()))
    expect(ok.ok && ok.counts).toEqual({ routines: 1, sessions: 2, sets: 2 })
  })

  test('tolera un BOM al inicio', () => {
    expect(validateBackupText('﻿' + JSON.stringify(validBackup())).ok).toBe(true)
  })
})

describe('backupFileName', () => {
  test('respaldo-gimnasio-AAAA-MM-DD.json con la fecha local', () => {
    expect(backupFileName(new Date(2026, 9, 21, 8, 30))).toBe('respaldo-gimnasio-2026-10-21.json')
    expect(backupFileName(new Date(2026, 0, 5, 23, 59))).toBe('respaldo-gimnasio-2026-01-05.json')
  })
})
