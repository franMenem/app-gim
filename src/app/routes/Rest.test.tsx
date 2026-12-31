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

/** El reloj y los intervalos se controlan a mano; los timeouts siguen reales para no frenar la base de datos. */
const useClock = () => vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
const advance = (ms: number) => act(async () => { vi.advanceTimersByTime(ms) })

async function startRest(seconds: number, total = seconds) {
  await repos.meta.set('restEndAt', new Date(Date.now() + seconds * 1000).toISOString())
  await repos.meta.set('restFor', String(total))
}

/** Cada serie se hace un segundo después de la anterior: la última registrada es la que acaba de hacerse. */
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

describe('cuenta regresiva', () => {
  test('muestra 1:47 si faltan 107 s y llega a 0 sin desfasarse tras avanzar el reloj', async () => {
    await startRest(107, 180)
    useClock()
    renderRest()

    expect(await screen.findByText('1:47')).toBeInTheDocument()
    expect(screen.getByText('de 3:00')).toBeInTheDocument()

    // el reloj salta de golpe (app en segundo plano): el tiempo sale de la hora de fin, no de contar ticks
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

  test('al volver a abrir la app con restEndAt guardado muestra el tiempo que queda', async () => {
    useClock()
    await startRest(107, 180)
    await advance(30_000) // la app estuvo cerrada medio minuto
    renderRest()
    expect(await screen.findByText('1:17')).toBeInTheDocument()
    expect(screen.getByText('de 3:00')).toBeInTheDocument()
  })

  test('si el descanso ya había terminado hace rato al abrir la pantalla, vuelve al día sin vibrar', async () => {
    useClock()
    await startRest(10)
    await advance(60_000)
    renderRest()
    expect(await screen.findByText('Pantalla del día')).toBeInTheDocument()
    expect(vibrate).not.toHaveBeenCalled()
    expect(await repos.meta.get('restEndAt')).toBeUndefined()
  })

  test('si el descanso vencido se lee antes que la sesión, la espera y vuelve al día', async () => {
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
      await act(() => new Promise((resolve) => setTimeout(resolve, 600))) // más de dos ticks, ya con el fin leído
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

  test('si el descanso ya había terminado y no hay sesión abierta, borra el descanso y va a Inicio', async () => {
    await repos.sessions.finish(session.id, {})
    await startRest(-60)
    const { currentPath } = renderRest()
    expect(await screen.findByText('Inicio')).toBeInTheDocument()
    expect(currentPath()).toBe('/')
    await waitFor(async () => expect(await repos.meta.get('restEndAt')).toBeUndefined())
  })

  test('sin sesión abierta, un descanso vencido va directo a Inicio aunque se haya llegado desde el día', async () => {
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

  test('+15 s y −15 s mueven el fin y lo guardan; −15 s no baja de 0', async () => {
    useClock()
    await startRest(107, 180)
    const { user } = renderRest()
    await screen.findByText('1:47')

    await user.click(screen.getByRole('button', { name: '+15 s' }))
    expect(await screen.findByText('2:02')).toBeInTheDocument()
    expect(Date.parse((await repos.meta.get('restEndAt'))!) - Date.now()).toBe(122_000)

    await user.click(screen.getByRole('button', { name: '−15 s' }))
    expect(await screen.findByText('1:47')).toBeInTheDocument()

    await advance(100_000) // quedan 7 s
    expect(screen.getByText('0:07')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '−15 s' }))
    expect(await screen.findByText('0:00')).toBeInTheDocument()
    expect(Date.parse((await repos.meta.get('restEndAt'))!)).toBeGreaterThanOrEqual(Date.now())
    expect(screen.getByText('¡A la serie!')).toBeInTheDocument()
  })

  test('si se suman más segundos que el total, "de" muestra el total nuevo', async () => {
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

describe('salir del descanso', () => {
  test('al terminar vuelve al día a los 2 s y borra restEndAt y restFor', async () => {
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

  test('Saltar borra restEndAt y restFor y vuelve al día', async () => {
    await startRest(100, 180)
    const { user, currentPath } = renderRest()
    await user.click(await screen.findByRole('button', { name: 'Saltar' }))

    await waitFor(() => expect(currentPath()).toBe(`/dia/${tree.days[0].id}`))
    expect(await repos.meta.get('restEndAt')).toBeUndefined()
    expect(await repos.meta.get('restFor')).toBeUndefined()
    expect(vibrate).not.toHaveBeenCalled()
  })

  test('el botón de cerrar también borra el descanso y vuelve al día', async () => {
    await startRest(100, 180)
    const { user, currentPath } = renderRest()
    await user.click(await screen.findByRole('button', { name: 'Volver al día' }))

    await waitFor(() => expect(currentPath()).toBe(`/dia/${tree.days[0].id}`))
    expect(await repos.meta.get('restEndAt')).toBeUndefined()
    expect(await repos.meta.get('restFor')).toBeUndefined()
  })

  test('sin restEndAt redirige al día', async () => {
    const { currentPath } = renderRest()
    expect(await screen.findByText('Pantalla del día')).toBeInTheDocument()
    expect(currentPath()).toBe(`/dia/${tree.days[0].id}`)
  })

  test('sin restEndAt y sin sesión abierta redirige al inicio', async () => {
    await repos.sessions.finish(session.id, {})
    const { currentPath } = renderRest()
    expect(await screen.findByText('Inicio')).toBeInTheDocument()
    expect(currentPath()).toBe('/')
  })

  test('mientras carga no redirige ni muestra el descanso', async () => {
    await startRest(100, 180)
    renderRest()
    expect(screen.getByText('Cargando…')).toBeInTheDocument()
    expect(screen.queryByText('Pantalla del día')).not.toBeInTheDocument()
    await screen.findByRole('button', { name: 'Saltar' })
  })

  test('si se llegó desde el día, Saltar vuelve a esa misma entrada del historial', async () => {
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

describe('contexto y lo que sigue', () => {
  test('en un par muestra la vuelta completa y lo que sigue con la precarga del historial', async () => {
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
    expect(await within(next).findByText('72,5 kg × 5')).toBeInTheDocument() // la serie 4 toma la última de la sesión anterior
    expect(await within(next).findByText('Excéntrico 3 seg.')).toBeInTheDocument()
  })

  test('lo que sigue saltea la vez tildada sin valores y anuncia los kilos de la anterior', async () => {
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

  test('en la mitad de una vuelta no dice que está completa y lo que sigue es el otro ejercicio', async () => {
    await logSet(squat, 1)
    await startRest(20, 20)
    renderRest()

    expect(await screen.findByText('Par A · vuelta 1 de 4')).toBeInTheDocument()
    const next = screen.getByRole('region', { name: 'Lo que sigue' })
    expect(within(next).getByText('A2 Box Jump · serie 1')).toBeInTheDocument()
    expect(await within(next).findByText('× 3')).toBeInTheDocument() // repeticiones de "reps" sin historial, sin peso
  })

  test('un ejercicio suelto dice qué serie hizo, y un ejercicio con tiempo muestra segundos', async () => {
    for (const n of [1, 2, 3, 4]) { await logSet(squat, n); await logSet(jump, n) }
    await logSet(press, 1, { weightKg: 40, reps: 8 })
    await startRest(90, 90)
    renderRest()

    expect(await screen.findByText('Press Militar · serie 1 de 3 hecha')).toBeInTheDocument()
    const next = screen.getByRole('region', { name: 'Lo que sigue' })
    expect(within(next).getByText('Press Militar · serie 2')).toBeInTheDocument()
    expect(await within(next).findByText('× 8')).toBeInTheDocument()
  })

  test('muestra el nombre de la alternativa cuando el ejercicio fue cambiado', async () => {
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

  test('si no hay precarga (repeticiones sin número y sin historial) no muestra ningún valor', async () => {
    await repos.routines.updateItem({ ...plank, reps: 'al fallo' })
    for (const n of [1, 2, 3, 4]) { await logSet(squat, n); await logSet(jump, n) }
    for (const n of [1, 2, 3]) await logSet(press, n)
    await startRest(30, 30)
    renderRest()

    const next = await screen.findByRole('region', { name: 'Lo que sigue' })
    expect(await within(next).findByText('Plancha · serie 1')).toBeInTheDocument()
    await new Promise((resolve) => setTimeout(resolve, 50)) // la precarga se resuelve de forma asíncrona
    expect(next.textContent).toBe('Lo que siguePlancha · serie 1')
  })

  test('si ya no queda nada por hacer lo dice', async () => {
    for (const n of [1, 2, 3, 4]) { await logSet(squat, n); await logSet(jump, n) }
    for (const n of [1, 2, 3]) await logSet(press, n)
    for (const n of [1, 2]) await logSet(plank, n)
    await startRest(30, 30)
    renderRest()
    expect(await screen.findByText('Era la última serie. Podés terminar la sesión.')).toBeInTheDocument()
  })
})

describe('con otra rutina activa', () => {
  test('el descanso muestra el día y lo que sigue de la rutina de la sesión', async () => {
    await repos.routines.importDraft(draft(), 'Otra rutina') // queda activa
    await logSet(squat, 1)
    await startRest(20)
    renderRest()
    expect(await screen.findByRole('timer')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Lo que sigue' })).toHaveTextContent('Box Jump · serie 1')
  })
})

describe('carga por porcentaje del RM', () => {
  /** La última vez se hizo 60 kg × 8. */
  async function lastTime() {
    const earlier: Session = { ...session, id: crypto.randomUUID(), startedAt: '2026-10-06T10:00:00.000Z', finishedAt: '2026-10-06T11:00:00.000Z', overrides: { swaps: {}, joins: [] } }
    await db.sessions.add(earlier)
    await repos.sessions.logSet({ sessionId: earlier.id, itemId: squat.id, exerciseName: 'Back Squat', setNumber: 1, weightKg: 60, reps: 8, doneAt: '2026-10-06T10:30:00.000Z' })
  }

  test.each([['75%', '75 kg × 5'], ['75 kg', '60 kg × 8']])('con carga "%s", "Lo que sigue" dice %s', async (targetLoad, shown) => {
    await db.routineItems.update(squat.id, { targetLoad })
    await repos.maxes.add({ exerciseName: 'Back Squat', weightKg: 100, source: 'manual' })
    await lastTime()
    await startRest(60)
    renderRest()
    const next = await screen.findByRole('region', { name: 'Lo que sigue' })
    expect(await within(next).findByText(shown)).toBeInTheDocument()
  })

  test('con un porcentaje por serie, "Lo que sigue" muestra el peso de esa serie', async () => {
    await db.routineItems.update(squat.id, { targetLoad: '70/75/80%' })
    await repos.maxes.add({ exerciseName: 'Back Squat', weightKg: 61, source: 'manual' })
    // el par alterna: después de la vuelta 1 sigue la serie 2 de la sentadilla
    await logSet(squat, 1, { weightKg: 42.5 })
    await logSet(jump, 1)
    await startRest(60)
    renderRest()
    const next = await screen.findByRole('region', { name: 'Lo que sigue' })
    expect(await within(next).findByText('45 kg × 5')).toBeInTheDocument()
  })

  test('"Lo que sigue" muestra los kilos calculados y los recalcula si cambia el RM', async () => {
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
