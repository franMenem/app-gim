import { isCalendarDay, isReminderName, isTimeOfDay, isWeekdays } from './reminders'
import { isDose } from './stock'
import type {
  BodyWeight, BodyweightExercise, Injury,
  CalorieGoal, CustomFood, ExerciseAlias, ExerciseMax, FoodEntry, Reminder, ReminderLog, ReminderPlan, Routine, RoutineDay, RoutineItem, Session, SetLog,
  StockEvent, WaterGoal, WaterLog, DietDay, DietNote, FoodMark, Run,
} from './types'
import type { LabReport } from './labs/types'

export type BackupV1 = {
  app: 'app-gimnasio'; version: 1; exportedAt: string
  routines: Routine[]; routineDays: RoutineDay[]; routineItems: RoutineItem[]; sessions: Session[]; setLogs: SetLog[]
  /** Falta en los respaldos de antes de los RM. */
  exerciseMaxes?: ExerciseMax[]
  /** Faltan en los respaldos de antes de los avisos. */
  reminders?: Reminder[]; reminderLogs?: ReminderLog[]
  /** Faltan en los respaldos de antes de Comida; cada una por separado. */
  foodEntries?: FoodEntry[]; customFoods?: CustomFood[]; calorieGoals?: CalorieGoal[]
  /** Falta en los respaldos de antes de poder renombrar ejercicios. */
  exerciseAliases?: ExerciseAlias[]
  /** Faltan en los respaldos de antes de las varias horas y la cuenta de suplementos. */
  reminderPlans?: ReminderPlan[]; stockEvents?: StockEvent[]
  /** Faltan en los respaldos de antes del agua; cada una por separado. */
  waterLogs?: WaterLog[]; waterGoals?: WaterGoal[]
  /** Faltan en los respaldos de antes de la dieta. */
  dietDays?: DietDay[]; dietNotes?: DietNote[]; foodMarks?: FoodMark[]
  /** Falta en los respaldos de antes de las carreras. */
  runs?: Run[]
  /** Falta en los respaldos de antes de los análisis. */
  labReports?: LabReport[]
  /** Faltan en los respaldos de antes del perfil. */
  injuries?: Injury[]; bodyWeights?: BodyWeight[]; bodyweightExercises?: BodyweightExercise[]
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
/** Los enteros del servidor (32 bits). */
const int: Check = v => Number.isInteger(v) && (v as number) >= -(2 ** 31) && (v as number) < 2 ** 31
/** Fecha y hora ISO 8601 completa, con segundos y huso; la misma forma que exige el servidor (`STAMP_FORM`). */
const STAMP_FORM = /^([1-9]\d{3})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,9})?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/
const date: Check = v => {
  const found = typeof v === 'string' ? STAMP_FORM.exec(v) : null
  // el día tiene que existir en ese mes: `Date.parse` deja pasar el 31 de abril
  return found !== null && Number(found[3]) <= new Date(Date.UTC(Number(found[1]), Number(found[2]), 0)).getUTCDate()
}
const positive: Check = v => num(v) && (v as number) > 0
const notNegative: Check = v => num(v) && (v as number) >= 0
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
const oneOf = (...values: string[]): Check => v => values.includes(v as string)

/** Solo la forma: los topes de largo y de cantidad los ponen la pantalla y el servidor. */
const labResult = shape(
  { id: str, name: str, sample: oneOf('sangre', 'orina', 'otra'), valueText: str },
  { unit: str, refText: str, labMark: str, labAlert: bool },
)

/** Con cantidad van el alimento, los gramos, las kcal y la medida; sin cantidad, ninguno de esos ni lo demás. */
const QUANTITY = ['foodId', 'grams', 'kcalPer100', 'measure']
const dietItemShape = shape(
  { id: str, name: str },
  { foodId: str, grams: positive, kcalPer100: notNegative, proteinPer100: notNegative, units: positive, unitName: str, measure: str },
)
const dietItem: Check = v => dietItemShape(v)
  && (QUANTITY.every(key => key in (v as Obj)) || ![...QUANTITY, 'proteinPer100', 'units', 'unitName'].some(key => key in (v as Obj)))
/** De 0 a 7 días, sin repetir: no es `isWeekdays`, que es de los avisos y pide al menos uno. */
const dietWeekdays: Check = v => Array.isArray(v) && v.every(d => Number.isInteger(d) && d >= 1 && d <= 7) && new Set(v).size === v.length

