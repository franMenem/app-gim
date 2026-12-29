import type { EntryData } from '../domain/food/amount'
import type { CustomFoodData } from '../domain/food/customFood'
import type {
  CalorieGoal, CustomFood, FoodEntry, ItemDraft, Routine, RoutineDraft, RoutineItem, RoutineTree, Session, SessionOverrides, SetLog,
} from '../domain/types'

export interface RoutineRepo {
  importDraft(draft: RoutineDraft, name: string, durationWeeks?: number): Promise<Routine>   // queda activa
  list(): Promise<Routine[]>
  getActiveTree(): Promise<RoutineTree | undefined>
  getTree(routineId: string): Promise<RoutineTree | undefined>
  activate(routineId: string): Promise<void>
  setDuration(routineId: string, weeks?: number): Promise<void>
  remove(routineId: string): Promise<void>
  getItem(itemId: string): Promise<RoutineItem | undefined>
  updateItem(item: RoutineItem): Promise<void>
  addItem(dayId: string, draft: ItemDraft, position: number): Promise<RoutineItem>
  removeItem(itemId: string): Promise<void>
  moveItem(itemId: string, toPosition: number): Promise<void>
  countDays(): Promise<Record<string, number>>                             // días por rutina; la que no tiene ninguno no está
}

export interface SessionRepo {
  getOpen(): Promise<Session | undefined>
  start(routineId: string, dayId: string): Promise<Session>              // falla si ya hay una abierta
  setOverrides(sessionId: string, o: SessionOverrides): Promise<void>
  /**
   * Termina la sesión. Si la última serie se registró hace más de 3 horas (sesión olvidada abierta),
   * `finishedAt` es la hora de esa serie y no la actual.
   */
  finish(sessionId: string, closing: { heelPain?: number; kneePain?: number; notes?: string }): Promise<void>
  /** Borra una sesión. Si tiene series y no se pide `withSets`, lanza un error y no borra nada. */
  discard(sessionId: string, options?: { withSets?: boolean }): Promise<void>
  /**
   * Sesiones terminadas, la más reciente primero. Excluye las que terminaron sin ninguna serie:
   * no cuentan para el día sugerido, la última vez de cada día ni el recordatorio de respaldo.
   */
  listFinished(routineId?: string): Promise<Session[]>
  logSet(log: Omit<SetLog, 'id' | 'createdAt' | 'updatedAt' | 'exerciseKey'>): Promise<SetLog>
  updateSet(log: SetLog): Promise<void>
  removeSet(logId: string): Promise<void>
  logsForSession(sessionId: string): Promise<SetLog[]>
}

export interface HistoryRepo {
  logsForExercise(exerciseKey: string): Promise<SetLog[]>
  lastSessionLogs(exerciseKey: string, excludeSessionId?: string): Promise<SetLog[]>
  doneInstead(itemName: string): Promise<Array<{ name: string; count: number }>>   // alternativas hechas en su lugar
}

export interface MetaRepo {
  get(key: string): Promise<string | undefined>
  set(key: string, value: string | undefined): Promise<void>
}

export interface FoodRepo {
  entriesForDay(day: string): Promise<FoodEntry[]>
  entriesBetween(from: string, to: string): Promise<FoodEntry[]>              // los dos días incluidos
  entry(id: string): Promise<FoodEntry | undefined>
  recentEntries(today: string): Promise<FoodEntry[]>                          // los últimos 90 días, para buscar
  hasEntries(): Promise<boolean>
  addEntry(data: EntryData & Pick<FoodEntry, 'day' | 'meal'>): Promise<FoodEntry>
  updateEntry(id: string, data: EntryData): Promise<void>                     // no cambia ni el día ni la comida
  removeEntry(id: string): Promise<void>
  customFoods(): Promise<CustomFood[]>
  customFood(id: string): Promise<CustomFood | undefined>
  saveCustomFood(data: CustomFoodData, id?: string): Promise<CustomFood>      // sin `id` crea; con `id` reemplaza
  removeCustomFood(id: string): Promise<void>
  goals(): Promise<CalorieGoal[]>
  setGoal(day: string, kcal?: number): Promise<void>                          // sin `kcal`, desde ese día no hay objetivo
}

export type Repos = { routines: RoutineRepo; sessions: SessionRepo; history: HistoryRepo; meta: MetaRepo; food: FoodRepo }
