import type { ItemDraft, Routine, RoutineDraft, RoutineItem, RoutineTree, Session, SessionOverrides, SetLog } from '../domain/types'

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
}

export interface SessionRepo {
  getOpen(): Promise<Session | undefined>
  start(routineId: string, dayId: string): Promise<Session>              // falla si ya hay una abierta
  setOverrides(sessionId: string, o: SessionOverrides): Promise<void>
  finish(sessionId: string, closing: { heelPain?: number; kneePain?: number; notes?: string }): Promise<void>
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

export type Repos = { routines: RoutineRepo; sessions: SessionRepo; history: HistoryRepo; meta: MetaRepo }
