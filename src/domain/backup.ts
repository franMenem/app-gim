import type { Routine, RoutineDay, RoutineItem, Session, SetLog } from './types'

export type BackupV1 = {
  app: 'app-gimnasio'; version: 1; exportedAt: string
  routines: Routine[]; routineDays: RoutineDay[]; routineItems: RoutineItem[]; sessions: Session[]; setLogs: SetLog[]
}

export type BackupValidation =
  | { ok: true; backup: BackupV1; counts: { routines: number; sessions: number; sets: number } }
  | { ok: false; message: string }

const NOT_A_BACKUP = 'Este archivo no es un respaldo de la app.'
const NEWER_VERSION = 'Este respaldo es de una versión más nueva de la app. Actualizala e intentá de nuevo.'
const DAMAGED = 'El respaldo está incompleto o dañado. No se cambió nada.'

type Obj = Record<string, unknown>
type Check = (value: unknown) => boolean

const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const str: Check = v => typeof v === 'string'
const num: Check = v => typeof v === 'number' && Number.isFinite(v)
/** Texto con una fecha que `Date.parse` entiende (las fechas se guardan en ISO 8601). */
const date: Check = v => typeof v === 'string' && !Number.isNaN(Date.parse(v))
const bool: Check = v => typeof v === 'boolean'
const arrayOf = (item: Check): Check => v => Array.isArray(v) && v.every(item)
const objectOf = (item: Check): Check => v => isObject(v) && Object.values(v).every(item)
const shape = (required: Record<string, Check>, optional: Record<string, Check> = {}): Check => v => {
  if (!isObject(v)) return false
  if (!Object.entries(required).every(([key, check]) => check(v[key]))) return false
  // un campo opcional puede faltar, pero si está tiene que ser del tipo correcto (null no vale: JSON no guarda undefined)
  return Object.entries(optional).every(([key, check]) => !(key in v) || check(v[key]))
}

const STAMP = { id: str, createdAt: date, updatedAt: date }

const ROW_CHECKS = {
  routines: shape({ ...STAMP, name: str, formatVersion: num, isActive: bool }, { durationWeeks: num, activatedAt: date }),
  routineDays: shape({ ...STAMP, routineId: str, position: num, name: str }, { title: str, notice: str }),
  routineItems: shape(
    { ...STAMP, dayId: str, position: num, block: str, name: str, sets: num, reps: str, alternatives: arrayOf(shape({ name: str }, { note: str })) },
    { tempo: str, targetLoad: str, restSeconds: num, groupKey: str, notes: str },
  ),
  sessions: shape(
    { ...STAMP, routineId: str, dayId: str, startedAt: date, overrides: shape({ swaps: objectOf(str), joins: arrayOf(arrayOf(str)) }) },
    { finishedAt: date, heelPain: num, kneePain: num, notes: str },
  ),
  setLogs: shape(
    { ...STAMP, sessionId: str, exerciseName: str, exerciseKey: str, setNumber: num, doneAt: date },
    { itemId: str, weightKg: num, reps: num, durationSeconds: num },
  ),
} satisfies Record<string, Check>

const TABLES = Object.keys(ROW_CHECKS) as Array<keyof typeof ROW_CHECKS>

export function validateBackup(json: unknown): BackupValidation {
  if (!isObject(json) || json.app !== 'app-gimnasio') return { ok: false, message: NOT_A_BACKUP }
  if (typeof json.version === 'number' && json.version > 1) return { ok: false, message: NEWER_VERSION }
  if (json.version !== 1 || !date(json.exportedAt)) return { ok: false, message: DAMAGED }

  for (const table of TABLES) {
    const rows = json[table]
    if (!Array.isArray(rows) || !rows.every(ROW_CHECKS[table])) return { ok: false, message: DAMAGED }
    if (new Set(rows.map(r => (r as Obj).id)).size !== rows.length) return { ok: false, message: DAMAGED }
  }

  const backup = json as unknown as BackupV1
  const openSessions = backup.sessions.filter(s => s.finishedAt === undefined).length
  const activeRoutines = backup.routines.filter(r => r.isActive).length
  if (openSessions > 1 || activeRoutines > 1) return { ok: false, message: DAMAGED }

  // la sesión abierta (si hay) tiene que poder retomarse: su rutina y su día tienen que estar en el mismo respaldo
  const open = backup.sessions.find(s => s.finishedAt === undefined)
  if (open) {
    const day = backup.routineDays.find(d => d.id === open.dayId)
    if (!backup.routines.some(r => r.id === open.routineId) || !day || day.routineId !== open.routineId) {
      return { ok: false, message: DAMAGED }
    }
  }

  return { ok: true, backup, counts: { routines: backup.routines.length, sessions: backup.sessions.length, sets: backup.setLogs.length } }
}

/** Igual que `validateBackup` pero partiendo del texto del archivo (tolera BOM). Si no es JSON, no es un respaldo. */
export function validateBackupText(text: string): BackupValidation {
  try {
    return validateBackup(JSON.parse(text.replace(/^﻿/, '')))
  } catch {
    return { ok: false, message: NOT_A_BACKUP }
  }
}

/** `respaldo-gimnasio-AAAA-MM-DD.json`, con la fecha local. */
export function backupFileName(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `respaldo-gimnasio-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`
}
