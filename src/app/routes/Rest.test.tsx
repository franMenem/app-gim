import { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, screen, waitFor, within } from '@testing-library/react'
import { Link } from 'react-router-dom'
import { Rest } from './Rest'
import { repos, renderScreen, resetDb } from '../../test/renderScreen'
import { db } from '../../data/db'
import { swap } from '../../domain/overrides'
import type { RoutineDraft, RoutineItem, RoutineTree, Session } from '../../domain/types'

const draft = (): RoutineDraft => ({
  days: [
    {
      name: 'Lunes',
      title: 'Gym A · Piernas + pecho',
      items: [
        { block: 'Fuerza', name: 'Back Squat', sets: 4, reps: '5', notes: 'Excéntrico 3 seg.', restSeconds: 20, groupKey: 'A', alternatives: [{ name: 'Front Squat' }] },
        { block: 'Fuerza', name: 'Box Jump', sets: 4, reps: '3', restSeconds: 180, groupKey: 'A', alternatives: [] },
        { block: 'Accesorios', name: 'Press Militar', sets: 3, reps: '8-10', restSeconds: 90, alternatives: [] },
        { block: 'Accesorios', name: 'Plancha', sets: 2, reps: '30 seg', alternatives: [] },
      ],
    },
  ],
})

let tree: RoutineTree
let session: Session
let squat: RoutineItem, jump: RoutineItem, press: RoutineItem, plank: RoutineItem
let vibrate: ReturnType<typeof vi.fn>

/** The clock and intervals are controlled by hand; timeouts stay real so as not to stall the database. */
const useClock = () => vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
const advance = (ms: number) => act(async () => { vi.advanceTimersByTime(ms) })

async function startRest(seconds: number, total = seconds) {
  await repos.meta.set('restEndAt', new Date(Date.now() + seconds * 1000).toISOString())
  await repos.meta.set('restFor', String(total))
}

/** Each set is done one second after the previous one: the last one logged is the one just done. */
let clock = 0
async function logSet(item: RoutineItem, setNumber: number, values: object = {}, name = item.name) {
  const doneAt = new Date(Date.UTC(2026, 9, 21, 10, 0, 0) + clock++ * 1000).toISOString()
  return repos.sessions.logSet({ sessionId: session.id, itemId: item.id, exerciseName: name, setNumber, reps: 5, doneAt, ...values })
}

function renderRest() {
  return renderScreen('/descanso', {
    '/': <div>Inicio</div>,
    '/dia/:dayId': <div>Pantalla del día</div>,
    '/descanso': <Rest />,
  })
}

beforeEach(async () => {
  await resetDb()
  const routine = await repos.routines.importDraft(draft(), 'Rutina')
  tree = (await repos.routines.getTree(routine.id))!
  ;[squat, jump, press, plank] = tree.days[0].items
  session = await repos.sessions.start(routine.id, tree.days[0].id)
  clock = 0
  vibrate = vi.fn()
  Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate })
})

afterEach(() => {
  vi.useRealTimers()
  Reflect.deleteProperty(navigator, 'vibrate')
})

