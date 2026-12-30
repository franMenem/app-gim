import type { ReactNode } from 'react'
import { Dexie } from 'dexie'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { db } from './db'
import { applyRemote } from './sync/apply'
import { createRepos } from './createRepos'
import { ReposProvider, useRepos } from './ReposProvider'
import {
  useActiveTree, useAllLogs, useCurrentMaxes, useDayReminders, useExerciseMaxes, useFinishedSessions, useLingeringUnsynced,
  useMonthReminderLogs, useOpenSession, useReminder, useReminders, useRoutines, useRuns, useSessionLogs, useSessionTree, useToday, useUnsyncedReminders,
} from './hooks'
import { sampleDraft } from './testFixtures'
import type { Routine, Session, SetLog } from '../domain/types'

const repos = createRepos()
const wrapper = ({ children }: { children: ReactNode }) => <ReposProvider repos={repos}>{children}</ReposProvider>

beforeEach(async () => {
  await db.delete()
  await db.open()
})

describe('ReposProvider', () => {
  test('sin repos usa los de la base real y entrega todos los repositorios', () => {
    const { result } = renderHook(() => useRepos(), { wrapper: ({ children }) => <ReposProvider>{children}</ReposProvider> })
    expect(Object.keys(result.current).sort()).toEqual(['aliases', 'diet', 'food', 'history', 'labs', 'maxes', 'meta', 'profile', 'reminders', 'routines', 'runs', 'sessions', 'water'])
  })

  test('con repos propios entrega esos mismos', () => {
    const { result } = renderHook(() => useRepos(), { wrapper })
    expect(result.current).toBe(repos)
  })

  test('useRepos fuera del provider avisa con un error claro', () => {
    const silence = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => renderHook(() => useRepos())).toThrow('useRepos tiene que usarse dentro de ReposProvider')
    silence.mockRestore()
  })
})

describe('hooks reactivos (useLiveQuery con Dexie 4 y React 18)', () => {
  test('useActiveTree: undefined mientras carga, null sin rutina, y se actualiza solo al importar una', async () => {
    const { result } = renderHook(() => useActiveTree(), { wrapper })
    expect(result.current).toBeUndefined()
    await waitFor(() => expect(result.current).toBeNull())

    const routine = await repos.routines.importDraft(sampleDraft(), 'Rutina 5 días')
    await waitFor(() => expect(result.current?.routine.id).toBe(routine.id))
    expect(result.current?.days.map(d => d.name)).toEqual(['Lunes', 'Martes'])

    const item = result.current!.days[0].items[0]
    await repos.routines.updateItem({ ...item, name: 'Sentadilla' })
    await waitFor(() => expect(result.current?.days[0].items[0].name).toBe('Sentadilla'))
  })

  test('useOpenSession y useSessionLogs reaccionan a start, logSet y finish', async () => {
    const routine = await repos.routines.importDraft(sampleDraft(), 'Rutina')
    const tree = (await repos.routines.getTree(routine.id))!
    const open = renderHook(() => useOpenSession(), { wrapper })
    const finished = renderHook(() => useFinishedSessions(), { wrapper })
    await waitFor(() => expect(open.result.current).toBeNull())
    await waitFor(() => expect(finished.result.current).toEqual([]))

    let s!: Session
    await act(async () => { s = await repos.sessions.start(routine.id, tree.days[0].id) })
    await waitFor(() => expect(open.result.current?.id).toBe(s.id))

    const logs = renderHook(() => useSessionLogs(s.id), { wrapper })
    await waitFor(() => expect(logs.result.current).toEqual([]))
    await act(async () => {
      await repos.sessions.logSet({ sessionId: s.id, exerciseName: 'Back Squat', setNumber: 1, weightKg: 75, reps: 5, doneAt: '2026-10-20T10:05:00.000Z' })
    })
    await waitFor(() => expect(logs.result.current).toHaveLength(1))

    await act(async () => { await repos.sessions.finish(s.id, {}) })
    await waitFor(() => expect(open.result.current).toBeNull())
    await waitFor(() => expect(finished.result.current?.map(x => x.id)).toEqual([s.id]))
  })

  test('useSessionLogs sin sesión devuelve undefined (cargando), no una lista vacía', async () => {
    const { result } = renderHook(() => useSessionLogs(undefined), { wrapper })
    await new Promise((r) => setTimeout(r, 50))
    expect(result.current).toBeUndefined()
  })

  test('useRoutines lista las rutinas y se actualiza al activar otra', async () => {
    const { result } = renderHook(() => useRoutines(), { wrapper })
    await waitFor(() => expect(result.current).toEqual([]))
    let a!: Routine, b!: Routine
    await act(async () => {
      a = await repos.routines.importDraft(sampleDraft(), 'A')
      b = await repos.routines.importDraft(sampleDraft(), 'B')
    })
    await waitFor(() => expect(result.current).toHaveLength(2))
    expect(result.current?.find(r => r.isActive)?.id).toBe(b.id)
    await act(async () => { await repos.routines.activate(a.id) })
    await waitFor(() => expect(result.current?.find(r => r.isActive)?.id).toBe(a.id))
  })
})

