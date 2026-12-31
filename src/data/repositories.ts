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
  importDraft(draft: RoutineDraft, name: string, durationWeeks?: number): Promise<Routine>   // stays active
  list(): Promise<Routine[]>
  getActiveTree(): Promise<RoutineTree | undefined>
  getTree(routineId: string): Promise<RoutineTree | undefined>
  activate(routineId: string): Promise<void>
  setDuration(routineId: string, weeks?: number): Promise<void>
  /** Chooses the week. With `cutAt`, the sessions finished up to that moment also stop counting. */
  setWeek(routineId: string, week: number, cutAt?: string): Promise<void>
  remove(routineId: string): Promise<void>
  /**
   * The deletion in "Mis rutinas": with an open session it throws `OpenSessionError` and the one in use is not
   * deleted.
   */
  removeSaved(routineId: string): Promise<'removed' | 'active'>
  getItem(itemId: string): Promise<RoutineItem | undefined>
  /**
   * Without `edit` it saves the row as is. With `edit` it respects what was not touched in the editor and, if the name
   * changed, it may return a question instead of saving.
   */
  updateItem(item: RoutineItem, edit?: ItemEdit): Promise<RenameResult>
  addItem(dayId: string, draft: ItemDraft, position: number): Promise<RoutineItem>
  removeItem(itemId: string): Promise<void>
  moveItem(itemId: string, toPosition: number): Promise<void>
  countDays(): Promise<Record<string, number>>                             // days per routine; one with none is not listed
}

/** The question needed before saving a new name. */
export type AskKind = Extract<RenameKind, 'ask' | 'reserved'>
export type ItemEdit = {
  /** Without this the name field was not touched and the saved one stays, even if it changed with the editor open. */
  name?: { openedWith: string; answer?: { kind: AskKind; same: boolean; current: string } }
  keepAlternatives?: boolean
}
/** An exercise of a routine that is going to change name. */
export type RenamePlace = { routineId: string; routine: string; day: string }
/** `maxKg` is the 1RM as read today; on a bodyweight exercise it is the added weight, and `totalKg` the total. */
export type NameStats = { sessions: number; maxKg?: number; totalKg?: number }
export type RenameQuestion = {
  kind: AskKind
  from: string
  to: string
  /** The current name of the exercise that already uses `to`. */
  current: string
  places: RenamePlace[]
  old: NameStats
  next: NameStats
  /** The 1RM that would apply on merging them. */
  joinedMaxKg?: number
  joinedTotalKg?: number
  /** One of the two counts bodyweight and the other does not. */
  mixedBody?: true
}
/** `changed`: the situation changed between the question and the answer, and nothing was written. */
export type RenameResult = { status: 'saved' } | { status: 'changed' } | { status: 'question'; question: RenameQuestion }

export interface AliasRepo {
  list(): Promise<ExerciseAlias[]>
  /** Separates again the previous name with key `key`. */
  separate(key: string): Promise<void>
}

export interface SessionRepo {
  getOpen(): Promise<Session | undefined>
  start(routineId: string, dayId: string): Promise<Session>              // fails if there is already an open one
  setOverrides(sessionId: string, o: SessionOverrides): Promise<void>
  /**
   * Finishes the session. If the last set was logged more than 3 hours ago (a forgotten open session),
   * `finishedAt` is that set's time and not the current one.
   */
  finish(sessionId: string, closing: { heelPain?: number; kneePain?: number; pains?: Record<string, number>; notes?: string }): Promise<void>
  /** Deletes a session. If it has sets and `withSets` is not requested, it throws an error and deletes nothing. */
  discard(sessionId: string, options?: { withSets?: boolean }): Promise<void>
  /**
   * Finished sessions, most recent first. Excludes those that finished without any set:
   * they do not count for the suggested day, each day's last time or the backup reminder.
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
  /** For prefilling: like `lastSessionLogs`, but not counting sets done without any value (those a run ticks). */
  lastValuedLogs(exerciseKey: string, excludeSessionId?: string): Promise<SetLog[]>
  doneInstead(itemName: string): Promise<Array<{ name: string; count: number }>>   // alternatives done instead
  allLogs(): Promise<SetLog[]>                                             // each exercise's, in time order
}

export interface MaxRepo {
  list(): Promise<ExerciseMax[]>
  forExercise(exerciseKey: string): Promise<ExerciseMax[]>                 // the current one first
  add(max: Pick<ExerciseMax, 'exerciseName' | 'weightKg' | 'source' | 'countsBody'>): Promise<ExerciseMax>
  remove(id: string): Promise<void>
}

export interface MetaRepo {
  get(key: string): Promise<string | undefined>
  set(key: string, value: string | undefined): Promise<void>
}

