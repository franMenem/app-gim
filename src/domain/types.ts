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
  week?: number
  /** El dolor de las lesiones propias, por id (ver `domain/pains.ts`); Talón y Rodilla van en sus columnas. */
  pains?: Record<string, number> }
export type SetLog = Stamped & { sessionId: string; itemId?: string; exerciseName: string; exerciseKey: string; setNumber: number;
  weightKg?: number; reps?: number; durationSeconds?: number; doneAt: string }
export type ExerciseMax = Stamped & { exerciseName: string; exerciseKey: string; weightKg: number; source: 'manual' | 'estimated'; setAt: string
  /** `weightKg` es siempre el lastre; con la marca, además cuenta el peso corporal del día de `setAt`. */
  countsBody?: boolean }
/** Un renombre: el `id` es la clave del nombre viejo y `renamedAt` ordena los cambios (ver `domain/aliases.ts`). */
export type ExerciseAlias = Stamped & { fromName: string; toName: string; renamedAt: string }
/** `timeOfDay` es "HH:MM" y `days` va de 1 (lunes) a 7 (domingo). */
export type Reminder = Stamped & { name: string; timeOfDay: string; days: number[]; isActive: boolean }
/**
 * Las horas extra de un aviso y, con `unit`, `dose` y `warnDays`, la cuenta de lo que queda. El `id` es el del aviso y
 * solo existe si hace falta (ver `planNeeded`). `mainSlot` identifica a la hora principal y `mainTime` es la que se guardó
 * con ella: sirve para resolver dos filas que llegaron cruzadas. `removedTimes` son las horas principales ya borradas:
 * la que un aparato atrasado vuelva a escribir en el aviso no cuenta.
 */
export type ReminderPlan = Stamped & { mainSlot: string; mainTime: string; moreTimes: Array<{ slot: string; time: string }>;
  removedTimes?: string[]; unit?: string; dose?: number; warnDays?: number }
/** Un movimiento de la cuenta de un suplemento: no se edita. `id` es `<reminderId>:<uuid>`. */
export type StockEvent = Stamped & { reminderId: string; kind: 'count' | 'add'; amount: number; unit: string; day: string; happenedAt: string }
/**
 * Lo tomado: `id` es `<reminderId>:<day>`, más `:<slot>` para una hora extra. `day` es "AAAA-MM-DD", `name` el que tenía
 * el aviso al marcarlo, `amount` la dosis de ese momento y `dayTimes` cuántas horas tenía ese día.
 */
export type ReminderLog = Stamped & { reminderId: string; name: string; day: string; takenAt: string; amount?: number; dayTimes?: number }
export type FoodEntry = Stamped & { day: string; meal: 'breakfast' | 'lunch' | 'snack' | 'dinner'; foodId: string; name: string;
  grams: number; kcalPer100: number; proteinPer100?: number; units?: number; unitName?: string; measure: 'g' | 'ml' }
/** `kcal` y `protein` son por 100 g o por porción, según `basis`; con 'portion' hace falta `portionGrams`. */
export type CustomFood = Stamped & { name: string; basis: 'hundred' | 'portion'; kcal: number; protein?: number;
  portionGrams?: number; measure: 'g' | 'ml' }
/** El `id` es el día. Sin `kcal`, desde ese día no hay objetivo. */
export type CalorieGoal = Stamped & { day: string; kcal?: number }
/** Un vaso o una botella de agua. No se edita: se borra. */
export type WaterLog = Stamped & { day: string; ml: number }
/** El `id` es el día: con `ml` es el objetivo desde ese día. La fila `SIZES_ID` lleva solo los tamaños. */
export type WaterGoal = Stamped & { day: string; ml?: number; glassMl?: number; bottleMl?: number }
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
export type Injury = Stamped & { name: string; isActive: boolean }
/** El `id` es el día ("AAAA-MM-DD"). */
export type BodyWeight = Stamped & { day: string; kg: number }
/** Un ejercicio con peso corporal; el `id` es la clave de su nombre. */
export type BodyweightExercise = Stamped & { exerciseName: string }