describe('useSessionTree', () => {
  const session = (routineId: string) => ({ routineId }) as Session

  test('undefined mientras no se sabe la sesión, null sin sesión o si su rutina ya no existe', async () => {
    const { result, rerender } = renderHook(({ s }: { s: Session | null | undefined }) => useSessionTree(s), {
      wrapper, initialProps: { s: undefined as Session | null | undefined },
    })
    await new Promise((r) => setTimeout(r, 50))
    expect(result.current).toBeUndefined()
    rerender({ s: null })
    expect(result.current).toBeNull()
    rerender({ s: session('no-existe') })
    expect(result.current).toBeUndefined()
    await waitFor(() => expect(result.current).toBeNull())
  })

  test('trae la rutina de la sesión, no la activa, y nunca la de otra sesión mientras carga', async () => {
    const a = await repos.routines.importDraft(sampleDraft(), 'A')
    const b = await repos.routines.importDraft(sampleDraft(), 'B') // queda activa
    const seen: Array<{ asked: string | null; got: unknown }> = []
    const { result, rerender } = renderHook(
      ({ id }: { id: string | null }) => {
        const tree = useSessionTree(id === null ? null : session(id))
        seen.push({ asked: id, got: tree === undefined ? 'cargando' : (tree?.routine.id ?? null) })
        return tree
      },
      { wrapper, initialProps: { id: a.id as string | null } },
    )
    await waitFor(() => expect(result.current?.routine.id).toBe(a.id))
    rerender({ id: b.id })
    await waitFor(() => expect(result.current?.routine.id).toBe(b.id))
    rerender({ id: null })
    rerender({ id: a.id })
    await waitFor(() => expect(result.current?.routine.id).toBe(a.id))
    expect(seen.filter((x) => x.got !== 'cargando' && x.got !== x.asked)).toEqual([])
  })
})

describe('useSessionLogs al cambiar de sesión', () => {
  test('mientras no tiene las series de la sesión pedida devuelve undefined, nunca las de la anterior', async () => {
    const routine = await repos.routines.importDraft(sampleDraft(), 'R')
    const tree = (await repos.routines.getTree(routine.id))!
    const first = await repos.sessions.start(routine.id, tree.days[0].id)
    await repos.sessions.logSet({ sessionId: first.id, exerciseName: 'Remo', setNumber: 1, reps: 5, doneAt: new Date().toISOString() })
    await repos.sessions.finish(first.id, {})
    const second = await repos.sessions.start(routine.id, tree.days[0].id)

    const seen: Array<{ asked: string; got: string[] | undefined }> = []
    const { result, rerender } = renderHook(
      ({ id }) => {
        const logs = useSessionLogs(id)
        seen.push({ asked: id, got: logs?.map(l => l.sessionId) })
        return logs
      },
      { wrapper, initialProps: { id: first.id } },
    )
    await waitFor(() => expect(result.current).toHaveLength(1))
    rerender({ id: second.id })
    await waitFor(() => expect(result.current).toEqual([]))
    for (const { asked, got } of seen) for (const sessionId of got ?? []) expect(sessionId).toBe(asked)
  })
})

