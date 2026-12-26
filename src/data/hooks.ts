import { useLiveQuery } from 'dexie-react-hooks'
import type { Routine, RoutineTree, Session, SetLog } from '../domain/types'
import { prepareBackup } from './backupActions'
import { backupReminderDue, countData } from './backupService'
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

/**
 * La rutina de una sesión, que no tiene por qué ser la activa (se puede activar otra desde otro dispositivo).
 * `null` sin sesión o si su rutina ya no existe. `undefined` mientras no se sabe: `useLiveQuery` conserva el
 * resultado anterior al cambiar de dependencia, así que solo vale el que corresponde a la rutina pedida.
 */
export function useSessionTree(session: Session | null | undefined): RoutineTree | null | undefined {
  const { routines } = useRepos()
  const routineId = session?.routineId
  const result = useLiveQuery(
    async () => ({ routineId, tree: routineId === undefined ? null : ((await routines.getTree(routineId)) ?? null) }),
    [routines, routineId],
  )
  if (session === undefined) return undefined
  if (session === null) return null
  return result && result.routineId === routineId ? result.tree : undefined
}

/** Series de una sesión. Sin `sessionId` (todavía no se sabe cuál es) devuelve `undefined`, igual que mientras carga. */
export function useSessionLogs(sessionId: string | undefined): SetLog[] | undefined {
  const { sessions } = useRepos()
  return useLiveQuery(async () => (sessionId ? sessions.logsForSession(sessionId) : undefined), [sessions, sessionId])
}

export function useFinishedSessions(routineId?: string): Session[] | undefined {
  const { sessions } = useRepos()
  return useLiveQuery(() => sessions.listFinished(routineId), [sessions, routineId])
}

export function useRoutines(): Routine[] | undefined {
  const { routines } = useRepos()
  return useLiveQuery(() => routines.list(), [routines])
}

/** Valor guardado en `meta` bajo `key`: `undefined` mientras carga, `null` si no hay nada. */
export function useMetaValue(key: string): string | null | undefined {
  const { meta } = useRepos()
  return useLiveQuery(async () => (await meta.get(key)) ?? null, [meta, key])
}

/**
 * `undefined` mientras carga; `null` si no hace falta recordar el respaldo; si hace falta,
 * la fecha del último respaldo (`lastBackupAt` ausente = nunca hubo uno).
 */
export function useBackupReminder(): { lastBackupAt?: string } | null | undefined {
  const { meta } = useRepos()
  return useLiveQuery(async () => {
    if (!(await backupReminderDue(new Date()))) return null
    const lastBackupAt = await meta.get('lastBackupAt')
    return lastBackupAt === undefined ? {} : { lastBackupAt }
  }, [meta])
}

/** Todas las series registradas de un ejercicio (por su clave), en cualquier sesión. */
export function useExerciseLogs(key: string): SetLog[] | undefined {
  const { history } = useRepos()
  return useLiveQuery(() => history.logsForExercise(key), [history, key])
}

/** Alternativas que se hicieron en lugar del ejercicio `name`, con cuántas veces. */
export function useDoneInstead(name: string | undefined): Array<{ name: string; count: number }> | undefined {
  const { history } = useRepos()
  return useLiveQuery(async () => (name === undefined ? [] : history.doneInstead(name)), [history, name])
}

/** Cantidad de rutinas, sesiones y series que hay hoy en el teléfono. `undefined` mientras carga. */
export function useDataCounts(): { routines: number; sessions: number; sets: number } | undefined {
  return useLiveQuery(() => countData(), [])
}

/**
 * El archivo del respaldo, armado de antemano y vuelto a armar cada vez que cambian los datos, para poder
 * compartirlo en el mismo toque. `undefined` mientras se prepara; `null` si no se pudo armar.
 */
export function useBackupFile(): File | null | undefined {
  return useLiveQuery(async () => {
    try {
      return await prepareBackup()
    } catch {
      return null
    }
  }, [])
}
