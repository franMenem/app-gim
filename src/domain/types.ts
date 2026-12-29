export type Alternative = { name: string; note?: string }
type Stamped = { id: string; createdAt: string; updatedAt: string }
export type Routine = Stamped & { name: string; formatVersion: 1; durationWeeks?: number; isActive: boolean; activatedAt?: string
  /** La semana elegida; no cambia sola. Las sesiones terminadas hasta `weekCutAt` no cuentan para ninguna semana. */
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
  /** La semana de la rutina que se veía al terminarla; sin terminar, o si la rutina no usa semanas, no está. */
  week?: number }
export type SetLog = Stamped & { sessionId: string; itemId?: string; exerciseName: string; exerciseKey: string; setNumber: number;
  weightKg?: number; reps?: number; durationSeconds?: number; doneAt: string }
export type ExerciseMax = Stamped & { exerciseName: string; exerciseKey: string; weightKg: number; source: 'manual' | 'estimated'; setAt: string }
/** Un renombre: el `id` es la clave del nombre viejo y `renamedAt` ordena los cambios (ver `domain/aliases.ts`). */
export type ExerciseAlias = Stamped & { fromName: string; toName: string; renamedAt: string }
/** `timeOfDay` es "HH:MM" y `days` va de 1 (lunes) a 7 (domingo). */
export type Reminder = Stamped & { name: string; timeOfDay: string; days: number[]; isActive: boolean }
/** Lo tomado: `id` es `<reminderId>:<day>`, `day` es "AAAA-MM-DD" y `name`, el que tenía el aviso al marcarlo. */
export type ReminderLog = Stamped & { reminderId: string; name: string; day: string; takenAt: string }
export type FoodEntry = Stamped & { day: string; meal: 'breakfast' | 'lunch' | 'snack' | 'dinner'; foodId: string; name: string;
  grams: number; kcalPer100: number; proteinPer100?: number; units?: number; unitName?: string; measure: 'g' | 'ml' }
/** `kcal` y `protein` son por 100 g o por porción, según `basis`; con 'portion' hace falta `portionGrams`. */
export type CustomFood = Stamped & { name: string; basis: 'hundred' | 'portion'; kcal: number; protein?: number;
  portionGrams?: number; measure: 'g' | 'ml' }
/** El `id` es el día. Sin `kcal`, desde ese día no hay objetivo. */
export type CalorieGoal = Stamped & { day: string; kcal?: number }
/** Con cantidad: `foodId`, `grams`, `kcalPer100` y `measure` van todos. Sin cantidad: ninguno. */
export type DietItem = { id: string; name: string; foodId?: string; grams?: number; kcalPer100?: number
  proteinPer100?: number; units?: number; unitName?: string; measure?: 'g' | 'ml' }
export type DietOption = { id: string; name?: string; items: DietItem[] }
/** Un tipo de día de la dieta. `weekdays`: 1 lunes .. 7 domingo; puede ir vacía. */
export type DietDay = Stamped & { name: string; position: number; weekdays: number[]
  meals: Partial<Record<FoodEntry['meal'], DietOption[]>> }
/** Las pautas: una sola fila, con `id` 'pautas'. */
export type DietNote = Stamped & { text: string }
/** Algo anotado sin cantidad: no tiene calorías. */
export type FoodMark = Stamped & { day: string; meal: FoodEntry['meal']; name: string; itemId: string }
/** Una pasada; lo que no se cargó no está. */
export type RunInterval = { distanceMeters?: number; durationSeconds?: number }
/**
 * Una carrera. Seguida: `distanceMeters` y `durationSeconds`. Por pasadas: `intervals`, en orden, y los totales salen de
 * ellas (ver `domain/run.ts`). `day` es "AAAA-MM-DD".
 */
export type Run = Stamped & { day: string; name: string; distanceMeters?: number; durationSeconds?: number
  intervals?: RunInterval[]; restSeconds?: number; notes?: string }