// Falla con dexie anterior a 4.4.1.
describe('un cambio que llega durante la primera lectura de la pantalla', () => {
  test('el historial no se queda vacío si la sesión llega entre la lectura de las series y la de las sesiones', async () => {
    let read!: () => void
    let release!: () => void
    const reading = new Promise<void>(done => { read = done })
    const gate = new Promise<void>(done => { release = done })
    const orderBy = db.setLogs.orderBy.bind(db.setLogs)
    // la primera lectura de las series queda detenida con lo que había antes del cambio
    const slow = vi.spyOn(db.setLogs, 'orderBy').mockImplementationOnce(index => {
      const collection = orderBy(index)
      const uniqueKeys = collection.uniqueKeys.bind(collection)
      collection.uniqueKeys = (async () => {
        const keys = await uniqueKeys()
        setTimeout(read, 0) // en otra tarea: el que escribe no puede heredar el contexto de `liveQuery`
        await Dexie.Promise.resolve(gate)
        return keys
      }) as typeof collection.uniqueKeys
      return collection
    })
    try {
      const { result } = renderHook(() => useFinishedSessions(), { wrapper })
      await reading
      const at = '2026-10-20T10:00:00.000Z'
      const stamps = { createdAt: at, updatedAt: at }
      const session: Session = { id: 's1', routineId: 'r1', dayId: 'd1', startedAt: at, finishedAt: at, overrides: { swaps: {}, joins: [] }, ...stamps }
      const log: SetLog = { id: 'l1', sessionId: 's1', exerciseName: 'Plancha', exerciseKey: 'plancha', setNumber: 1, doneAt: at, ...stamps }
      // como lo aplica la sincronización: todo en una sola transacción
      await applyRemote(db, [{ table: 'sessions', op: 'put', row: session }, { table: 'setLogs', op: 'put', row: log }], 1)
      release()
      await waitFor(() => expect(result.current?.map(s => s.id)).toEqual(['s1']))
    } finally {
      slow.mockRestore()
    }
  })
})

describe('RM', () => {
  const add = (exerciseName: string, weightKg: number) => repos.maxes.add({ exerciseName, weightKg, source: 'manual' })

  test('useCurrentMaxes: undefined mientras carga y después el vigente de cada ejercicio, al día', async () => {
    const { result } = renderHook(() => useCurrentMaxes(), { wrapper })
    expect(result.current).toBeUndefined()
    await waitFor(() => expect(result.current).toEqual(new Map()))
    await act(async () => { await add('Sentadilla', 60) })
    await waitFor(() => expect(result.current?.get('sentadilla')?.weightKg).toBe(60))
    await act(async () => { await add('Sentadilla', 64) })
    await waitFor(() => expect(result.current?.get('sentadilla')?.weightKg).toBe(64))
  })

  test('useCurrentMaxes: si no se pueden leer queda un mapa vacío y la pantalla sigue', async () => {
    const broken = { ...repos, maxes: { ...repos.maxes, list: () => Promise.reject(new Error('base rota')) } }
    const { result } = renderHook(() => useCurrentMaxes(), {
      wrapper: ({ children }) => <ReposProvider repos={broken}>{children}</ReposProvider>,
    })
    await waitFor(() => expect(result.current).toEqual(new Map()))
  })

  test('useExerciseMaxes: del más nuevo al más viejo, y nunca los de otra clave mientras cambia', async () => {
    await add('Sentadilla', 60)
    await add('Sentadilla', 64)
    await add('Remo', 40)
    const seen: Array<{ asked: string; got: string[] | undefined }> = []
    const { result, rerender } = renderHook(
      ({ key }) => {
        const rows = useExerciseMaxes(key)
        seen.push({ asked: key, got: rows?.map(r => r.exerciseKey) })
        return rows
      },
      { wrapper, initialProps: { key: 'sentadilla' } },
    )
    expect(result.current).toBeUndefined()
    await waitFor(() => expect(result.current?.map(r => r.weightKg)).toEqual([64, 60]))
    rerender({ key: 'remo' })
    await waitFor(() => expect(result.current?.map(r => r.weightKg)).toEqual([40]))
    for (const { asked, got } of seen) for (const key of got ?? []) expect(key).toBe(asked)
  })

  test('useAllLogs trae todas las series y se actualiza', async () => {
    const routine = await repos.routines.importDraft(sampleDraft(), 'R')
    const tree = (await repos.routines.getTree(routine.id))!
    const session = await repos.sessions.start(routine.id, tree.days[0].id)
    const { result } = renderHook(() => useAllLogs(), { wrapper })
    expect(result.current).toBeUndefined()
    await waitFor(() => expect(result.current).toEqual([]))
    await act(async () => {
      await repos.sessions.logSet({ sessionId: session.id, exerciseName: 'Remo', setNumber: 1, reps: 5, doneAt: new Date().toISOString() })
    })
    await waitFor(() => expect(result.current).toHaveLength(1))
  })
})