describe('countdown', () => {
  test('shows 1:47 if 107 s are left and reaches 0 without drifting after the clock moves forward', async () => {
    await startRest(107, 180)
    useClock()
    renderRest()

    expect(await screen.findByText('1:47')).toBeInTheDocument()
    expect(screen.getByText('de 3:00')).toBeInTheDocument()

    // the clock jumps all at once (app in the background): the time comes from the end time, not from counting ticks
    await advance(60_000)
    expect(screen.getByText('0:47')).toBeInTheDocument()
    await advance(46_000)
    expect(screen.getByText('0:01')).toBeInTheDocument()
    expect(vibrate).not.toHaveBeenCalled()
    await advance(1_000)
    expect(screen.getByText('0:00')).toBeInTheDocument()
    expect(screen.getByText('¡A la serie!')).toBeInTheDocument()
    expect(vibrate).toHaveBeenCalledTimes(1)
    expect(vibrate).toHaveBeenCalledWith([200, 100, 200])
  })

  test('on reopening the app with a saved restEndAt it shows the time left', async () => {
    useClock()
    await startRest(107, 180)
    await advance(30_000) // the app was closed for half a minute
    renderRest()
    expect(await screen.findByText('1:17')).toBeInTheDocument()
    expect(screen.getByText('de 3:00')).toBeInTheDocument()
  })

  test('if the rest had ended a while ago when the screen opens, it goes back to the day without vibrating', async () => {
    useClock()
    await startRest(10)
    await advance(60_000)
    renderRest()
    expect(await screen.findByText('Pantalla del día')).toBeInTheDocument()
    expect(vibrate).not.toHaveBeenCalled()
    expect(await repos.meta.get('restEndAt')).toBeUndefined()
  })

  test('if the expired rest is read before the session, it waits for it and goes back to the day', async () => {
    const getOpen = repos.sessions.getOpen.bind(repos.sessions)
    let release = () => {}
    const gate = new Promise<void>((resolve) => { release = resolve })
    const spy = vi.spyOn(repos.sessions, 'getOpen').mockImplementation(async () => { await gate; return getOpen() })
    const readMeta = vi.spyOn(repos.meta, 'get')
    try {
      await startRest(-60)
      const { currentPath } = renderRest()
      await waitFor(() => expect(readMeta).toHaveBeenCalledWith('restEndAt'))
      await act(() => Promise.all(readMeta.mock.results.map((r) => r.value)))
      await act(() => new Promise((resolve) => setTimeout(resolve, 600))) // more than two ticks, with the end already read
      expect(currentPath()).toBe('/descanso')
      expect(await repos.meta.get('restEndAt')).toBeDefined()

      release()
      expect(await screen.findByText('Pantalla del día')).toBeInTheDocument()
      expect(vibrate).not.toHaveBeenCalled()
      await waitFor(async () => expect(await repos.meta.get('restEndAt')).toBeUndefined())
    } finally {
      spy.mockRestore()
      readMeta.mockRestore()
    }
  })

  test('if the rest had already ended and there is no open session, deletes the rest and goes to "Inicio"', async () => {
    await repos.sessions.finish(session.id, {})
    await startRest(-60)
    const { currentPath } = renderRest()
    expect(await screen.findByText('Inicio')).toBeInTheDocument()
    expect(currentPath()).toBe('/')
    await waitFor(async () => expect(await repos.meta.get('restEndAt')).toBeUndefined())
  })

  test('without an open session, an expired rest goes straight to "Inicio" even if reached from the day', async () => {
    await repos.sessions.finish(session.id, {})
    await startRest(-60)
    const dayMounts = vi.fn()
    const Day = () => {
      useEffect(() => dayMounts(), [])
      return <Link to="/descanso">Ir al descanso</Link>
    }
    const { user } = renderScreen('/dia/x', { '/': <div>Inicio</div>, '/dia/:dayId': <Day />, '/descanso': <Rest /> })
    await user.click(await screen.findByRole('link', { name: 'Ir al descanso' }))
    expect(await screen.findByText('Inicio')).toBeInTheDocument()
    await waitFor(async () => expect(await repos.meta.get('restEndAt')).toBeUndefined())
    expect(screen.getByText('Inicio')).toBeInTheDocument()
    expect(dayMounts).toHaveBeenCalledTimes(1)
  })

  test('+15 s and −15 s move the end and save it; −15 s does not go below 0', async () => {
    useClock()
    await startRest(107, 180)
    const { user } = renderRest()
    await screen.findByText('1:47')

    await user.click(screen.getByRole('button', { name: '+15 s' }))
    expect(await screen.findByText('2:02')).toBeInTheDocument()
    expect(Date.parse((await repos.meta.get('restEndAt'))!) - Date.now()).toBe(122_000)

    await user.click(screen.getByRole('button', { name: '−15 s' }))
    expect(await screen.findByText('1:47')).toBeInTheDocument()

    await advance(100_000) // 7 s left
    expect(screen.getByText('0:07')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '−15 s' }))
    expect(await screen.findByText('0:00')).toBeInTheDocument()
    expect(Date.parse((await repos.meta.get('restEndAt'))!)).toBeGreaterThanOrEqual(Date.now())
    expect(screen.getByText('¡A la serie!')).toBeInTheDocument()
  })

  test('if more seconds are added than the total, "de" shows the new total', async () => {
    useClock()
    await startRest(170, 180)
    const { user } = renderRest()
    await screen.findByText('2:50')
    await user.click(screen.getByRole('button', { name: '+15 s' }))
    await user.click(screen.getByRole('button', { name: '+15 s' }))
    expect(await screen.findByText('3:20')).toBeInTheDocument()
    expect(screen.getByText('de 3:20')).toBeInTheDocument()
  })
})

