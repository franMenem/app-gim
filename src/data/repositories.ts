import type { EntryData } from '../domain/food/amount'
import type { CustomFoodData } from '../domain/food/customFood'
import type { RenameKind } from '../domain/rename'
import type { NewNoted } from '../domain/food/diet'
import type {
  CalorieGoal, CustomFood, ExerciseAlias, ExerciseMax, FoodEntry, ItemDraft, Reminder, ReminderLog, Routine, RoutineDraft, RoutineItem, RoutineTree, Session,
  SessionOverrides, SetLog, Run, DietDay, DietItem, DietNote, FoodMark } from '../domain/types'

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
export type NameStats = { sessions: number; maxKg?: number }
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
  allLogs(): Promise<SetLog[]>                                             // las de cada ejercicio, en orden de hora
}

export interface MaxRepo {
  list(): Promise<ExerciseMax[]>
  forExercise(exerciseKey: string): Promise<ExerciseMax[]>                 // el vigente primero
  add(max: Pick<ExerciseMax, 'exerciseName' | 'weightKg' | 'source'>): Promise<ExerciseMax>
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
  marksForDay(day: string): Promise<FoodMark[]>                               // lo anotado sin cantidad
  marksBetween(from: string, to: string): Promise<FoodMark[]>
  mark(id: string): Promise<FoodMark | undefined>
  removeMark(id: string): Promise<void>
  addNoted(noted: NewNoted[]): Promise<void>                                  // todo junto y en ese orden, o nada
}

/** Cada cambio lee y escribe en la misma transacción, y si la fila queda igual no la escribe. */
export interface DietRepo {
  list(): Promise<DietDay[]>                                                  // en su orden
  get(id: string): Promise<DietDay | undefined>
  /** `dietId` y `optionId` en `'new'` crean; un id que ya no está es un error. Devuelve dónde quedó. */
  addItems(dietId: string, meal: FoodEntry['meal'], optionId: string, items: DietItem[]): Promise<string>
  addMeals(dietId: string, meals: DietDay['meals']): Promise<string>          // suma esas opciones
  create(copyOf?: string): Promise<string>
  updateItem(id: string, item: DietItem): Promise<void>
  removeItem(id: string, itemId: string): Promise<void>                       // la opción vacía se va
  setOptionName(id: string, optionId: string, name: string): Promise<void>
  removeOption(id: string, optionId: string): Promise<void>
  setName(id: string, name: string): Promise<void>
  toggleWeekday(id: string, weekday: number): Promise<void>                   // cada día queda en uno solo
  remove(id: string): Promise<void>
  note(): Promise<DietNote | undefined>
  setNote(text: string): Promise<void>
}

/** Lo que se anota de una carrera. */
export type RunData = Omit<Run, 'id' | 'createdAt' | 'updatedAt'>

export interface RunRepo {
  list(): Promise<Run[]>                                                      // la más reciente primero
  get(id: string): Promise<Run | undefined>
  /**
   * Con `tick`, además y en la misma transacción, da por hechas las series pendientes de ese ejercicio si la sesión sigue
   * abierta. No arranca el descanso.
   */
  save(data: RunData, tick?: { sessionId: string; itemId: string }): Promise<Run>
  update(id: string, data: RunData): Promise<void>                            // si ya no está, `RunGoneError`
  remove(id: string): Promise<void>                                           // no toca las series
}

export type Repos = {
  aliases: AliasRepo; routines: RoutineRepo; sessions: SessionRepo; history: HistoryRepo; maxes: MaxRepo; meta: MetaRepo; reminders: ReminderRepo; food: FoodRepo; diet: DietRepo; runs: RunRepo
}