/** `count` is what there is now: it is asked for on activating the count or on changing the unit. */
export type StockDraft = { unit: string; dose: number; warnDays: number; count?: number }
export type ReminderDraft = {
  name: string; timeOfDay: string; days: number[]; isActive?: boolean
  /**
   * All the times; those that already existed bring their `slot`. Without it, `timeOfDay` changes only the main one.
   */
  times?: Array<{ slot?: string; time: string }>
  /** `null` turns off the count; without the field it stays as it was. */
  stock?: StockDraft | null
}
/** A reminder with its times and, if it keeps count, what is left (`stock` is absent until there is a count). */
export type ReminderView = { reminder: Reminder; times: ReminderTime[]; plan?: ReminderPlan; stock?: Stock }

export interface ReminderRepo {
  list(): Promise<Reminder[]>                                              // by time and then name
  get(id: string): Promise<Reminder | undefined>
  views(): Promise<ReminderView[]>                                         // by the first time and then name
  view(id: string): Promise<ReminderView | undefined>
  create(draft: ReminderDraft): Promise<Reminder>                          // active unless otherwise requested
  update(id: string, draft: ReminderDraft): Promise<void>
  setActive(id: string, isActive: boolean): Promise<void>
  remove(id: string): Promise<void>                                        // does not delete what was taken
  /** Marking it again changes nothing: the first time stays. */
  markTaken(reminderId: string, day: string, slot?: string): Promise<ReminderLog>
  undoTaken(reminderId: string, day: string, slot?: string): Promise<void>
  addStock(reminderId: string, amount: number): Promise<StockEvent>        // a purchase
  countStock(reminderId: string, amount: number): Promise<StockEvent>      // "I have this much"
  stockEvents(reminderId: string): Promise<StockEvent[]>                   // latest first
  removeStockEvent(eventId: string): Promise<void>
  logsForDay(day: string): Promise<ReminderLog[]>
  logsForMonth(month: string): Promise<ReminderLog[]>                      // "AAAA-MM"
  /** The reminders with something not uploaded, their own or from what was taken (also what was deleted). */
  unsyncedIds(): Promise<string[]>
}

export interface FoodRepo {
  entriesForDay(day: string): Promise<FoodEntry[]>
  entriesBetween(from: string, to: string): Promise<FoodEntry[]>              // both days included
  entry(id: string): Promise<FoodEntry | undefined>
  recentEntries(today: string): Promise<FoodEntry[]>                          // the last 90 days, for searching
  entriesOf(foodIds: readonly string[]): Promise<FoodEntry[]>                 // from any date
  hasEntries(): Promise<boolean>
  addEntry(data: EntryData & Pick<FoodEntry, 'day' | 'meal'>): Promise<FoodEntry>
  updateEntry(id: string, data: EntryData): Promise<void>                     // changes neither the day nor the meal
  removeEntry(id: string): Promise<void>
  customFoods(): Promise<CustomFood[]>
  customFood(id: string): Promise<CustomFood | undefined>
  saveCustomFood(data: CustomFoodData, id?: string): Promise<CustomFood>      // without `id` creates; with `id` replaces
  saveFoodForCode(data: CustomFoodData, code: string): Promise<CustomFood>    // creates or replaces `ean:<código>`
  removeCustomFood(id: string): Promise<void>
  goals(): Promise<CalorieGoal[]>
  setGoal(day: string, kcal?: number): Promise<void>                          // without `kcal`, from that day there is no goal
  marksForDay(day: string): Promise<FoodMark[]>                               // what was logged without a quantity
  marksBetween(from: string, to: string): Promise<FoodMark[]>
  mark(id: string): Promise<FoodMark | undefined>
  removeMark(id: string): Promise<void>
  addNoted(noted: NewNoted[]): Promise<void>                                  // all together and in that order, or nothing
}

/** Each change reads and writes in the same transaction, and if the row stays the same it does not write it. */
export interface DietRepo {
  list(): Promise<DietDay[]>                                                  // in their order
  get(id: string): Promise<DietDay | undefined>
  /** `dietId` and `optionId` set to `'new'` create; an id that is gone is an error. Returns where it ended up. */
  addItems(dietId: string, meal: FoodEntry['meal'], optionId: string, items: DietItem[]): Promise<string>
  addMeals(dietId: string, meals: DietDay['meals']): Promise<string>          // adds those options
  create(copyOf?: string): Promise<string>
  updateItem(id: string, item: DietItem): Promise<void>
  removeItem(id: string, itemId: string): Promise<void>                       // the empty option goes away
  setOptionName(id: string, optionId: string, name: string): Promise<void>
  removeOption(id: string, optionId: string): Promise<void>
  setName(id: string, name: string): Promise<void>
  toggleWeekday(id: string, weekday: number): Promise<void>                   // each day ends up in only one
  remove(id: string): Promise<void>
  note(): Promise<DietNote | undefined>
  setNote(text: string): Promise<void>
}

/** What is saved from "Ajustes": only what changed. `goal: null` is no goal. */
export type WaterSettingsChange = { goal?: number | null; sizes?: Sizes }