describe('leaving the rest', () => {
  test('on finishing it goes back to the day after 2 s and deletes restEndAt and restFor', async () => {
    useClock()
    await startRest(3, 3)
    const { currentPath } = renderRest()
    await screen.findByText('0:03')

    await advance(3_000)
    expect(screen.getByText('¡A la serie!')).toBeInTheDocument()
    expect(currentPath()).toBe('/descanso')
    await advance(1_500)
    expect(currentPath()).toBe('/descanso')
    await advance(600)

    await waitFor(() => expect(currentPath()).toBe(`/dia/${tree.days[0].id}`))
    expect(await repos.meta.get('restEndAt')).toBeUndefined()
    expect(await repos.meta.get('restFor')).toBeUndefined()
  })

  test('"Saltar" deletes restEndAt and restFor and goes back to the day', async () => {
    await startRest(100, 180)
    const { user, currentPath } = renderRest()
    await user.click(await screen.findByRole('button', { name: 'Saltar' }))

    await waitFor(() => expect(currentPath()).toBe(`/dia/${tree.days[0].id}`))
    expect(await repos.meta.get('restEndAt')).toBeUndefined()
    expect(await repos.meta.get('restFor')).toBeUndefined()
    expect(vibrate).not.toHaveBeenCalled()
  })

  test('the close button also deletes the rest and goes back to the day', async () => {
    await startRest(100, 180)
    const { user, currentPath } = renderRest()
    await user.click(await screen.findByRole('button', { name: 'Volver al día' }))

    await waitFor(() => expect(currentPath()).toBe(`/dia/${tree.days[0].id}`))
    expect(await repos.meta.get('restEndAt')).toBeUndefined()
    expect(await repos.meta.get('restFor')).toBeUndefined()
  })

  test('without restEndAt it redirects to the day', async () => {
    const { currentPath } = renderRest()
    expect(await screen.findByText('Pantalla del día')).toBeInTheDocument()
    expect(currentPath()).toBe(`/dia/${tree.days[0].id}`)
  })

  test('without restEndAt and without an open session it redirects to home', async () => {
    await repos.sessions.finish(session.id, {})
    const { currentPath } = renderRest()
    expect(await screen.findByText('Inicio')).toBeInTheDocument()
    expect(currentPath()).toBe('/')
  })

  test('while loading it neither redirects nor shows the rest', async () => {
    await startRest(100, 180)
    renderRest()
    expect(screen.getByText('Cargando…')).toBeInTheDocument()
    expect(screen.queryByText('Pantalla del día')).not.toBeInTheDocument()
    await screen.findByRole('button', { name: 'Saltar' })
  })

  test('if reached from the day, "Saltar" goes back to that same history entry', async () => {
    await startRest(100, 180)
    const { user, currentPath } = renderScreen(`/dia/${tree.days[0].id}`, {
      '/dia/:dayId': <Link to="/descanso">Ir al descanso</Link>,
      '/descanso': <Rest />,
    })
    await user.click(await screen.findByRole('link', { name: 'Ir al descanso' }))
    await user.click(await screen.findByRole('button', { name: 'Saltar' }))
    await waitFor(() => expect(currentPath()).toBe(`/dia/${tree.days[0].id}`))
    expect(await screen.findByRole('link', { name: 'Ir al descanso' })).toBeInTheDocument()
  })
})

