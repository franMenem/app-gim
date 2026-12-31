import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { screen, waitFor, within, fireEvent } from '@testing-library/react'
import { Day } from './Day'
import { Close } from './Close'
import { Rest } from './Rest'
import { repos, renderScreen, resetDb } from '../../test/renderScreen'
import { db } from '../../data/db'
import { swap, join } from '../../domain/overrides'
import { formatShortDate } from '../../lib/format'
import { DOUBLE_TAP_MS } from '../../lib/touch'
import type { RoutineDraft, RoutineItem, RoutineTree, Session, SetLog } from '../../domain/types'

const draft = (): RoutineDraft => ({
  days: [
    {
      name: 'Lunes',
      title: 'Gym A',
      notice: 'Si preferís entrenar sin impacto, cambiá el salto por sprint en bici.',
      items: [
        { block: 'Activación', name: 'Movilidad de cadera', sets: 2, reps: '10', alternatives: [] },
        { block: 'Fuerza', name: 'Back Squat', sets: 3, reps: '5', tempo: '3-1-X', targetLoad: 'Sem 1-2: 75 kg', restSeconds: 0, groupKey: 'A', notes: 'Profundidad completa', alternatives: [{ name: 'Front Squat' }] },
        { block: 'Fuerza', name: 'Box Jump', sets: 3, reps: '3', restSeconds: 0, groupKey: 'A', alternatives: [] },
        { block: 'Accesorios', name: 'Press Militar', sets: 3, reps: '8-10', restSeconds: 90, alternatives: [] },
        { block: 'Accesorios', name: 'Plancha', sets: 2, reps: '30 seg', alternatives: [] },
      ],
    },
    { name: 'Martes', items: [{ block: 'Pecho', name: 'Press Banca', sets: 4, reps: '6', alternatives: [] }] },
  ],
})

let tree: RoutineTree
let session: Session
let squat: RoutineItem, jump: RoutineItem, mobility: RoutineItem, press: RoutineItem, plank: RoutineItem

async function log(item: RoutineItem, setNumber: number, values: Partial<SetLog> = {}, forSession = session, name = item.name) {
  return repos.sessions.logSet({
    sessionId: forSession.id, itemId: item.id, exerciseName: name, setNumber, reps: 5,
    doneAt: new Date().toISOString(), ...values,
  })
}

/** Marks the `count` sets of an exercise as done. */
const finish = async (item: RoutineItem, count = item.sets) => {
  for (let n = 1; n <= count; n++) await log(item, n)
}

/** Session finished on 6 October, to test prefilling with history. */
async function earlierSession(): Promise<Session> {
  const earlier: Session = {
    ...session, id: crypto.randomUUID(), startedAt: '2026-10-06T10:00:00.000Z', finishedAt: '2026-10-06T11:00:00.000Z',
    overrides: { swaps: {}, joins: [] },
  }
  await db.sessions.add(earlier)
  return earlier
}

function renderDay(dayId = tree.days[0].id) {
  return renderScreen(`/dia/${dayId}`, {
    '/': <div>Inicio</div>,
    '/dia/:dayId': <Day />,
    '/descanso': <div>Pantalla de descanso</div>,
    '/cierre': <div>Pantalla de cierre</div>,
  })
}

const card = (name: string) => screen.findByRole('article', { name })

beforeEach(async () => {
  await resetDb()
  const routine = await repos.routines.importDraft(draft(), 'Rutina de prueba')
  tree = (await repos.routines.getTree(routine.id))!
  ;[mobility, squat, jump, press, plank] = tree.days[0].items
  session = await repos.sessions.start(routine.id, tree.days[0].id)
})

describe('encabezado y estructura', () => {
  test('muestra el día, el aviso, el tiempo y cuántos ejercicios van hechos', async () => {
    await db.sessions.update(session.id, { startedAt: new Date(Date.now() - 32 * 60000).toISOString() })
    await finish(mobility)
    renderDay()

    expect(await screen.findByRole('heading', { name: 'Lunes · Gym A', level: 1 })).toBeInTheDocument()
    expect(screen.getByText('32 min · 1 de 5 ejercicios')).toBeInTheDocument()
    expect(screen.getByText('Si preferís entrenar sin impacto, cambiá el salto por sprint en bici.')).toBeInTheDocument()
    const bar = screen.getByRole('progressbar', { name: 'Progreso de la sesión' })
    expect(bar).toHaveAttribute('aria-valuenow', '1')
    expect(bar).toHaveAttribute('aria-valuemax', '5')
  })

  test('el título largo del día va debajo del encabezado, en una línea chica', async () => {
    await db.routineDays.update(tree.days[0].id, { title: 'Gym A · Piernas (cuádriceps) + pecho + tríceps + core' })
    renderDay()

    const heading = await screen.findByRole('heading', { name: 'Lunes · Gym A', level: 1 })
    expect(heading).not.toHaveTextContent('Piernas')
    const subtitle = screen.getByText('Piernas (cuádriceps) + pecho + tríceps + core')
    expect(subtitle).toHaveClass('truncate', 'text-muted')
    expect(screen.getByText(/ejercicios$/)).toBeInTheDocument()
  })

  test('un título sin " · " queda entero en el encabezado y no agrega la línea chica', async () => {
    renderDay()
    await screen.findByRole('heading', { name: 'Lunes · Gym A', level: 1 })
    expect(screen.getByRole('banner').querySelectorAll('span.truncate')).toHaveLength(0)
  })

  test('una serie sola muestra solo las repeticiones, en la tarjeta abierta y en la compacta', async () => {
    await db.routineItems.update(mobility.id, { sets: 1, reps: '60 seg c/zona' })
    await db.routineItems.update(plank.id, { sets: 1, reps: '60 seg c/zona' })
    renderDay()

    const open = within(await card('Movilidad de cadera'))
    expect(open.getByText('60 seg c/zona')).toBeInTheDocument()
    expect(open.queryByText(/1 ×/)).not.toBeInTheDocument()
    const compact = screen.getByRole('button', { name: /Plancha/ })
    expect(compact).toHaveTextContent('60 seg c/zona')
    expect(compact).not.toHaveTextContent('1 ×')
    expect(screen.getByRole('button', { name: /Press Militar/ })).toHaveTextContent('3 × 8-10')
  })

  test('un ejercicio cuenta como hecho solo cuando todas sus series están tildadas', async () => {
    await finish(mobility, 1)
    renderDay()
    expect(await screen.findByText(/0 de 5 ejercicios/)).toBeInTheDocument()
  })

  test('un bloque con todas sus series hechas se muestra plegado', async () => {
    await finish(mobility)
    const { user } = renderDay()

    const header = await screen.findByRole('button', { name: /Activación/ })
    expect(header).toHaveTextContent('1 de 1')
    expect(header).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Movilidad de cadera')).not.toBeInTheDocument()

    await user.click(header)
    expect(await screen.findByText('Movilidad de cadera')).toBeInTheDocument()
  })

  test('la unidad que sigue está resaltada y las demás aparecen compactas hasta tocarlas', async () => {
    await finish(mobility)
    const { user } = renderDay()
    const squatCard = await card('Back Squat')
    expect(squatCard.parentElement?.parentElement).toHaveClass('border-accent')
    expect(screen.getByText('PAR A · VUELTA 1 DE 3')).toBeInTheDocument()

    expect(screen.queryByRole('article', { name: 'Press Militar' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Press Militar/ }))
    expect(await card('Press Militar')).toBeInTheDocument()
  })

  test('el segundo ejercicio de un par del archivo se marca como transferencia explosiva', async () => {
    await finish(mobility)
    renderDay()
    await card('Box Jump')
    expect(screen.getAllByText('Transferencia · explosivo')).toHaveLength(1)
    expect(within(await card('Box Jump')).getByText('Transferencia · explosivo')).toBeInTheDocument()
    expect(within(await card('Back Squat')).getByText('A1')).toBeInTheDocument()
    expect(within(await card('Box Jump')).getByText('A2')).toBeInTheDocument()
  })

  test('muestra tempo, carga objetivo y la nota del ejercicio al tocar Nota', async () => {
    await finish(mobility)
    const { user } = renderDay()
    const squatCard = within(await card('Back Squat'))
    expect(squatCard.getByText('Tempo 3-1-X · Objetivo Sem 1-2: 75 kg')).toBeInTheDocument()
    expect(squatCard.queryByText('Profundidad completa')).not.toBeInTheDocument()
    await user.click(squatCard.getByRole('button', { name: 'Nota' }))
    expect(squatCard.getByText('Profundidad completa')).toBeInTheDocument()
    expect(within(await card('Box Jump')).queryByRole('button', { name: 'Nota' })).not.toBeInTheDocument()
  })

  test('muestra "La vez anterior" con el peso y las repeticiones de cada serie', async () => {
    const previous = await earlierSession()
    for (const n of [1, 2, 3]) await log(squat, n, { weightKg: 72.5, reps: 5, doneAt: '2026-10-06T10:30:00.000Z' }, previous)
    await finish(mobility)
    renderDay()
    expect(await screen.findByText(`La vez anterior (${formatShortDate('2026-10-06T10:30:00.000Z')}): 72,5 kg × 5 · 5 · 5`)).toBeInTheDocument()
  })
})