describe('hooks de avisos', () => {
  const MONDAY = '2026-12-28'

  test('la lista y un aviso: undefined mientras cargan, null si no existe, y se actualizan solos', async () => {
    const { result } = renderHook(() => ({ all: useReminders(), missing: useReminder('no-existe') }), { wrapper })
    expect(result.current).toEqual({ all: undefined, missing: undefined })
    await waitFor(() => expect(result.current).toEqual({ all: [], missing: null }))
    const created = await repos.reminders.create({ name: 'Creatina', timeOfDay: '09:00', days: [1] })
    await waitFor(() => expect(result.current.all).toEqual([created]))
    const one = renderHook(() => useReminder(created.id), { wrapper })
    await waitFor(() => expect(one.result.current).toEqual(created))
  })

  test('los de un día con lo tomado; al cambiar de día no muestra lo del anterior', async () => {
    const created = await repos.reminders.create({ name: 'Creatina', timeOfDay: '09:00', days: [1, 2] })
    const log = await repos.reminders.markTaken(created.id, MONDAY)
    const { result, rerender } = renderHook(({ day }) => useDayReminders(day), { wrapper, initialProps: { day: MONDAY } })
    await waitFor(() => expect(result.current).toMatchObject([{ reminder: created, slot: '', time: '09:00', log }]))
    rerender({ day: '2026-12-29' })
    expect(result.current).toBeUndefined()
    await waitFor(() => expect(result.current).toMatchObject([{ reminder: created, time: '09:00' }]))
    expect(result.current![0].log).toBeUndefined()
  })

  test('lo tomado de un mes y los avisos con algo sin subir', async () => {
    const created = await repos.reminders.create({ name: 'Creatina', timeOfDay: '09:00', days: [1] })
    await db.outbox.clear()
    const { result, rerender } = renderHook(
      ({ month }) => ({ logs: useMonthReminderLogs(month), unsynced: useUnsyncedReminders() }),
      { wrapper, initialProps: { month: '2026-12' } },
    )
    await waitFor(() => expect(result.current).toEqual({ logs: [], unsynced: [] }))
    const log = await repos.reminders.markTaken(created.id, MONDAY)
    await waitFor(() => expect(result.current).toEqual({ logs: [log], unsynced: [created.id] }))
    rerender({ month: '2027-01' })
    expect(result.current.logs).toBeUndefined()
    await waitFor(() => expect(result.current.logs).toEqual([]))
  })
})

describe('useToday', () => {
  afterEach(() => void vi.useRealTimers())

  test('cambia a la medianoche con la app abierta, y la siguiente también', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 30, 23, 59, 59))
    const { result } = renderHook(() => useToday())
    expect(result.current).toBe('2026-12-30')
    act(() => void vi.advanceTimersByTime(1000))
    expect(result.current).toBe('2026-12-31')
    act(() => void vi.advanceTimersByTime(24 * 60 * 60 * 1000))
    expect(result.current).toBe('2027-01-01')
  })

  test.each([
    ['visibilitychange', document],
    ['pageshow', window],
  ] as const)('se mira de nuevo con %s', (type, target) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 28, 23, 0))
    const { result } = renderHook(() => useToday())
    vi.setSystemTime(new Date(2026, 11, 29, 8, 0))
    act(() => void target.dispatchEvent(new Event(type)))
    expect(result.current).toBe('2026-12-29')
  })
})

test('useLingeringUnsynced avisa a los 3 segundos y deja de avisar apenas sube', async () => {
  const { result } = renderHook(() => useLingeringUnsynced(), { wrapper })
  const created = await repos.reminders.create({ name: 'Creatina', timeOfDay: '09:00', days: [1] })
  await new Promise(resolve => setTimeout(resolve, 1500))
  expect(result.current.size).toBe(0)
  await waitFor(() => expect([...result.current]).toEqual([created.id]), { timeout: 2500 })
  await act(() => db.outbox.clear())
  await waitFor(() => expect(result.current.size).toBe(0))
}, 10_000)

describe('useRuns', () => {
  test('arranca sin saber y sigue lo que se guarda y se borra', async () => {
    const { result } = renderHook(() => useRuns(), { wrapper })
    expect(result.current).toBeUndefined()
    await waitFor(() => expect(result.current).toEqual([]))
    const saved = await act(() => repos.runs.save({ day: '2026-12-29', name: 'Ronda lunar', distanceMeters: 1000 }))
    await waitFor(() => expect(result.current).toEqual([saved]))
    await act(() => repos.runs.remove(saved.id))
    await waitFor(() => expect(result.current).toEqual([]))
  })
})
