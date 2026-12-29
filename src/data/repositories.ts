import type { EntryData } from '../domain/food/amount'
import type { CustomFoodData } from '../domain/food/customFood'
import type { RenameKind } from '../domain/rename'
import type { InjuryEntry } from '../domain/pains'
import type {
  BodyWeight, BodyweightExercise,
  CalorieGoal, CustomFood, ExerciseAlias, ExerciseMax, FoodEntry, ItemDraft, Reminder, ReminderLog, Routine, RoutineDraft, RoutineItem, RoutineTree, Session,
  SessionOverrides, SetLog,
} from '../domain/types'

export interface RoutineRepo {
  importDraft(draft: RoutineDraft, name: string, durationWeeks?: number): Promise<Routine>   // queda activa
  list(): Promise<Routine[]>
  getActiveTree(): Promise<RoutineTree | undefined>
  getTree(routineId: string): Promise<RoutineTree | undefined>
  activate(routineId: string): Promise<void>
  setDuration(routineId: string, weeks?: number): Promise<void>
  /** Elige la semana. Con `cutAt`, además, las sesiones terminadas hasta ese momento dejan de contar. */
  setWeek(routineId: string, week: number, cutAt?: string): Promise<void>
  remove(routineId: string): Promise<void>
  getItem(itemId: string): Promise<RoutineItem | undefined>
  /**
   * Sin `edit` guarda la fila tal cual. Con `edit` respeta lo que no se tocó en el editor y, si cambió el nombre,
   * puede devolver una pregunta en vez de guardar.
   */
  updateItem(item: RoutineItem, edit?: ItemEdit): Promise<RenameResult>
  addItem(dayId: string, draft: ItemDraft, position: number): Promise<RoutineItem>
  removeItem(itemId: string): Promise<void>
  moveItem(itemId: string, toPosition: number): Promise<void>
  countDays(): Promise<Record<string, number>>                             // días por rutina; la que no tiene ninguno no está
}

/** La pregunta que hace falta antes de guardar un nombre nuevo. */
export type AskKind = Extract<RenameKind, 'ask' | 'reserved'>
export type ItemEdit = {
  /** Sin esto no se tocó el campo nombre y queda el guardado, aunque haya cambiado con el editor abierto. */
  name?: { openedWith: string; answer?: { kind: AskKind; same: boolean } }
  keepAlternatives?: boolean
}
/** Un ejercicio de una rutina que va a cambiar de nombre. */
export type RenamePlace = { routineId: string; routine: string; day: string }
/** `maxKg` es el RM como se lee hoy; en un ejercicio con peso corporal es el lastre, y `totalKg` el total. */
export type NameStats = { sessions: number; maxKg?: number; totalKg?: number }
export type RenameQuestion = {
  kind: AskKind
  from: string
  to: string
  /** El nombre actual del ejercicio que ya usa `to`. */
  current: string
  places: RenamePlace[]
  old: NameStats
  next: NameStats
  /** El RM que valdría al juntarlos. */
  joinedMaxKg?: number
  joinedTotalKg?: number
}
/** `changed`: la situación cambió entre la pregunta y la respuesta, y no se escribió nada. */
export type RenameResult = { status: 'saved' } | { status: 'changed' } | { status: 'question'; question: RenameQuestion }

export interface AliasRepo {
  list(): Promise<ExerciseAlias[]>
  /** Vuelve a separar el nombre anterior de clave `key`. */
  separate(key: string): Promise<void>
}

export interface SessionRepo {
  getOpen(): Promise<Session | undefined>
  start(routineId: string, dayId: string): Promise<Session>              // falla si ya hay una abierta
  setOverrides(sessionId: string, o: SessionOverrides): Promise<void>
  /**
   * Termina la sesión. Si la última serie se registró hace más de 3 horas (sesión olvidada abierta),
   * `finishedAt` es la hora de esa serie y no la actual.
   */
  finish(sessionId: string, closing: { heelPain?: number; kneePain?: number; pains?: Record<string, number>; notes?: string }): Promise<void>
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
  allLogs(): Promise<SetLog[]>                                             // las de cada ejercicio, en orden de hora
}

export interface MaxRepo {
  list(): Promise<ExerciseMax[]>
  forExercise(exerciseKey: string): Promise<ExerciseMax[]>                 // el vigente primero
  add(max: Pick<ExerciseMax, 'exerciseName' | 'weightKg' | 'source' | 'countsBody'>): Promise<ExerciseMax>
  remove(id: string): Promise<void>
}

export interface MetaRepo {
  get(key: string): Promise<string | undefined>
  set(key: string, value: string | undefined): Promise<void>
}

export type ReminderDraft = { name: string; timeOfDay: string; days: number[]; isActive?: boolean }

export interface ReminderRepo {
  list(): Promise<Reminder[]>                                              // por hora y después nombre
  get(id: string): Promise<Reminder | undefined>
  create(draft: ReminderDraft): Promise<Reminder>                          // queda activo salvo que se pida lo contrario
  update(id: string, draft: ReminderDraft): Promise<void>
  setActive(id: string, isActive: boolean): Promise<void>
  remove(id: string): Promise<void>                                        // no borra lo tomado
  /** Marcarlo de nuevo no cambia nada: queda la primera hora. */
  markTaken(reminderId: string, day: string): Promise<ReminderLog>
  undoTaken(reminderId: string, day: string): Promise<void>
  logsForDay(day: string): Promise<ReminderLog[]>
  logsForMonth(month: string): Promise<ReminderLog[]>                      // "AAAA-MM"
  /** Los avisos con algo sin subir, propio o de lo tomado (también lo borrado). */
  unsyncedIds(): Promise<string[]>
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

/** `taken`: ya hay una activa con ese nombre. */
export type InjuryResult = 'saved' | 'taken' | 'invalid'

export interface ProfileRepo {
  /** Todas, también las que no se preguntan; Talón y Rodilla aunque no tengan fila, si alguna vez se respondieron. */
  injuries(): Promise<InjuryEntry[]>
  addInjury(name: string): Promise<InjuryResult>
  renameInjury(id: string, name: string): Promise<InjuryResult>
  setInjuryActive(id: string, isActive: boolean): Promise<InjuryResult>
  /** Cuántas sesiones la respondieron. */
  answersOf(id: string): Promise<number>
  /** La borra con todas sus respuestas. */
  removeInjury(id: string): Promise<void>
  weights(): Promise<BodyWeight[]>                                         // el más nuevo primero
  setWeight(day: string, kg: number): Promise<void>
  removeWeight(day: string): Promise<void>
  removeAllWeights(): Promise<void>
  marks(): Promise<BodyweightExercise[]>
  /** Desmarcar saca las marcas de todos los nombres que tuvo el ejercicio. */
  setMarked(exerciseName: string, marked: boolean): Promise<void>
}

export type Repos = {
  aliases: AliasRepo; routines: RoutineRepo; sessions: SessionRepo; history: HistoryRepo; maxes: MaxRepo; meta: MetaRepo; reminders: ReminderRepo; food: FoodRepo
  profile: ProfileRepo
}