describe('registrar series', () => {
  test('tocar la serie que sigue la registra con la precarga y resalta la siguiente del par (A2 serie 1)', async () => {
    const previous = await earlierSession()
    for (const n of [1, 2, 3]) await log(squat, n, { weightKg: 72.5, reps: 5, doneAt: '2026-10-06T10:30:00.000Z' }, previous)
    await finish(mobility)
    const { user } = renderDay()

    const squatCard = within(await card('Back Squat'))
    await user.click(squatCard.getByRole('button', { name: 'Serie 1, la que sigue: 72,5 kg por 5' }))

    await waitFor(async () => expect((await repos.sessions.logsForSession(session.id)).filter((l) => l.itemId === squat.id)).toHaveLength(1))
    const saved = (await repos.sessions.logsForSession(session.id)).find((l) => l.itemId === squat.id)!
    expect(saved).toMatchObject({ exerciseName: 'Back Squat', exerciseKey: 'back squat', setNumber: 1, weightKg: 72.5, reps: 5 })

    expect(await squatCard.findByRole('button', { name: 'Serie 1 hecha: 72,5 kg por 5' })).toBeInTheDocument()
    const jumpCard = within(await card('Box Jump'))
    expect(await jumpCard.findByRole('button', { name: 'Serie 1, la que sigue: 3 repeticiones' })).toBeInTheDocument()
    expect(squatCard.queryByRole('button', { name: /Serie 2, la que sigue/ })).not.toBeInTheDocument()
    expect(screen.getByText('PAR A · VUELTA 1 DE 3')).toBeInTheDocument()
  })

  test('sin historial la precarga toma las repeticiones de "reps" y los ejercicios con tiempo registran la duración', async () => {
    await finish(mobility)
    await finish(squat)
    await finish(jump)
    await finish(press)
    const { user } = renderDay()
    const plankCard = within(await card('Plancha'))
    await user.click(plankCard.getByRole('button', { name: 'Serie 1, la que sigue: 30 segundos' }))
    await waitFor(async () => expect((await repos.sessions.logsForSession(session.id)).filter((l) => l.itemId === plank.id)).toHaveLength(1))
    const saved = (await repos.sessions.logsForSession(session.id)).find((l) => l.itemId === plank.id)!
    expect(saved.durationSeconds).toBe(30)
    expect(saved.reps).toBeUndefined()
    expect(saved.weightKg).toBeUndefined()
  })

  test('tocar dos veces seguidas la misma serie la registra una sola vez', async () => {
    await finish(mobility)
    const { user } = renderDay()
    const button = await within(await card('Back Squat')).findByRole('button', { name: /Serie 1, la que sigue/ })
    await user.dblClick(button)
    await waitFor(async () => expect((await repos.sessions.logsForSession(session.id)).filter((l) => l.itemId === squat.id)).toHaveLength(1))
    await new Promise((r) => setTimeout(r, 50))
    expect((await repos.sessions.logsForSession(session.id)).filter((l) => l.itemId === squat.id && l.setNumber === 1)).toHaveLength(1)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('se puede tildar una serie fuera de orden y "lo que sigue" se recalcula', async () => {
    await finish(mobility)
    const { user } = renderDay()
    const squatCard = within(await card('Back Squat'))
    await user.click(await squatCard.findByRole('button', { name: 'Serie 3: 5 repeticiones' }))
    expect(await squatCard.findByRole('button', { name: 'Serie 3 hecha: 5 repeticiones' })).toBeInTheDocument()
    expect(squatCard.getByRole('button', { name: 'Serie 1, la que sigue: 5 repeticiones' })).toBeInTheDocument()
  })

  test('recargar la pantalla con la sesión abierta conserva las series tildadas', async () => {
    await finish(mobility)
    const first = renderDay()
    await first.user.click(await within(await card('Back Squat')).findByRole('button', { name: /Serie 1, la que sigue/ }))
    await within(await card('Back Squat')).findByRole('button', { name: /Serie 1 hecha/ })
    first.unmount()

    renderDay()
    expect(await within(await card('Back Squat')).findByRole('button', { name: /Serie 1 hecha/ })).toBeInTheDocument()
    expect(await repos.sessions.logsForSession(session.id)).toHaveLength(mobility.sets + 1)
  })

  test('un ejercicio cambiado por una alternativa guarda con el nombre de la alternativa y precarga de su historial', async () => {
    const earlier = await earlierSession()
    await log(squat, 1, { weightKg: 60, reps: 6, doneAt: '2026-10-06T10:30:00.000Z' }, earlier, 'Front Squat')
    await repos.sessions.setOverrides(session.id, swap(session.overrides, squat.id, 'Front Squat'))
    await finish(mobility)
    const { user } = renderDay()

    const squatCard = within(await card('Front Squat'))
    expect(squatCard.getByText('En lugar de Back Squat')).toBeInTheDocument()
    await user.click(await squatCard.findByRole('button', { name: 'Serie 1, la que sigue: 60 kg por 6' }))

    await waitFor(async () => expect((await repos.sessions.logsForSession(session.id)).filter((l) => l.itemId === squat.id)).toHaveLength(1))
    const saved = (await repos.sessions.logsForSession(session.id)).find((l) => l.itemId === squat.id)!
    expect(saved).toMatchObject({ itemId: squat.id, exerciseName: 'Front Squat', exerciseKey: 'front squat', weightKg: 60, reps: 6 })
  })

  test('una superserie armada en la sesión se alterna serie a serie y avisa que vale solo hoy', async () => {
    await repos.sessions.setOverrides(session.id, join(session.overrides, [press.id, plank.id]))
    await finish(mobility)
    await finish(squat)
    await finish(jump)
    const { user } = renderDay()

    expect(await screen.findByText('Superserie de hoy · solo esta sesión')).toBeInTheDocument()
    const pressCard = within(await card('Press Militar'))
    await user.click(await pressCard.findByRole('button', { name: /Serie 1, la que sigue/ }))
    expect(await within(await card('Plancha')).findByRole('button', { name: /Serie 1, la que sigue/ })).toBeInTheDocument()
  })
})

describe('editar y destildar', () => {
  test('editar el peso a "72,5" guarda 72.5 y lo muestra como "72,5 kg"', async () => {
    await finish(mobility)
    const done = await log(squat, 1, { weightKg: 70, reps: 5 })
    const { user } = renderDay()

    // the set was done moments ago: we wait for the double-tap window to pass
    await new Promise((r) => setTimeout(r, 700))
    await user.click(await within(await card('Back Squat')).findByRole('button', { name: 'Serie 1 hecha: 70 kg por 5' }))
    const dialog = await screen.findByRole('dialog', { name: 'Serie 1 · Back Squat' })
    const weight = within(dialog).getByLabelText('Peso (kg)')
    expect(weight).toHaveValue('70')
    expect(weight).toHaveAttribute('inputmode', 'decimal')
    await user.clear(weight)
    await user.type(weight, '72,5')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))

    expect(await within(await card('Back Squat')).findByRole('button', { name: 'Serie 1 hecha: 72,5 kg por 5' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    const stored = (await repos.sessions.logsForSession(session.id)).find((l) => l.id === done.id)!
    expect(stored.weightKg).toBe(72.5)
    expect(stored.reps).toBe(5)
  })

  test('también acepta el peso con punto y vaciarlo deja la serie sin peso', async () => {
    await finish(mobility)
    const done = await log(squat, 1, { weightKg: 70, reps: 5, doneAt: '2026-10-20T10:00:00.000Z' })
    const { user } = renderDay()
    const open = async () => {
      await user.click(await within(await card('Back Squat')).findByRole('button', { name: /Serie 1 hecha/ }))
      return screen.findByRole('dialog')
    }
    let dialog = await open()
    await user.clear(within(dialog).getByLabelText('Peso (kg)'))
    await user.type(within(dialog).getByLabelText('Peso (kg)'), '72.5')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(async () => expect((await db.setLogs.get(done.id))?.weightKg).toBe(72.5))

    dialog = await open()
    await user.clear(within(dialog).getByLabelText('Peso (kg)'))
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(async () => expect(await db.setLogs.get(done.id)).not.toHaveProperty('weightKg'))
    expect(await within(await card('Back Squat')).findByRole('button', { name: 'Serie 1 hecha: 5 repeticiones' })).toBeInTheDocument()
  })

  test('un peso que no es un número no se guarda y avisa', async () => {
    await finish(mobility)
    const done = await log(squat, 1, { weightKg: 70, reps: 5, doneAt: '2026-10-20T10:00:00.000Z' })
    const { user } = renderDay()
    await user.click(await within(await card('Back Squat')).findByRole('button', { name: /Serie 1 hecha/ }))
    const dialog = await screen.findByRole('dialog')
    await user.clear(within(dialog).getByLabelText('Peso (kg)'))
    await user.type(within(dialog).getByLabelText('Peso (kg)'), 'pesado')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Escribí el peso con números, por ejemplo 72,5.')
    expect((await db.setLogs.get(done.id))?.weightKg).toBe(70)
  })

  test('destildar borra la serie y vuelve a ser la que sigue', async () => {
    await finish(mobility)
    const done = await log(squat, 1, { weightKg: 70, reps: 5, doneAt: '2026-10-20T10:00:00.000Z' })
    const { user } = renderDay()
    await user.click(await within(await card('Back Squat')).findByRole('button', { name: 'Serie 1 hecha: 70 kg por 5' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Destildar' }))

    await waitFor(async () => expect(await db.setLogs.get(done.id)).toBeUndefined())
    expect(await within(await card('Back Squat')).findByRole('button', { name: /Serie 1, la que sigue/ })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('mantener presionada una serie pendiente abre el editor y guardar la tilda con esos valores', async () => {
    await finish(mobility)
    const { user } = renderDay()
    const cell = await within(await card('Back Squat')).findByRole('button', { name: /Serie 2: 5 repeticiones/ })

    fireEvent.pointerDown(cell)
    const dialog = await screen.findByRole('dialog', { name: 'Serie 2 · Back Squat' }, { timeout: 1500 })
    fireEvent.pointerUp(cell)
    fireEvent.click(cell) // the tap that follows the release does not tick the set
    expect(await repos.sessions.logsForSession(session.id)).toHaveLength(mobility.sets)

    await user.type(within(dialog).getByLabelText('Peso (kg)'), '80')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(async () => expect((await repos.sessions.logsForSession(session.id)).filter((l) => l.itemId === squat.id)).toHaveLength(1))
    const saved = (await repos.sessions.logsForSession(session.id)).find((l) => l.itemId === squat.id)!
    expect(saved).toMatchObject({ setNumber: 2, weightKg: 80, reps: 5, exerciseName: 'Back Squat' })
  })

  test('soltar antes de los 500 ms es un toque común y no abre el editor', async () => {
    await finish(mobility)
    const { user } = renderDay()
    const cell = await within(await card('Back Squat')).findByRole('button', { name: /Serie 1, la que sigue/ })
    await user.click(cell)
    await waitFor(async () => expect((await repos.sessions.logsForSession(session.id)).filter((l) => l.itemId === squat.id)).toHaveLength(1))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('descanso', () => {
  test('al tildar una serie con descanso guarda restEndAt y navega a /descanso', async () => {
    await finish(mobility)
    await finish(squat)
    await finish(jump)
    const { user, currentPath } = renderDay()
    const before = Date.now()
    await user.click(await within(await card('Press Militar')).findByRole('button', { name: /Serie 1, la que sigue/ }))

    expect(await screen.findByText('Pantalla de descanso')).toBeInTheDocument()
    expect(currentPath()).toBe('/descanso')
    const end = Date.parse((await repos.meta.get('restEndAt'))!)
    expect(end).toBeGreaterThanOrEqual(before + 90_000)
    expect(end).toBeLessThan(Date.now() + 91_000)
    expect(await repos.meta.get('restFor')).toBe('90')
  })

  test('sin descanso (vacío o 0) se queda en el día', async () => {
    await finish(mobility)
    const { user, currentPath } = renderDay()
    await user.click(await within(await card('Back Squat')).findByRole('button', { name: /Serie 1, la que sigue/ })) // restSeconds 0
    await within(await card('Back Squat')).findByRole('button', { name: /Serie 1 hecha/ })
    expect(currentPath()).toBe(`/dia/${tree.days[0].id}`)
    expect(await repos.meta.get('restEndAt')).toBeUndefined()
    expect(screen.queryByText('Pantalla de descanso')).not.toBeInTheDocument()
  })

  test('editar una serie ya hecha no dispara el descanso', async () => {
    await finish(mobility)
    await finish(press)
    await log(squat, 1, { reps: 5, doneAt: '2026-10-20T10:00:00.000Z' })
    const { user, currentPath } = renderDay()
    await user.click(await within(await card('Back Squat')).findByRole('button', { name: /Serie 1 hecha/ }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(currentPath()).toBe(`/dia/${tree.days[0].id}`)
  })
})

describe('pantalla encendida', () => {
  afterEach(() => { Reflect.deleteProperty(navigator, 'wakeLock') })

  test('mientras la sesión está abierta pide que la pantalla no se apague', async () => {
    const release = vi.fn(async () => undefined)
    const request = vi.fn(async () => ({ released: false, release }))
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } })
    const view = renderDay()
    await screen.findByRole('heading', { name: 'Lunes · Gym A', level: 1 })
    await waitFor(() => expect(request).toHaveBeenCalledWith('screen'))
    view.unmount()
    await waitFor(() => expect(release).toHaveBeenCalled())
  })
})

describe('navegación', () => {
  test('Historial lleva al historial del ejercicio con el nombre que se está haciendo', async () => {
    await finish(mobility)
    await repos.sessions.setOverrides(session.id, swap(session.overrides, squat.id, 'Sentadilla frontal'))
    const { user, currentPath } = renderDay()
    await user.click(within(await card('Sentadilla frontal')).getByRole('button', { name: 'Historial' }))
    expect(currentPath()).toBe('/historial/sentadilla%20frontal')
  })

  test('Terminar sesión lleva al cierre', async () => {
    const { user, currentPath } = renderDay()
    await user.click(await screen.findByRole('link', { name: 'Terminar sesión' }))
    expect(currentPath()).toBe('/cierre')
  })

  test('el botón de volver lleva al inicio sin cerrar la sesión', async () => {
    const { user, currentPath } = renderDay()
    await user.click(await screen.findByRole('link', { name: 'Volver al inicio' }))
    expect(currentPath()).toBe('/')
    expect(await repos.sessions.getOpen()).toBeDefined()
  })

  test('sin sesión abierta vuelve al inicio', async () => {
    await repos.sessions.finish(session.id, {})
    const { currentPath } = renderDay()
    expect(await screen.findByText('Inicio')).toBeInTheDocument()
    expect(currentPath()).toBe('/')
  })

  test('si la sesión abierta es de otro día, abre ese día', async () => {
    const { currentPath } = renderDay(tree.days[1].id)
    await screen.findByRole('heading', { name: 'Lunes · Gym A', level: 1 })
    expect(currentPath()).toBe(`/dia/${tree.days[0].id}`)
  })

  test('mientras carga no muestra el inicio ni un mensaje de vacío', async () => {
    renderDay()
    expect(screen.queryByText('Inicio')).not.toBeInTheDocument()
    expect(screen.getByText('Cargando…')).toBeInTheDocument()
    await screen.findByRole('heading', { name: 'Lunes · Gym A', level: 1 })
  })

  test('Cambiar y Juntar con otro ejercicio ya están como botones (los implementa la Tarea 15)', async () => {
    await finish(mobility)
    renderDay()
    expect(within(await card('Back Squat')).getByRole('button', { name: 'Cambiar' })).toBeInTheDocument()
    expect(within(await card('Back Squat')).queryByRole('button', { name: 'Juntar con otro ejercicio' })).not.toBeInTheDocument() // belongs to a pair from the file
  })

  test('un ejercicio suelto sin series hechas ofrece Juntar con otro ejercicio', async () => {
    await finish(mobility)
    await finish(squat)
    await finish(jump)
    renderDay()
    expect(within(await card('Press Militar')).getByRole('button', { name: 'Juntar con otro ejercicio' })).toBeInTheDocument()
  })
})

describe('cuando algo falla', () => {
  afterEach(() => vi.restoreAllMocks())

  test('si falla la precarga del historial, el día igual se abre y precarga desde "reps"', async () => {
    vi.spyOn(repos.history, 'lastValuedLogs').mockRejectedValue(new Error('sin historial'))
    await finish(mobility)
    renderDay()
    expect(await within(await card('Back Squat')).findByRole('button', { name: 'Serie 1, la que sigue: 5 repeticiones' })).toBeInTheDocument()
    expect(screen.queryByText('Cargando…')).not.toBeInTheDocument()
  })

  test('cambiar un ejercicio que no se puede guardar muestra su propio mensaje', async () => {
    vi.spyOn(repos.sessions, 'setOverrides').mockRejectedValue(new Error('falla'))
    await finish(mobility)
    const { user } = renderDay()
    await user.click(within(await card('Back Squat')).getByRole('button', { name: 'Cambiar' }))
    await user.click(await screen.findByRole('button', { name: 'Front Squat' }))
    await user.click(screen.getByRole('button', { name: 'Cambiar por Front Squat' }))
    expect(await screen.findByText('No se pudo cambiar el ejercicio')).toBeInTheDocument()
    expect(screen.queryByText(/No se pudo guardar la serie/)).not.toBeInTheDocument()
  })

  test('juntar ejercicios que no se puede guardar muestra su propio mensaje', async () => {
    vi.spyOn(repos.sessions, 'setOverrides').mockRejectedValue(new Error('falla'))
    await finish(mobility)
    await finish(squat)
    await finish(jump)
    const { user } = renderDay()
    await user.click(within(await card('Press Militar')).getByRole('button', { name: 'Juntar con otro ejercicio' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Juntar con otro ejercicio' }))
    await user.click(dialog.getByRole('button', { name: /Plancha/ }))
    await user.click(dialog.getByRole('button', { name: /Juntar los 2 ejercicios/ }))
    expect(await screen.findByText('No se pudieron juntar los ejercicios')).toBeInTheDocument()
  })

  test('separar una superserie que no se puede guardar muestra su propio mensaje', async () => {
    await repos.sessions.setOverrides(session.id, join(session.overrides, [press.id, plank.id]))
    await finish(mobility)
    await finish(squat)
    await finish(jump)
    const { user } = renderDay()
    await screen.findByText('Superserie de hoy · solo esta sesión')
    vi.spyOn(repos.sessions, 'setOverrides').mockRejectedValue(new Error('falla'))
    await user.click(screen.getByRole('button', { name: 'Separar' }))
    expect(await screen.findByText('No se pudo separar la superserie')).toBeInTheDocument()
  })

  test('el aviso no se borra al empezar otra operación, sino cuando esa termina bien', async () => {
    const failing = vi.spyOn(repos.sessions, 'setOverrides').mockRejectedValue(new Error('falla'))
    await finish(mobility)
    const { user } = renderDay()
    await user.click(within(await card('Back Squat')).getByRole('button', { name: 'Cambiar' }))
    await user.click(await screen.findByRole('button', { name: 'Front Squat' }))
    await user.click(screen.getByRole('button', { name: 'Cambiar por Front Squat' }))
    expect(await screen.findByText('No se pudo cambiar el ejercicio')).toBeInTheDocument()
    failing.mockRestore()

    const realLogSet = repos.sessions.logSet.bind(repos.sessions)
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    vi.spyOn(repos.sessions, 'logSet').mockImplementation(async (log) => { await gate; return realLogSet(log) })
    await user.click(await within(await card('Back Squat')).findByRole('button', { name: /Serie 1, la que sigue/ }))
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.getByText('No se pudo cambiar el ejercicio')).toBeInTheDocument()
    release()
    await waitFor(() => expect(screen.queryByText('No se pudo cambiar el ejercicio')).not.toBeInTheDocument())
  })

  test('si no se puede guardar una serie, el aviso sigue siendo el de la serie', async () => {
    await finish(mobility)
    vi.spyOn(repos.sessions, 'logSet').mockRejectedValue(new Error('falla'))
    const { user } = renderDay()
    await user.click(await within(await card('Back Squat')).findByRole('button', { name: /Serie 1, la que sigue/ }))
    expect(await screen.findByText('No se pudo guardar la serie. Probá de nuevo.')).toBeInTheDocument()
  })
})

describe('descartar la sesión', () => {
  test('mientras no hay ninguna serie ofrece Descartar sesión y al tocarlo borra la sesión y vuelve al inicio', async () => {
    const { user, currentPath } = renderDay()
    await user.click(await screen.findByRole('button', { name: 'Descartar sesión' }))
    await waitFor(() => expect(currentPath()).toBe('/'))
    expect(await repos.sessions.getOpen()).toBeUndefined()
    expect(await db.sessions.count()).toBe(0)
  })

  test('con una serie registrada ya no se ofrece', async () => {
    await log(mobility, 1)
    renderDay()
    await card('Movilidad de cadera')
    expect(screen.queryByRole('button', { name: 'Descartar sesión' })).not.toBeInTheDocument()
  })

  test('si no se puede descartar, lo avisa', async () => {
    vi.spyOn(repos.sessions, 'discard').mockRejectedValue(new Error('falla'))
    const { user } = renderDay()
    await user.click(await screen.findByRole('button', { name: 'Descartar sesión' }))
    expect(await screen.findByText('No se pudo descartar la sesión')).toBeInTheDocument()
    vi.restoreAllMocks()
  })
})

describe('con otra rutina activa', () => {
  test('con otra rutina activa, la sesión abierta se puede seguir, descansar y terminar', async () => {
    await repos.routines.updateItem({ ...squat, groupKey: undefined, restSeconds: 90 })
    await repos.routines.importDraft(draft(), 'Otra rutina') // remains active
    await finish(mobility)
    const { user, currentPath } = renderScreen(`/dia/${tree.days[0].id}`, {
      '/': <div>Inicio</div>,
      '/dia/:dayId': <Day />,
      '/descanso': <Rest />,
      '/cierre': <Close />,
    })

    const squatCard = await card('Back Squat')
    await user.click(within(squatCard).getAllByRole('button', { name: /serie 1/i })[0])
    expect(await screen.findByRole('timer')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Lo que sigue' })).toHaveTextContent('Back Squat · serie 2')

    await user.click(screen.getByRole('button', { name: 'Saltar' }))
    await user.click(await screen.findByRole('link', { name: 'Terminar sesión' }))
    expect(await screen.findByRole('heading', { name: 'Lunes · Gym A', level: 1 })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Guardar y terminar' }))
    await waitFor(() => expect(currentPath()).toBe('/'))

    expect(await repos.sessions.getOpen()).toBeUndefined()
    expect((await db.sessions.get(session.id))?.finishedAt).toBeDefined()
    expect(await repos.sessions.logsForSession(session.id)).toHaveLength(3)
  })
})

describe('la sincronización cambia la sesión abierta con la pantalla a la vista', () => {
  /** What `applyRemote` does on a conflict: the local one is closed and another one, of the same day, is left open. */
  const switchSession = () =>
    db.transaction('rw', db.sessions, async () => {
      await db.sessions.update(session.id, { finishedAt: new Date().toISOString() })
      await db.sessions.add({ ...session, id: 'otra', startedAt: new Date().toISOString() })
    })

  test('el editor abierto para la sesión anterior se cierra: nada se escribe en la nueva', async () => {
    const view = renderDay()
    const sets = await screen.findAllByRole('button', { name: /Serie 1/ })
    fireEvent.pointerDown(sets[0]) // long press opens the editor
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    await switchSession()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(view.currentPath()).toBe(`/dia/${tree.days[0].id}`)
    expect(await db.setLogs.count()).toBe(0)
  })

  test('las series de la sesión anterior no aparecen como hechas en la nueva', async () => {
    await finish(squat)
    renderDay()
    await screen.findByRole('progressbar')
    await waitFor(() => expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1'))
    await switchSession()
    await waitFor(() => expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0'))
  })
})

describe('Close con la sesión cambiada', () => {
  test('lo que se estaba respondiendo no se guarda en otra sesión: vuelve a Inicio', async () => {
    await log(squat, 1)
    const view = renderScreen('/cierre', { '/': <div>Inicio</div>, '/cierre': <Close /> })
    await view.user.type(await screen.findByLabelText('Nota de la sesión'), 'me dolió')
    await db.transaction('rw', db.sessions, async () => {
      await db.sessions.update(session.id, { finishedAt: new Date().toISOString() })
      await db.sessions.add({ ...session, id: 'otra', startedAt: new Date().toISOString() })
    })
    await waitFor(() => expect(view.currentPath()).toBe('/'))
    expect((await db.sessions.get('otra'))?.finishedAt).toBeUndefined()
    expect((await db.sessions.get('otra'))?.notes).toBeUndefined()
  })
})

describe('Rest con la sesión cambiada', () => {
  test('muestra la sesión nueva sin series de la anterior y saltear no escribe en ninguna sesión', async () => {
    await log(squat, 1)
    await repos.meta.set('restEndAt', new Date(Date.now() + 60_000).toISOString())
    await repos.meta.set('restFor', '60')
    const view = renderScreen('/descanso', { '/': <div>Inicio</div>, '/dia/:dayId': <div>Pantalla del día</div>, '/descanso': <Rest /> })
    expect(await screen.findByRole('region', { name: 'Lo que sigue' })).toBeInTheDocument()
    expect(await screen.findByText(/serie 1 de 3 hecha|vuelta 1 de 3/)).toBeInTheDocument()

    // how `applyRemote` leaves things: another session open, of the second day, and the rest deleted separately
    await db.transaction('rw', db.sessions, async () => {
      await db.sessions.update(session.id, { finishedAt: new Date().toISOString() })
      await db.sessions.add({ ...session, id: 'otra', dayId: tree.days[1].id, startedAt: new Date().toISOString() })
    })
    await waitFor(() => expect(screen.queryByText(/serie 1 de 3 hecha|vuelta 1 de 3/)).not.toBeInTheDocument())
    expect(await screen.findByText(/Press Banca · serie 1/)).toBeInTheDocument()

    const before = await db.sessions.toArray()
    await view.user.click(screen.getByRole('button', { name: 'Saltar' }))
    expect(await db.sessions.toArray()).toEqual(before)
    expect(await db.setLogs.count()).toBe(1)
  })
})

describe('carga por porcentaje del RM', () => {
  const addMax = (name: string, weightKg: number) => repos.maxes.add({ exerciseName: name, weightKg, source: 'manual' })
  const load = (item: RoutineItem, targetLoad: string) => db.routineItems.update(item.id, { targetLoad })
  const squatLogs = async () => (await repos.sessions.logsForSession(session.id)).filter((l) => l.itemId === squat.id)
  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()

  afterEach(() => vi.restoreAllMocks())
  beforeEach(async () => {
    await load(squat, '75%')
    await finish(mobility)
  })

  test('con RM muestra los kilos y de dónde salen, en vez del objetivo', async () => {
    await addMax('Back Squat', 61)
    renderDay()
    const squatCard = within(await card('Back Squat'))
    expect(squatCard.getByText('75% de tu RM de 61 kg').previousSibling).toHaveTextContent(/^45 kg$/)
    expect(squatCard.queryByText(/Objetivo/)).not.toBeInTheDocument()
    expect(squatCard.getByText('Tempo 3-1-X')).toBeInTheDocument()
    expect(squatCard.getByRole('button', { name: 'Serie 1, la que sigue: 45 kg por 5' })).toBeInTheDocument()
    expect(squatCard.getByRole('button', { name: 'Serie 3: 45 kg por 5' })).toBeInTheDocument()
  })

  test('tildar registra los kilos calculados, y no la última sesión', async () => {
    const previous = await earlierSession()
    await log(squat, 1, { weightKg: 70, doneAt: '2026-10-06T10:30:00.000Z' }, previous)
    await addMax('Back Squat', 61)
    const { user } = renderDay()
    await user.click(await within(await card('Back Squat')).findByRole('button', { name: /Serie 1, la que sigue: 45 kg/ }))
    await waitFor(async () => expect((await squatLogs()).map((l) => l.weightKg)).toEqual([45]))
  })

  test('con porcentaje las repeticiones salen de la rutina, no de la última sesión', async () => {
    const previous = await earlierSession()
    await log(squat, 1, { weightKg: 60, reps: 8, doneAt: '2026-10-06T10:30:00.000Z' }, previous)
    await addMax('Back Squat', 100)
    const { user } = renderDay()
    await user.click(await within(await card('Back Squat')).findByRole('button', { name: 'Serie 1, la que sigue: 75 kg por 5' }))
    await waitFor(async () => expect((await squatLogs()).filter((l) => l.sessionId === session.id)).toMatchObject([{ weightKg: 75, reps: 5 }]))
  })

  test('con peso fijo siguen saliendo las repeticiones de la última vez', async () => {
    await load(squat, '75 kg')
    const previous = await earlierSession()
    await log(squat, 1, { weightKg: 60, reps: 8, doneAt: '2026-10-06T10:30:00.000Z' }, previous)
    renderDay()
    expect(within(await card('Back Squat')).getByRole('button', { name: 'Serie 1, la que sigue: 60 kg por 8' })).toBeInTheDocument()
  })

  test('cambiar el RM mueve las series sin hacer y no las hechas', async () => {
    await addMax('Back Squat', 61)
    await log(squat, 1, { weightKg: 45 })
    renderDay()
    const squatCard = within(await card('Back Squat'))
    expect(squatCard.getByRole('button', { name: 'Serie 2: 45 kg por 5' })).toBeInTheDocument()
    await addMax('Back Squat', 64)
    expect(await squatCard.findByRole('button', { name: 'Serie 2: 47,5 kg por 5' })).toBeInTheDocument()
    expect(squatCard.getByRole('button', { name: 'Serie 1 hecha: 45 kg por 5' })).toBeInTheDocument()
  })

  test('sin RM dice que falta, precarga la última vez y deja cargarlo desde la tarjeta', async () => {
    const previous = await earlierSession()
    await log(squat, 1, { weightKg: 50, reps: 5, doneAt: daysAgo(3) }, previous)
    const { user } = renderDay()
    const squatCard = within(await card('Back Squat'))
    expect(squatCard.getByText('Objetivo 75%')).toBeInTheDocument()
    expect(squatCard.getByText('Falta tu RM para calcular los kilos')).toBeInTheDocument()
    expect(squatCard.getByRole('button', { name: 'Serie 1, la que sigue: 50 kg por 5' })).toBeInTheDocument()

    const button = squatCard.getByRole('button', { name: 'Cargar RM' })
    expect(button).toHaveClass('h-11')
    await user.click(button)
    const dialog = within(await screen.findByRole('dialog', { name: 'Tu RM de Back Squat' }))
    // 50 × 5 estimates 58
    expect(dialog.getByLabelText('RM (kg)')).toHaveValue('58')
    expect(dialog.getByText('Estimado con 50 kg × 5')).toBeInTheDocument()
    expect(dialog.getByText('Tu carga (75%) va a ser de 42,5 kg.')).toBeInTheDocument()
    // just opened, the sheet ignores "Guardar RM"
    await new Promise((done) => setTimeout(done, DOUBLE_TAP_MS))
    await user.click(dialog.getByRole('button', { name: 'Guardar RM' }))

    expect(await squatCard.findByRole('button', { name: 'Serie 1, la que sigue: 42,5 kg por 5' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await user.click(squatCard.getByRole('button', { name: /Serie 1, la que sigue/ }))
    await waitFor(async () => expect((await squatLogs()).map((l) => l.weightKg)).toEqual([42.5]))
  })

  test.each(['list', 'forExercise'] as const)(
    'si falla maxes.%s, al tildar se registran los mismos kilos que muestra la casilla', async (method) => {
      await addMax('Back Squat', 61)
      const earlier = await earlierSession()
      await log(squat, 1, { weightKg: 50, doneAt: '2026-10-06T10:00:00.000Z' }, earlier)
      vi.spyOn(repos.maxes, method).mockRejectedValue(new Error('base rota'))
      const { user } = renderDay()
      const set = within(await card('Back Squat')).getByRole('button', { name: /Serie 1, la que sigue/ })
      const shown = Number(/(\d+) kg/.exec(set.getAttribute('aria-label')!)![1])
      await user.click(set)
      await waitFor(async () => expect((await squatLogs()).filter((l) => l.sessionId === session.id).map((l) => l.weightKg)).toEqual([shown]))
    })

  test('editar una serie sin hacer arranca con los kilos calculados', async () => {
    await addMax('Back Squat', 61)
    renderDay()
    const squatCard = within(await card('Back Squat'))
    fireEvent.pointerDown(squatCard.getByRole('button', { name: /Serie 2/ }))
    expect(await screen.findByRole('dialog', {}, { timeout: 2000 })).toBeInTheDocument()
    expect(screen.getByLabelText('Peso (kg)')).toHaveValue('45')
  })

  describe('un porcentaje por serie', () => {
    const logged = async (item: RoutineItem) => (await repos.sessions.logsForSession(session.id))
      .filter((l) => l.itemId === item.id).sort((a, b) => a.setNumber - b.setNumber).map((l) => l.weightKg)

    beforeEach(() => load(squat, '70/75/80%'))

    test('muestra los kilos en cada casilla y la lista en el encabezado', async () => {
      await addMax('Back Squat', 61)
      renderDay()
      const squatCard = within(await card('Back Squat'))
      expect(squatCard.getByText('70/75/80% de tu RM de 61 kg').previousSibling).toHaveTextContent(/^42,5 · 45 · 50 kg$/)
      expect(squatCard.getByRole('button', { name: 'Serie 1, la que sigue: 42,5 kg por 5' })).toBeInTheDocument()
      expect(squatCard.getByRole('button', { name: 'Serie 2: 45 kg por 5' })).toBeInTheDocument()
      expect(squatCard.getByRole('button', { name: 'Serie 3: 50 kg por 5' })).toBeInTheDocument()
    })

    test('tildar la 3 antes que la 1 registra el peso de cada serie', async () => {
      await addMax('Back Squat', 61)
      const { user } = renderDay()
      const squatCard = within(await card('Back Squat'))
      await user.click(squatCard.getByRole('button', { name: 'Serie 3: 50 kg por 5' }))
      await waitFor(async () => expect(await logged(squat)).toEqual([50]))
      await user.click(squatCard.getByRole('button', { name: /Serie 1, la que sigue: 42,5 kg/ }))
      await waitFor(async () => expect(await logged(squat)).toEqual([42.5, 50]))
    })

    test('en un par, cada vuelta usa el porcentaje de esa vuelta en cada ejercicio', async () => {
      await load(jump, '50/60%')
      await addMax('Back Squat', 61)
      await addMax('Box Jump', 100)
      renderDay()
      const jumpCard = within(await card('Box Jump'))
      expect(jumpCard.getByRole('button', { name: /Serie 1.*: 50 kg por 3/ })).toBeInTheDocument()
      expect(jumpCard.getByRole('button', { name: 'Serie 2: 60 kg por 3' })).toBeInTheDocument()
      // there is one extra set: it uses the last one
      expect(jumpCard.getByRole('button', { name: 'Serie 3: 60 kg por 3' })).toBeInTheDocument()
      expect(within(await card('Back Squat')).getByRole('button', { name: 'Serie 2: 45 kg por 5' })).toBeInTheDocument()
    })

    test('cambiar el RM mueve solo las series sin hacer', async () => {
      await addMax('Back Squat', 61)
      await log(squat, 1, { weightKg: 42.5 })
      renderDay()
      const squatCard = within(await card('Back Squat'))
      await addMax('Back Squat', 64)
      expect(await squatCard.findByRole('button', { name: 'Serie 2: 47,5 kg por 5' })).toBeInTheDocument()
      expect(squatCard.getByRole('button', { name: 'Serie 1 hecha: 42,5 kg por 5' })).toBeInTheDocument()
    })

    test('sin RM muestra el texto escrito', async () => {
      renderDay()
      const squatCard = within(await card('Back Squat'))
      expect(squatCard.getByText('Objetivo 70/75/80%')).toBeInTheDocument()
      expect(squatCard.getByRole('button', { name: 'Cargar RM' })).toBeInTheDocument()
    })
  })

  test('la alternativa usa su propio RM', async () => {
    await addMax('Back Squat', 61)
    await repos.sessions.setOverrides(session.id, swap(session.overrides, squat.id, 'Front Squat'))
    const { user } = renderDay()
    const front = within(await card('Front Squat'))
    expect(front.getByText('Falta tu RM para calcular los kilos')).toBeInTheDocument()
    await user.click(front.getByRole('button', { name: 'Cargar RM' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Tu RM de Front Squat' }))
    await user.type(dialog.getByLabelText('RM (kg)'), '40')
    // just opened, the sheet ignores "Guardar RM"
    await new Promise((done) => setTimeout(done, DOUBLE_TAP_MS))
    await user.click(dialog.getByRole('button', { name: 'Guardar RM' }))
    expect(await front.findByText('75% de tu RM de 40 kg')).toBeInTheDocument()
  })

  test('por semanas sin duración en la rutina, vale la semana 1', async () => {
    await load(squat, 'Sem 1-2: 75%')
    await addMax('Back Squat', 100)
    renderDay()
    expect(await within(await card('Back Squat')).findByText('75% de tu RM de 100 kg')).toBeInTheDocument()
  })

  test('sin semana elegida y ya entrenada, los kilos son los de la semana propuesta por fecha', async () => {
    await load(squat, 'Sem 1-2: 50% · Sem 3-4: 80%')
    await repos.routines.setDuration(tree.routine.id, 6)
    await db.routines.update(tree.routine.id, { activatedAt: daysAgo(15), currentWeek: undefined })
    await earlierSession()
    await db.setLogs.add({
      id: 'antes', sessionId: (await db.sessions.filter((s) => s.id !== session.id).first())!.id, exerciseName: 'Back Squat',
      exerciseKey: 'back squat', setNumber: 1, reps: 5, doneAt: daysAgo(8), createdAt: daysAgo(8), updatedAt: daysAgo(8),
    })
    await addMax('Back Squat', 100)
    renderDay()
    expect(await within(await card('Back Squat')).findByText('80% de tu RM de 100 kg')).toBeInTheDocument()
  })

  test('la semana es la elegida en la rutina: al cambiarla cambian los kilos, y no la fecha de la sesión', async () => {
    await load(squat, 'Sem 1: 50% · Sem 2-4: 80%')
    await db.routines.update(tree.routine.id, { activatedAt: daysAgo(30) })
    await db.sessions.update(session.id, { startedAt: daysAgo(9) })
    await addMax('Back Squat', 100)
    renderDay()
    const squatCard = within(await card('Back Squat'))
    expect(await squatCard.findByText('50% de tu RM de 100 kg')).toBeInTheDocument()
    await repos.routines.setWeek(tree.routine.id, 2)
    expect(await squatCard.findByText('80% de tu RM de 100 kg')).toBeInTheDocument()
    expect(squatCard.getByRole('button', { name: 'Serie 1, la que sigue: 80 kg por 5' })).toBeInTheDocument()
  })

  test('un rango muestra los dos y precarga el más bajo', async () => {
    await load(squat, '70-75%')
    await addMax('Back Squat', 61)
    renderDay()
    const squatCard = within(await card('Back Squat'))
    expect(squatCard.getByText('42,5 a 45 kg')).toBeInTheDocument()
    expect(squatCard.getByRole('button', { name: /Serie 1, la que sigue: 42,5 kg/ })).toBeInTheDocument()
  })

  test('el ejercicio de transferencia usa sus colores', async () => {
    await load(jump, '50%')
    await addMax('Box Jump', 40)
    renderDay()
    const jumpCard = within(await card('Box Jump'))
    const detail = jumpCard.getByText('50% de tu RM de 40 kg')
    expect(detail).toHaveClass('text-powersoft')
    expect(detail.previousSibling).toHaveTextContent(/^20 kg$/)
    expect(detail.previousSibling).toHaveClass('text-power')
  })

  test('si los RM no se pueden leer, el día abre igual y precarga como siempre', async () => {
    vi.spyOn(repos.maxes, 'list').mockRejectedValue(new Error('base rota'))
    vi.spyOn(repos.maxes, 'forExercise').mockRejectedValue(new Error('base rota'))
    const { user } = renderDay()
    const squatCard = within(await card('Back Squat'))
    await user.click(squatCard.getByRole('button', { name: 'Serie 1, la que sigue: 5 repeticiones' }))
    await waitFor(async () => expect(await squatLogs()).toHaveLength(1))
  })

  test('la hoja se cierra si cambia la sesión abierta', async () => {
    const { user } = renderDay()
    await user.click(await within(await card('Back Squat')).findByRole('button', { name: 'Cargar RM' }))
    await screen.findByRole('dialog')
    await repos.sessions.finish(session.id, {})
    await repos.sessions.start(tree.routine.id, tree.days[0].id)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })
})

describe('carreras', () => {
  test('ofrece anotar una arriba de "Terminar sesión"', async () => {
    renderDay()
    const link = await screen.findByRole('link', { name: 'Anotar carrera' })
    expect(link).toHaveAttribute('href', '/correr/nueva?de=dia')
    expect(link.compareDocumentPosition(screen.getByRole('link', { name: 'Terminar sesión' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test.each([
    [{}, 'Hecho'],
    [{ reps: 4 }, '– · 4'],
  ])('las series sin valores de la última vez: con %o en la segunda dice "%s"', async (second, shown) => {
    const earlier = await earlierSession()
    await log(mobility, 1, { reps: undefined, doneAt: '2026-10-06T10:00:00.000Z' }, earlier)
    await log(mobility, 2, { reps: undefined, doneAt: '2026-10-06T10:01:00.000Z', ...second }, earlier)
    renderDay()
    const date = formatShortDate('2026-10-06T10:00:00.000Z')
    expect(await screen.findByText(`La vez anterior (${date}): ${shown}`)).toBeInTheDocument()
  })

  test('después de una vez tildada sin valores, precarga y tilda con los kilos de la anterior', async () => {
    const weighted = await earlierSession()
    await log(press, 1, { weightKg: 30, reps: 8, doneAt: '2026-09-29T10:00:00.000Z' }, weighted)
    const ticked = await earlierSession()
    await log(press, 1, { reps: undefined, doneAt: '2026-10-06T10:00:00.000Z' }, ticked)
    await finish(mobility)
    await finish(squat)
    await finish(jump)
    const { user } = renderDay()

    const set = await within(await card('Press Militar')).findByRole('button', { name: 'Serie 1, la que sigue: 30 kg por 8' })
    // what is shown about the previous time is still the latest one, even if it has no values
    expect(screen.getByText(`La vez anterior (${formatShortDate('2026-10-06T10:00:00.000Z')}): Hecho`)).toBeInTheDocument()
    await user.click(set)
    await waitFor(async () => expect((await repos.sessions.logsForSession(session.id)).filter((l) => l.itemId === press.id))
      .toMatchObject([{ setNumber: 1, weightKg: 30, reps: 8 }]))
  })
})
