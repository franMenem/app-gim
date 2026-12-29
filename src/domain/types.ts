export type Alternative = { name: string; note?: string }
type Stamped = { id: string; createdAt: string; updatedAt: string }
export type Routine = Stamped & { name: string; formatVersion: 1; durationWeeks?: number; isActive: boolean; activatedAt?: string
  /** La semana elegida (sin elegir, la 1) y cuándo empezó. No cambian solas. */
  currentWeek?: number; weekStartedAt?: string }
export type RoutineDay = Stamped & { routineId: string; position: number; name: string; title?: string; notice?: string }
export type RoutineItem = Stamped & { dayId: string; position: number; block: string; name: string; sets: number; reps: string;
  tempo?: string; targetLoad?: string; restSeconds?: number; groupKey?: string; notes?: string; alternatives: Alternative[] }
export type RoutineTree = { routine: Routine; days: Array<RoutineDay & { items: RoutineItem[] }> }
export type ItemDraft = Omit<RoutineItem, keyof Stamped | 'dayId' | 'position'>
export type RoutineDraft = { days: Array<{ name: string; title?: string; notice?: string; items: ItemDraft[] }> }
export type SessionOverrides = { swaps: Record<string, string>; joins: string[][] }
export type Session = Stamped & { routineId: string; dayId: string; startedAt: string; finishedAt?: string;
  heelPain?: number; kneePain?: number; notes?: string; overrides: SessionOverrides }
export type SetLog = Stamped & { sessionId: string; itemId?: string; exerciseName: string; exerciseKey: string; setNumber: number;
  weightKg?: number; reps?: number; durationSeconds?: number; doneAt: string }
export type ExerciseMax = Stamped & { exerciseName: string; exerciseKey: string; weightKg: number; source: 'manual' | 'estimated'; setAt: string }
