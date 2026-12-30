import Dexie, { type Table } from 'dexie'
import type {
  BodyWeight, BodyweightExercise, Injury,
  CalorieGoal, CustomFood, DietDay, DietNote, ExerciseAlias, ExerciseMax, FoodEntry, FoodMark, Reminder, ReminderLog, ReminderPlan, Routine, RoutineDay, RoutineItem,
  Session, SetLog, StockEvent, WaterGoal, WaterLog, Run,
} from '../domain/types'
import type { LabReport } from '../domain/labs/types'
import { activeAccount, dbNameFor, GUEST_DB } from './accounts/device'
import { annotateExisting, type OutboxRow, type SnapshotRow } from './sync/track'

export type MetaRow = { key: string; value: string }

/**
 * Base local de la app. Esquema de la sección 7 del spec.
 * Nota: IndexedDB no admite booleanos ni `undefined` como claves de índice, así que los registros con
 * `isActive` o con `finishedAt` vacío no entran en esos índices; las consultas por "activa" o "abierta"
 * se resuelven filtrando (hay pocas filas).
 */
export class GymDb extends Dexie {
  routines!: Table<Routine, string>
  routineDays!: Table<RoutineDay, string>
  routineItems!: Table<RoutineItem, string>
  sessions!: Table<Session, string>
  setLogs!: Table<SetLog, string>
  exerciseMaxes!: Table<ExerciseMax, string>
  reminders!: Table<Reminder, string>
  reminderLogs!: Table<ReminderLog, string>
  reminderPlans!: Table<ReminderPlan, string>
  stockEvents!: Table<StockEvent, string>
  foodEntries!: Table<FoodEntry, string>
  customFoods!: Table<CustomFood, string>
  calorieGoals!: Table<CalorieGoal, string>
  exerciseAliases!: Table<ExerciseAlias, string>
  waterLogs!: Table<WaterLog, string>
  waterGoals!: Table<WaterGoal, string>
  dietDays!: Table<DietDay, string>
  dietNotes!: Table<DietNote, string>
  foodMarks!: Table<FoodMark, string>
  runs!: Table<Run, string>
  labReports!: Table<LabReport, string>
  injuries!: Table<Injury, string>
  bodyWeights!: Table<BodyWeight, string>
  bodyweightExercises!: Table<BodyweightExercise, string>
  meta!: Table<MetaRow, string>
  outbox!: Table<OutboxRow, string>
  snapshots!: Table<SnapshotRow, string>

  constructor(name = GUEST_DB) {
    super(name)
    this.version(1).stores({
      routines: 'id, isActive',
      routineDays: 'id, routineId',
      routineItems: 'id, dayId',
      sessions: 'id, finishedAt, dayId',
      setLogs: 'id, sessionId, [exerciseKey+doneAt]',
      meta: 'key',
    })
    // cambios por subir y copias de seguridad; lo que ya había queda anotado para subirse
    this.version(2).stores({ outbox: 'key', snapshots: 'id' }).upgrade(annotateExisting)
    // no hay que tocar el cursor: su clave cambia con las tablas que se sincronizan (ver `CURSOR_KEY`)
    this.version(3).stores({ exerciseMaxes: 'id, exerciseKey' })
    this.version(4).stores({ reminders: 'id', reminderLogs: 'id, day' })
    this.version(5).stores({ foodEntries: 'id, day', customFoods: 'id', calorieGoals: 'id' })
    this.version(6).stores({ exerciseAliases: 'id' })
    this.version(7).stores({ reminderPlans: 'id', stockEvents: 'id, reminderId' })
    this.version(8).stores({ waterLogs: 'id, day', waterGoals: 'id' })
    this.version(9).stores({ injuries: 'id', bodyWeights: 'id', bodyweightExercises: 'id' })
    this.version(10).stores({ dietDays: 'id', dietNotes: 'id', foodMarks: 'id, day' })
    this.version(11).stores({ runs: 'id, day' })
    this.version(12).stores({ labReports: 'id, day' })
  }
}

/** La sesión sin terminar, si hay (nunca más de una). `finishedAt` vacío no entra en el índice: se filtra. */
export const findOpenSession = (db: GymDb) => db.sessions.filter(s => !s.finishedAt).first()

/**
 * La base se elige al cargar: cambiar de cuenta recarga la página. Los pedidos llevan esta misma cuenta, leída una
 * sola vez para que no puedan quedar distintas.
 */
export const dbAccount = activeAccount()
export const db = new GymDb(dbNameFor(dbAccount))