export interface WaterRepo {
  logsForDay(day: string): Promise<WaterLog[]>
  logsBetween(from: string, to: string): Promise<WaterLog[]>                  // both days included
  add(day: string, ml: number): Promise<WaterLog>
  remove(id: string): Promise<void>
  goals(): Promise<WaterGoal[]>                                               // with the sizes row
  saveSettings(day: string, change: WaterSettingsChange): Promise<void>       // `day`: from when the goal applies
}

/** What is logged about a run. */
export type RunData = Omit<Run, 'id' | 'createdAt' | 'updatedAt'>

export interface RunRepo {
  list(): Promise<Run[]>                                                      // most recent first
  get(id: string): Promise<Run | undefined>
  /**
   * With `tick`, also and in the same transaction, it marks that exercise's pending sets as done if the session is
   * still open. It does not start the rest timer.
   */
  save(data: RunData, tick?: { sessionId: string; itemId: string }): Promise<Run>
  update(id: string, data: RunData): Promise<void>                            // if it is gone, `RunGoneError`
  remove(id: string): Promise<void>                                           // does not touch the sets
}

/** `taken`: there is already an active one with that name. */
export type InjuryResult = 'saved' | 'taken' | 'invalid'

export interface ProfileRepo {
  /** All, also the ones not asked about; "Talón" and "Rodilla" even without a row, if they were ever answered. */
  injuries(): Promise<InjuryEntry[]>
  addInjury(name: string): Promise<InjuryResult>
  renameInjury(id: string, name: string): Promise<InjuryResult>
  setInjuryActive(id: string, isActive: boolean): Promise<InjuryResult>
  /** How many sessions answered it. */
  answersOf(id: string): Promise<number>
  /** Deletes it with all its answers. */
  removeInjury(id: string): Promise<void>
  weights(): Promise<BodyWeight[]>                                         // newest first
  setWeight(day: string, kg: number): Promise<void>
  removeWeight(day: string): Promise<void>
  removeAllWeights(): Promise<void>
  marks(): Promise<BodyweightExercise[]>
  /** Unmarking removes the marks of all the names the exercise had. */
  setMarked(exerciseName: string, marked: boolean): Promise<void>
}

/** What is saved of a lab report. */
export type LabData = Omit<LabReport, 'id' | 'createdAt' | 'updatedAt'>
/** A half-entered row. What a PDF adds does not travel on saving. */
export type LabDraftRow = Partial<LabResult> & PdfRowExtras & { id: string }
/**
 * The unfinished entry. With `reportId` it edits that lab report, and `baseUpdatedAt` is its `updatedAt` at the
 * start.
 */
export type LabDraft = {
  reportId?: string
  baseUpdatedAt?: string
  day?: string
  lab?: string
  note?: string
  source: LabSource
  results: LabDraftRow[]
  /**
   * The rows that "Usar los mismos renglones" added, as they ended up, and from which lab report; they do not travel
   * on saving.
   */
  copiedFrom?: { id: string; rows: LabResult[] }
  /** The copied units and ranges, to empty them if the lab changes. */
  copied?: CopiedRanges
  /** The lab they were copied with. */
  copiedLab?: string
  /** From an entry from a PDF: the sex chosen for the references and how many rows were read and merged. */
  sex?: SexChoice
  pdf?: PdfDraftInfo
}
/**
 * `report`: what happened to what is being edited. `new`: it is a new lab report; `same`: unchanged; `changed`: it
 * changed (maybe on another device); `gone`: it is no longer there and cannot be saved.
 */
export type LabDraftState = { draft: LabDraft; report: 'new' | 'same' | 'changed' | 'gone' }

export interface LabRepo {
  list(): Promise<LabReport[]>                                                // by sample date, newest first
  get(id: string): Promise<LabReport | undefined>
  save(data: LabData): Promise<LabReport>                                     // and discards the new lab report draft
  /**
   * `baseUpdatedAt`: the `updatedAt` that was edited on. If it is gone, `LabGoneError`; if it changed,
   * `LabChangedError` (to save one's own anyway, call again with the current `updatedAt`).
   */
  update(id: string, data: LabData, baseUpdatedAt: string): Promise<LabReport>
  remove(id: string): Promise<void>                                           // also from the internal copies and the draft
  /** `sync` runs first; if it does not work, `LabRemoveAllError` and nothing is deleted. */
  removeAll(sync: () => Promise<SyncOutcome>): Promise<void>
  draft(): Promise<LabDraftState | undefined>
  saveDraft(draft: LabDraft): Promise<void>                                   // replaces whatever there is; `LabGoneError` if what it edits is gone
  discardDraft(): Promise<void>
  blockedIds(): Promise<string[]>                                             // those the server rejected
}

export type Repos = {
  aliases: AliasRepo; routines: RoutineRepo; sessions: SessionRepo; history: HistoryRepo; maxes: MaxRepo; meta: MetaRepo; reminders: ReminderRepo; food: FoodRepo; water: WaterRepo; diet: DietRepo; runs: RunRepo
  profile: ProfileRepo; labs: LabRepo
}
