import { useLiveQuery } from 'dexie-react-hooks'
import type { Routine, RoutineTree, Session, SetLog } from '../domain/types'
import { useRepos } from './ReposProvider'

/*
 * Hooks reactivos para las pantallas. Todos devuelven `undefined` mientras cargan; los que pueden
 * no tener resultado devuelven `null` cuando ya cargaron y no hay nada, para poder distinguir ambos casos.
 */

export function useActiveTree(): RoutineTree | null | undefined {
  const { routines } = useRepos()
  return useLiveQuery(async () => (await routines.getActiveTree()) ?? null, [routines])
}

export function useOpenSession(): Session | null | undefined {
  const { sessions } = useRepos()
  return useLiveQuery(async () => (await sessions.getOpen()) ?? null, [sessions])
}

export function useSessionLogs(sessionId: string | undefined): SetLog[] | undefined {
  const { sessions } = useRepos()
  return useLiveQuery(async () => (sessionId ? sessions.logsForSession(sessionId) : []), [sessions, sessionId])
}

export function useFinishedSessions(routineId?: string): Session[] | undefined {
  const { sessions } = useRepos()
  return useLiveQuery(() => sessions.listFinished(routineId), [sessions, routineId])
}

export function useRoutines(): Routine[] | undefined {
  const { routines } = useRepos()
  return useLiveQuery(() => routines.list(), [routines])
}