describe('context and what comes next', () => {
  test('in a pair it shows the completed round and what comes next with the prefill from history', async () => {
    const earlier: Session = { ...session, id: crypto.randomUUID(), startedAt: '2026-10-06T10:00:00.000Z', finishedAt: '2026-10-06T11:00:00.000Z', overrides: { swaps: {}, joins: [] } }
    await db.sessions.add(earlier)
    await repos.sessions.logSet({ sessionId: earlier.id, itemId: squat.id, exerciseName: 'Back Squat', setNumber: 3, weightKg: 72.5, reps: 5, doneAt: '2026-10-06T10:30:00.000Z' })
    await repos.sessions.logSet({ sessionId: earlier.id, itemId: squat.id, exerciseName: 'Back Squat', setNumber: 1, weightKg: 70, reps: 6, doneAt: '2026-10-06T10:10:00.000Z' })
    for (const n of [1, 2, 3]) { await logSet(squat, n); await logSet(jump, n) }
    await startRest(107, 180)
    renderRest()

    expect(await screen.findByText('Par A · vuelta 3 de 4 completa')).toBeInTheDocument()
    expect(screen.getByText('Lunes · Gym A · 0 min')).toBeInTheDocument()
    const next = screen.getByRole('region', { name: 'Lo que sigue' })
    expect(within(next).getByText('A1 Back Squat · serie 4')).toBeInTheDocument()
    expect(await within(next).findByText('72,5 kg × 5')).toBeInTheDocument() // set 4 takes the last one of the previous session
    expect(await within(next).findByText('Excéntrico 3 seg.')).toBeInTheDocument()
  })

  test('what comes next skips the time ticked without values and announces the kilos from the one before', async () => {
    for (const [doneAt, values] of [['2026-09-29T10:00:00.000Z', { weightKg: 72.5, reps: 5 }], ['2026-10-06T10:00:00.000Z', {}]] as const) {
      const earlier: Session = { ...session, id: crypto.randomUUID(), startedAt: doneAt, finishedAt: doneAt, overrides: { swaps: {}, joins: [] } }
      await db.sessions.add(earlier)
      await repos.sessions.logSet({ sessionId: earlier.id, itemId: squat.id, exerciseName: 'Back Squat', setNumber: 1, doneAt, ...values })
    }
    for (const n of [1, 2, 3]) { await logSet(squat, n); await logSet(jump, n) }
    await startRest(107, 180)
    renderRest()

    const next = await screen.findByRole('region', { name: 'Lo que sigue' })
    expect(await within(next).findByText('72,5 kg × 5')).toBeInTheDocument()
  })

  test('halfway through a round it does not say it is complete, and next is the other exercise', async () => {
    await logSet(squat, 1)
    await startRest(20, 20)
    renderRest()

    expect(await screen.findByText('Par A · vuelta 1 de 4')).toBeInTheDocument()
    const next = screen.getByRole('region', { name: 'Lo que sigue' })
    expect(within(next).getByText('A2 Box Jump · serie 1')).toBeInTheDocument()
    expect(await within(next).findByText('× 3')).toBeInTheDocument() // reps from "reps" without history, without weight
  })

  test('a standalone exercise says which set was done, and a timed exercise shows seconds', async () => {
    for (const n of [1, 2, 3, 4]) { await logSet(squat, n); await logSet(jump, n) }
    await logSet(press, 1, { weightKg: 40, reps: 8 })
    await startRest(90, 90)
    renderRest()

    expect(await screen.findByText('Press Militar · serie 1 de 3 hecha')).toBeInTheDocument()
    const next = screen.getByRole('region', { name: 'Lo que sigue' })
    expect(within(next).getByText('Press Militar · serie 2')).toBeInTheDocument()
    expect(await within(next).findByText('× 8')).toBeInTheDocument()
  })

  test('shows the alternative name when the exercise was swapped', async () => {
    await repos.sessions.setOverrides(session.id, swap(session.overrides, plank.id, 'Plancha lateral'))
    for (const n of [1, 2, 3, 4]) { await logSet(squat, n); await logSet(jump, n) }
    for (const n of [1, 2, 3]) await logSet(press, n)
    await logSet(plank, 1, { reps: undefined, durationSeconds: 30 }, 'Plancha lateral')
    await startRest(30, 30)
    renderRest()

    expect(await screen.findByText('Plancha lateral · serie 1 de 2 hecha')).toBeInTheDocument()
    const next = screen.getByRole('region', { name: 'Lo que sigue' })
    expect(within(next).getByText('Plancha lateral · serie 2')).toBeInTheDocument()
    expect(await within(next).findByText('30 s')).toBeInTheDocument()
  })

  test('if there is no prefill (reps without a number and no history) it shows no value', async () => {
    await repos.routines.updateItem({ ...plank, reps: 'al fallo' })
    for (const n of [1, 2, 3, 4]) { await logSet(squat, n); await logSet(jump, n) }
    for (const n of [1, 2, 3]) await logSet(press, n)
    await startRest(30, 30)
    renderRest()

    const next = await screen.findByRole('region', { name: 'Lo que sigue' })
    expect(await within(next).findByText('Plancha · serie 1')).toBeInTheDocument()
    await new Promise((resolve) => setTimeout(resolve, 50)) // the prefill resolves asynchronously
    expect(next.textContent).toBe('Lo que siguePlancha · serie 1')
  })

  test('if there is nothing left to do it says so', async () => {
    for (const n of [1, 2, 3, 4]) { await logSet(squat, n); await logSet(jump, n) }
    for (const n of [1, 2, 3]) await logSet(press, n)
    for (const n of [1, 2]) await logSet(plank, n)
    await startRest(30, 30)
    renderRest()
    expect(await screen.findByText('Era la última serie. Podés terminar la sesión.')).toBeInTheDocument()
  })
})

