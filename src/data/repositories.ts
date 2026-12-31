import type { EntryData } from '../domain/food/amount'
import type { CustomFoodData } from '../domain/food/customFood'
import type { ReminderTime } from '../domain/reminders'
import type { RenameKind } from '../domain/rename'
import type { Stock } from '../domain/stock'
import type { NewNoted } from '../domain/food/diet'
import type { InjuryEntry } from '../domain/pains'
import type { CopiedRanges } from '../domain/labs/copy'
import type { PdfDraftInfo, PdfRowExtras, SexChoice } from '../domain/labs/pdf'
import type { LabReport, LabResult, LabSource } from '../domain/labs/types'
import type { SyncOutcome } from './sync/protocol'
import type {
  BodyWeight, BodyweightExercise,
  CalorieGoal, CustomFood, DietDay, DietItem, DietNote, ExerciseAlias, ExerciseMax, FoodEntry, FoodMark, ItemDraft, Reminder, ReminderLog, ReminderPlan, Routine,
  RoutineDraft, RoutineItem, RoutineTree, Session, SessionOverrides, SetLog, StockEvent, WaterGoal, WaterLog, Run,
} from '../domain/types'
import type { Sizes } from '../domain/water'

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
  /** El borrado de Mis rutinas: con una sesión abierta lanza `OpenSessionError` y la que está en uso no se borra. */
  removeSaved(routineId: string): Promise<'removed' | 'active'>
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
  name?: { openedWith: string; answer?: { kind: AskKind; same: boolean; current: string } }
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
  /** Uno de los dos cuenta el peso corporal y el otro no. */
  mixedBody?: true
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
  /** Para precargar: como `lastSessionLogs`, pero sin contar las series hechas sin ningún valor (las que tilda una carrera). */
  lastValuedLogs(exerciseKey: string, excludeSessionId?: string): Promise<SetLog[]>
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

/** `count` es lo que hay ahora: se pide al activar la cuenta o al cambiar la unidad. */
export type StockDraft = { unit: string; dose: number; warnDays: number; count?: number }
export type ReminderDraft = {
  name: string; timeOfDay: string; days: number[]; isActive?: boolean
  /** Todas las horas; las que ya existían traen su `slot`. Sin ella, `timeOfDay` cambia solo la principal. */
  times?: Array<{ slot?: string; time: string }>
  /** `null` apaga la cuenta; sin el campo queda como estaba. */
  stock?: StockDraft | null
}
/** Un aviso con sus horas y, si lleva la cuenta, lo que queda (`stock` falta hasta que haya un conteo). */
export type ReminderView = { reminder: Reminder; times: ReminderTime[]; plan?: ReminderPlan; stock?: Stock }

