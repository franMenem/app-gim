export type Alternative = { name: string; note?: string }
type Stamped = { id: string; createdAt: string; updatedAt: string }
export type Routine = Stamped & { name: string; formatVersion: 1; durationWeeks?: number; isActive: boolean; activatedAt?: string
  /** The chosen week; it does not change by itself. Sessions finished up to `weekCutAt` do not count for any week. */
  currentWeek?: number; weekCutAt?: string }
export type RoutineDay = Stamped & { routineId: string; position: number; name: string; title?: string; notice?: string }
export type RoutineItem = Stamped & { dayId: string; position: number; block: string; name: string; sets: number; reps: string;
  tempo?: string; targetLoad?: string; restSeconds?: number; groupKey?: string; notes?: string; alternatives: Alternative[] }
export type RoutineTree = { routine: Routine; days: Array<RoutineDay & { items: RoutineItem[] }> }
export type ItemDraft = Omit<RoutineItem, keyof Stamped | 'dayId' | 'position'>
export type RoutineDraft = { days: Array<{ name: string; title?: string; notice?: string; items: ItemDraft[] }> }
export type SessionOverrides = { swaps: Record<string, string>; joins: string[][] }
export type Session = Stamped & { routineId: string; dayId: string; startedAt: string; finishedAt?: string;
  heelPain?: number; kneePain?: number; notes?: string; overrides: SessionOverrides
  /** The routine week shown when it was finished; absent if unfinished, or if the routine does not use weeks. */
  week?: number
  /** The pain of the user's own injuries, by id (see `domain/pains.ts`); "Talón" and "Rodilla" go in their columns. */
  pains?: Record<string, number> }
export type SetLog = Stamped & { sessionId: string; itemId?: string; exerciseName: string; exerciseKey: string; setNumber: number;
  weightKg?: number; reps?: number; durationSeconds?: number; doneAt: string }
export type ExerciseMax = Stamped & { exerciseName: string; exerciseKey: string; weightKg: number; source: 'manual' | 'estimated'; setAt: string
  /** `weightKg` is always the added weight; with the flag, the bodyweight of the day of `setAt` counts too. */
  countsBody?: boolean }
/** A rename: the `id` is the key of the old name and `renamedAt` orders the changes (see `domain/aliases.ts`). */
export type ExerciseAlias = Stamped & { fromName: string; toName: string; renamedAt: string }
/** `timeOfDay` is "HH:MM" and `days` goes from 1 (Monday) to 7 (Sunday). */
export type Reminder = Stamped & { name: string; timeOfDay: string; days: number[]; isActive: boolean }
/**
 * A reminder's extra times and, with `unit`, `dose` and `warnDays`, the count of what is left. The `id` is the
 * reminder's and it exists only if needed (see `planNeeded`). `mainSlot` identifies the main time and `mainTime` is the
 * one that was saved with it: it serves to resolve two rows that arrived out of step. `removedTimes` are the main times
 * already deleted: one that a lagging device writes into the reminder again does not count.
 */
export type ReminderPlan = Stamped & { mainSlot: string; mainTime: string; moreTimes: Array<{ slot: string; time: string }>;
  removedTimes?: string[]; unit?: string; dose?: number; warnDays?: number }
/** A movement in a supplement's count: it is not edited. `id` is `<reminderId>:<uuid>`. */
export type StockEvent = Stamped & { reminderId: string; kind: 'count' | 'add'; amount: number; unit: string; day: string; happenedAt: string }
/**
 * What was taken: `id` is `<reminderId>:<day>`, plus `:<slot>` for an extra time. `day` is "AAAA-MM-DD",
 * `name` what the reminder was called when it was marked, `amount` the dose at that moment and `dayTimes` how many
 * times of day it had that day.
 */
export type ReminderLog = Stamped & { reminderId: string; name: string; day: string; takenAt: string; amount?: number; dayTimes?: number }
export type FoodEntry = Stamped & { day: string; meal: 'breakfast' | 'lunch' | 'snack' | 'dinner'; foodId: string; name: string;
  grams: number; kcalPer100: number; proteinPer100?: number; units?: number; unitName?: string; measure: 'g' | 'ml' }
/**
 * `kcal` and `protein` are per 100 g or per serving, according to `basis`; with 'portion', `portionGrams` is needed.
 */
export type CustomFood = Stamped & { name: string; basis: 'hundred' | 'portion'; kcal: number; protein?: number;
  portionGrams?: number; measure: 'g' | 'ml' }
/** The `id` is the day. Without `kcal`, there is no goal from that day on. */
export type CalorieGoal = Stamped & { day: string; kcal?: number }
/** A glass or a bottle of water. It is not edited: it is deleted. */
export type WaterLog = Stamped & { day: string; ml: number }
/** The `id` is the day: with `ml` it is the goal from that day on. The `SIZES_ID` row carries only the sizes. */
export type WaterGoal = Stamped & { day: string; ml?: number; glassMl?: number; bottleMl?: number }
/** With an amount: `foodId`, `grams`, `kcalPer100` and `measure` all go. Without an amount: none of them. */
export type DietItem = { id: string; name: string; foodId?: string; grams?: number; kcalPer100?: number
  proteinPer100?: number; units?: number; unitName?: string; measure?: 'g' | 'ml' }
export type DietOption = { id: string; name?: string; items: DietItem[] }
/** A day type of the diet. `weekdays`: 1 Monday .. 7 Sunday; it may be empty. */
export type DietDay = Stamped & { name: string; position: number; weekdays: number[]
  meals: Partial<Record<FoodEntry['meal'], DietOption[]>> }
/** The guidelines: a single row, with `id` 'pautas'. */
export type DietNote = Stamped & { text: string }
/** Something logged without an amount: it has no calories. */
export type FoodMark = Stamped & { day: string; meal: FoodEntry['meal']; name: string; itemId: string }
/** One interval; what was not entered is absent. */
export type RunInterval = { distanceMeters?: number; durationSeconds?: number }
/**
 * A run. Continuous: `distanceMeters` and `durationSeconds`. By intervals: `intervals`, in order, and the totals come
 * from them (see `domain/run.ts`). `day` is "AAAA-MM-DD".
 */
export type Run = Stamped & { day: string; name: string; distanceMeters?: number; durationSeconds?: number
  intervals?: RunInterval[]; restSeconds?: number; notes?: string }
export type Injury = Stamped & { name: string; isActive: boolean }
/** The `id` is the day ("AAAA-MM-DD"). */
export type BodyWeight = Stamped & { day: string; kg: number }
/** A bodyweight exercise; the `id` is the key of its name. */
export type BodyweightExercise = Stamped & { exerciseName: string }