describe('with another routine active', () => {
  test("the rest shows the day and what comes next from the session's routine", async () => {
    await repos.routines.importDraft(draft(), 'Otra rutina') // remains active
    await logSet(squat, 1)
    await startRest(20)
    renderRest()
    expect(await screen.findByRole('timer')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Lo que sigue' })).toHaveTextContent('Box Jump · serie 1')
  })
})

describe('load as a percentage of the 1RM', () => {
  /** The last time, 60 kg × 8 was done. */
  async function lastTime() {
    const earlier: Session = { ...session, id: crypto.randomUUID(), startedAt: '2026-10-06T10:00:00.000Z', finishedAt: '2026-10-06T11:00:00.000Z', overrides: { swaps: {}, joins: [] } }
    await db.sessions.add(earlier)
    await repos.sessions.logSet({ sessionId: earlier.id, itemId: squat.id, exerciseName: 'Back Squat', setNumber: 1, weightKg: 60, reps: 8, doneAt: '2026-10-06T10:30:00.000Z' })
  }

  test.each([['75%', '75 kg × 5'], ['75 kg', '60 kg × 8']])('with load "%s", "Lo que sigue" says %s', async (targetLoad, shown) => {
    await db.routineItems.update(squat.id, { targetLoad })
    await repos.maxes.add({ exerciseName: 'Back Squat', weightKg: 100, source: 'manual' })
    await lastTime()
    await startRest(60)
    renderRest()
    const next = await screen.findByRole('region', { name: 'Lo que sigue' })
    expect(await within(next).findByText(shown)).toBeInTheDocument()
  })

  test('with a percentage per set, "Lo que sigue" shows the weight of that set', async () => {
    await db.routineItems.update(squat.id, { targetLoad: '70/75/80%' })
    await repos.maxes.add({ exerciseName: 'Back Squat', weightKg: 61, source: 'manual' })
    // the pair alternates: after round 1 comes set 2 of the squat
    await logSet(squat, 1, { weightKg: 42.5 })
    await logSet(jump, 1)
    await startRest(60)
    renderRest()
    const next = await screen.findByRole('region', { name: 'Lo que sigue' })
    expect(await within(next).findByText('45 kg × 5')).toBeInTheDocument()
  })

  test('"Lo que sigue" shows the calculated kilos and recalculates them if the 1RM changes', async () => {
    await db.routineItems.update(squat.id, { targetLoad: '75%' })
    await repos.maxes.add({ exerciseName: 'Back Squat', weightKg: 61, source: 'manual' })
    await startRest(60)
    renderRest()
    const next = await screen.findByRole('region', { name: 'Lo que sigue' })
    expect(await within(next).findByText('45 kg × 5')).toBeInTheDocument()
    await repos.maxes.add({ exerciseName: 'Back Squat', weightKg: 64, source: 'manual' })
    expect(await within(next).findByText('47,5 kg × 5')).toBeInTheDocument()
  })
})