export interface ReminderRepo {
  list(): Promise<Reminder[]>                                              // por hora y después nombre
  get(id: string): Promise<Reminder | undefined>
  views(): Promise<ReminderView[]>                                         // por la primera hora y después nombre
  view(id: string): Promise<ReminderView | undefined>
  create(draft: ReminderDraft): Promise<Reminder>                          // queda activo salvo que se pida lo contrario
  update(id: string, draft: ReminderDraft): Promise<void>
  setActive(id: string, isActive: boolean): Promise<void>
  remove(id: string): Promise<void>                                        // no borra lo tomado
  /** Marcarlo de nuevo no cambia nada: queda la primera hora. */
  markTaken(reminderId: string, day: string, slot?: string): Promise<ReminderLog>
  undoTaken(reminderId: string, day: string, slot?: string): Promise<void>
  addStock(reminderId: string, amount: number): Promise<StockEvent>        // una compra
  countStock(reminderId: string, amount: number): Promise<StockEvent>      // "tengo esto"
  stockEvents(reminderId: string): Promise<StockEvent[]>                   // lo último primero
  removeStockEvent(eventId: string): Promise<void>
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
  entriesOf(foodIds: readonly string[]): Promise<FoodEntry[]>                 // de cualquier fecha
  hasEntries(): Promise<boolean>
  addEntry(data: EntryData & Pick<FoodEntry, 'day' | 'meal'>): Promise<FoodEntry>
  updateEntry(id: string, data: EntryData): Promise<void>                     // no cambia ni el día ni la comida
  removeEntry(id: string): Promise<void>
  customFoods(): Promise<CustomFood[]>
  customFood(id: string): Promise<CustomFood | undefined>
  saveCustomFood(data: CustomFoodData, id?: string): Promise<CustomFood>      // sin `id` crea; con `id` reemplaza
  saveFoodForCode(data: CustomFoodData, code: string): Promise<CustomFood>    // crea o reemplaza `ean:<código>`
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

/** Lo que se guarda desde Ajustes: solo lo que cambió. `goal: null` es sin objetivo. */
export type WaterSettingsChange = { goal?: number | null; sizes?: Sizes }

export interface WaterRepo {
  logsForDay(day: string): Promise<WaterLog[]>
  logsBetween(from: string, to: string): Promise<WaterLog[]>                  // los dos días incluidos
  add(day: string, ml: number): Promise<WaterLog>
  remove(id: string): Promise<void>
  goals(): Promise<WaterGoal[]>                                               // con la fila de los tamaños
  saveSettings(day: string, change: WaterSettingsChange): Promise<void>       // `day`: desde cuándo vale el objetivo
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

/** Lo que se guarda de un análisis. */
export type LabData = Omit<LabReport, 'id' | 'createdAt' | 'updatedAt'>
/** Un renglón a medio cargar. Lo que suma un PDF no viaja al guardar. */
export type LabDraftRow = Partial<LabResult> & PdfRowExtras & { id: string }
/** La carga sin terminar. Con `reportId` edita ese análisis, y `baseUpdatedAt` es su `updatedAt` al empezar. */
export type LabDraft = {
  reportId?: string
  baseUpdatedAt?: string
  day?: string
  lab?: string
  note?: string
  source: LabSource
  results: LabDraftRow[]
  /** Los renglones que sumó "Usar los mismos renglones", como quedaron, y de qué análisis; no viajan al guardar. */
  copiedFrom?: { id: string; rows: LabResult[] }
  /** Las unidades y rangos copiados, para vaciarlos si cambia el laboratorio. */
  copied?: CopiedRanges
  /** El laboratorio con el que se copiaron. */
  copiedLab?: string
  /** De una carga desde un PDF: el sexo elegido para las referencias y cuántos renglones se leyeron y juntaron. */
  sex?: SexChoice
  pdf?: PdfDraftInfo
}
/**
 * `report`: qué pasó con lo que edita. `new`: es un análisis nuevo; `same`: sigue igual; `changed`: cambió (quizás en
 * otro dispositivo); `gone`: ya no está y no se puede guardar.
 */
export type LabDraftState = { draft: LabDraft; report: 'new' | 'same' | 'changed' | 'gone' }

export interface LabRepo {
  list(): Promise<LabReport[]>                                                // por fecha de extracción, el más nuevo primero
  get(id: string): Promise<LabReport | undefined>
  save(data: LabData): Promise<LabReport>                                     // y descarta el borrador de análisis nuevo
  /**
   * `baseUpdatedAt`: el `updatedAt` sobre el que se editó. Si ya no está, `LabGoneError`; si cambió,
   * `LabChangedError` (para guardar lo propio igual, volver a llamar con el `updatedAt` actual).
   */
  update(id: string, data: LabData, baseUpdatedAt: string): Promise<LabReport>
  remove(id: string): Promise<void>                                           // también de las copias internas y el borrador
  /** `sync` corre antes; si no sale, `LabRemoveAllError` y no se borra nada. */
  removeAll(sync: () => Promise<SyncOutcome>): Promise<void>
  draft(): Promise<LabDraftState | undefined>
  saveDraft(draft: LabDraft): Promise<void>                                   // reemplaza el que haya; `LabGoneError` si ya no está lo que edita
  discardDraft(): Promise<void>
  blockedIds(): Promise<string[]>                                             // los que el servidor rechazó
}

export type Repos = {
  aliases: AliasRepo; routines: RoutineRepo; sessions: SessionRepo; history: HistoryRepo; maxes: MaxRepo; meta: MetaRepo; reminders: ReminderRepo; food: FoodRepo; water: WaterRepo; diet: DietRepo; runs: RunRepo
  profile: ProfileRepo; labs: LabRepo
}