const ROW_CHECKS = {
  routines: shape({ ...STAMP, name: str, formatVersion: int, isActive: bool }, { durationWeeks: int, activatedAt: date, currentWeek: int, weekCutAt: date }),
  routineDays: shape({ ...STAMP, routineId: str, position: int, name: str }, { title: str, notice: str }),
  routineItems: shape(
    { ...STAMP, dayId: str, position: int, block: str, name: str, sets: int, reps: str, alternatives: arrayOf(shape({ name: str }, { note: str })) },
    { tempo: str, targetLoad: str, restSeconds: int, groupKey: str, notes: str },
  ),
  sessions: shape(
    { ...STAMP, routineId: str, dayId: str, startedAt: date, overrides: shape({ swaps: objectOf(str), joins: arrayOf(arrayOf(str)) }) },
    { finishedAt: date, heelPain: int, kneePain: int, notes: str, week: int, pains: objectOf(int) },
  ),
  setLogs: shape(
    { ...STAMP, sessionId: str, exerciseName: str, exerciseKey: str, setNumber: int, doneAt: date },
    { itemId: str, weightKg: num, reps: int, durationSeconds: int },
  ),
  exerciseMaxes: shape({ ...STAMP, exerciseName: str, exerciseKey: str, weightKg: num, source: str, setAt: date }, { countsBody: bool }),
  reminders: shape({ ...STAMP, name: isReminderName, timeOfDay: isTimeOfDay, days: isWeekdays, isActive: bool }),
  reminderLogs: shape({ ...STAMP, reminderId: str, name: isReminderName, day: isCalendarDay, takenAt: date }, { amount: isDose, dayTimes: int }),
  reminderPlans: shape(
    { ...STAMP, mainSlot: str, mainTime: isTimeOfDay, moreTimes: arrayOf(shape({ slot: str, time: isTimeOfDay })) },
    { removedTimes: arrayOf(isTimeOfDay), unit: str, dose: isDose, warnDays: int },
  ),
  stockEvents: shape({ ...STAMP, reminderId: str, kind: str, amount: notNegative, unit: str, day: isCalendarDay, happenedAt: date }),
  // los límites de las pantallas no van acá: un cambio futuro no tiene que trabar filas viejas
  foodEntries: shape(
    { ...STAMP, day: isCalendarDay, meal: str, foodId: str, name: str, grams: positive, kcalPer100: notNegative, measure: str },
    { proteinPer100: notNegative, units: positive, unitName: str },
  ),
  customFoods: shape(
    { ...STAMP, name: str, basis: str, kcal: notNegative, measure: str },
    { protein: notNegative, portionGrams: positive },
  ),
  calorieGoals: shape({ ...STAMP, day: isCalendarDay }, { kcal: notNegative }),
  exerciseAliases: shape({ ...STAMP, fromName: str, toName: str, renamedAt: date }),
  waterLogs: shape({ ...STAMP, day: isCalendarDay, ml: positive }),
  waterGoals: shape({ ...STAMP, day: isCalendarDay }, { ml: positive, glassMl: positive, bottleMl: positive }),
  dietDays: shape({
    ...STAMP, name: str, position: int, weekdays: dietWeekdays,
    meals: objectOf(arrayOf(shape({ id: str, items: arrayOf(dietItem) }, { name: str }))),
  }),
  dietNotes: shape({ ...STAMP, text: str }),
  foodMarks: shape({ ...STAMP, day: isCalendarDay, meal: str, name: str, itemId: str }),
  runs: shape(
    { ...STAMP, day: isCalendarDay, name: str },
    { distanceMeters: int, durationSeconds: int, intervals: v => Array.isArray(v) && v.length > 0 && v.every(shape({}, { distanceMeters: int, durationSeconds: int })), restSeconds: int, notes: str },
  ),
  labReports: shape(
    { ...STAMP, day: isCalendarDay, source: oneOf('manual', 'ia', 'pdf'), results: arrayOf(labResult) },
    { lab: str, note: str },
  ),
  injuries: shape({ ...STAMP, name: str, isActive: bool }),
  bodyWeights: shape({ ...STAMP, day: isCalendarDay, kg: positive }),
  bodyweightExercises: shape({ ...STAMP, exerciseName: str }),
} satisfies Record<string, Check>

const TABLES = Object.keys(ROW_CHECKS) as Array<keyof typeof ROW_CHECKS>
/** Tablas sumadas después: un respaldo anterior no las trae. */
const OPTIONAL: ReadonlySet<string> = new Set([
  'exerciseMaxes', 'reminders', 'reminderLogs', 'foodEntries', 'customFoods', 'calorieGoals', 'exerciseAliases', 'reminderPlans', 'stockEvents',
  'waterLogs', 'waterGoals', 'injuries', 'bodyWeights', 'bodyweightExercises',
  'dietDays', 'dietNotes', 'foodMarks', 'runs', 'labReports',
])

export function validateBackup(json: unknown): BackupValidation {
  if (!isObject(json) || json.app !== 'app-gimnasio') return { ok: false, message: NOT_A_BACKUP }
  if (typeof json.version === 'number' && json.version > 1) return { ok: false, message: NEWER_VERSION }
  if (json.version !== 1 || !date(json.exportedAt)) return { ok: false, message: DAMAGED }

  for (const table of TABLES) {
    if (OPTIONAL.has(table) && !(table in json)) continue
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
