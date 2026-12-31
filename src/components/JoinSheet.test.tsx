import { beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { JoinSheet } from './JoinSheet'
import { Day } from '../app/routes/Day'
import { repos, renderScreen, resetDb } from '../test/renderScreen'
import type { RoutineDraft, RoutineItem, RoutineTree, Session } from '../domain/types'

const make = (id: string, name: string, over: Partial<RoutineItem> = {}): RoutineItem => ({
  id, createdAt: '', updatedAt: '', dayId: 'd1', position: 0, block: 'Accesorios', name, sets: 3, reps: '12', alternatives: [], ...over,
})

describe('JoinSheet', () => {
  const candidates = [
    { item: make('a', 'Leg Extension') },
    { item: make('b', 'Fondos en paralelas', { reps: '6-8' }) },
    { item: make('c', 'Press banca con barra'), blockedReason: 'Ya está en el par B' },
  ]

  test('shows the ones that can be joined and, disabled with their reason, the ones that cannot', () => {
    render(<JoinSheet baseName="Flexiones con déficit" candidates={candidates} nameOf={(i) => i.name} onJoin={vi.fn()} onClose={vi.fn()} />)
    const dialog = screen.getByRole('dialog', { name: 'Juntar con otro ejercicio' })
    expect(within(dialog).getByRole('heading', { name: 'Juntar Flexiones con déficit con…' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: /Leg Extension/ })).toHaveTextContent('3 × 12 · Accesorios')
    expect(within(dialog).getByRole('button', { name: /Fondos en paralelas/ })).toHaveTextContent('3 × 6-8')
    expect(within(dialog).getByText('Press banca con barra').closest('[aria-disabled="true"]')).toHaveTextContent('Ya está en el par B')
    expect(within(dialog).queryByRole('button', { name: /Press banca/ })).not.toBeInTheDocument()
  })

  test('the main button counts the exercises and is disabled while none is chosen', async () => {
    const onJoin = vi.fn()
    const user = userEvent.setup()
    render(<JoinSheet baseName="Flexiones" candidates={candidates} nameOf={(i) => i.name} onJoin={onJoin} onClose={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Elegí con qué juntarlo' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: /Leg Extension/ }))
    expect(screen.getByRole('button', { name: /Leg Extension/ })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'Juntar los 2 ejercicios' }))
    expect(onJoin).toHaveBeenCalledWith(['a'])
  })

  test('several can be joined and one unchecked', async () => {
    const onJoin = vi.fn()
    const user = userEvent.setup()
    render(<JoinSheet baseName="Flexiones" candidates={candidates} nameOf={(i) => i.name} onJoin={onJoin} onClose={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /Leg Extension/ }))
    await user.click(screen.getByRole('button', { name: /Fondos/ }))
    await user.click(screen.getByRole('button', { name: 'Juntar los 3 ejercicios' }))
    expect(onJoin).toHaveBeenCalledWith(['a', 'b'])
  })

  test('without candidates it says so', () => {
    render(<JoinSheet baseName="Flexiones" candidates={[]} nameOf={(i) => i.name} onJoin={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByText('No hay otros ejercicios de hoy para juntar.')).toBeInTheDocument()
  })
})

describe('joining from the day', () => {
  const draft = (): RoutineDraft => ({
    days: [{
      name: 'Lunes', title: 'Gym A',
      items: [
        { block: 'Fuerza', name: 'Back Squat', sets: 2, reps: '5', groupKey: 'A', alternatives: [] },
        { block: 'Fuerza', name: 'Box Jump', sets: 2, reps: '3', groupKey: 'A', alternatives: [] },
        { block: 'Accesorios', name: 'Press Militar', sets: 2, reps: '8', alternatives: [] },
        { block: 'Accesorios', name: 'Plancha', sets: 2, reps: '30 seg', alternatives: [] },
        { block: 'Accesorios', name: 'Remo', sets: 2, reps: '10', alternatives: [] },
      ],
    }],
  })
  let tree: RoutineTree
  let session: Session
  let squat: RoutineItem, jump: RoutineItem, press: RoutineItem, plank: RoutineItem, row: RoutineItem

  const renderDay = () => renderScreen(`/dia/${tree.days[0].id}`, { '/dia/:dayId': <Day /> })
  const card = (name: string) => screen.findByRole('article', { name })
  const logAll = async (item: RoutineItem) => {
    for (let n = 1; n <= item.sets; n++) {
      await repos.sessions.logSet({ sessionId: session.id, itemId: item.id, exerciseName: item.name, setNumber: n, reps: 5, doneAt: new Date().toISOString() })
    }
  }

  beforeEach(async () => {
    await resetDb()
    const routine = await repos.routines.importDraft(draft(), 'Rutina')
    tree = (await repos.routines.getTree(routine.id))!
    ;[squat, jump, press, plank, row] = tree.days[0].items
    session = await repos.sessions.start(routine.id, tree.days[0].id)
    await logAll(squat)
    await logAll(jump)
  })

  test('an exercise with sets done cannot be joined and it says so', async () => {
    await repos.sessions.logSet({ sessionId: session.id, itemId: plank.id, exerciseName: 'Plancha', setNumber: 1, durationSeconds: 30, doneAt: new Date().toISOString() })
    const { user } = renderDay()
    await user.click(within(await card('Press Militar')).getByRole('button', { name: 'Juntar con otro ejercicio' }))
    const dialog = await screen.findByRole('dialog', { name: 'Juntar con otro ejercicio' })

    expect(within(dialog).getByRole('button', { name: /Remo/ })).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: /Plancha/ })).not.toBeInTheDocument()
    expect(within(dialog).getByText('Plancha').closest('[aria-disabled="true"]')).toHaveTextContent('Ya empezaste este ejercicio')
    expect(within(dialog).getByText('Back Squat').closest('[aria-disabled="true"]')).toHaveTextContent('Ya está en el par A')
  })

  test('joining two exercises alternates them set by set, and "Separar" returns them to their place', async () => {
    const { user } = renderDay()
    await user.click(within(await card('Press Militar')).getByRole('button', { name: 'Juntar con otro ejercicio' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: /Remo/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Juntar los 2 ejercicios' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect((await repos.sessions.getOpen())?.overrides.joins).toEqual([[press.id, row.id]])
    expect(await screen.findByText('Superserie de hoy · solo esta sesión')).toBeInTheDocument()
    expect(screen.getByText('SUPERSERIE · VUELTA 1 DE 2')).toBeInTheDocument()

    await user.click(within(await card('Press Militar')).getByRole('button', { name: /Serie 1, la que sigue/ }))
    expect(await within(await card('Remo')).findByRole('button', { name: /Serie 1, la que sigue/ })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Separar' }))
    await waitFor(async () => expect((await repos.sessions.getOpen())?.overrides.joins).toEqual([]))
    expect(screen.queryByText('Superserie de hoy · solo esta sesión')).not.toBeInTheDocument()
    // each one goes back to its place: "Press" (with its set 1 done) is still open and "Remo" stays as a compact card
    expect(await screen.findByRole('article', { name: 'Press Militar' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Remo/ })).toHaveTextContent('2 × 10')
  })

  test('joining three exercises makes a single group and "Separar" undoes it entirely', async () => {
    const { user } = renderDay()
    await user.click(within(await card('Press Militar')).getByRole('button', { name: 'Juntar con otro ejercicio' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: /Plancha/ }))
    await user.click(within(dialog).getByRole('button', { name: /Remo/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Juntar los 3 ejercicios' }))
    await waitFor(async () => expect((await repos.sessions.getOpen())?.overrides.joins).toEqual([[press.id, plank.id, row.id]]))

    await user.click(await screen.findByRole('button', { name: 'Separar' }))
    await waitFor(async () => expect((await repos.sessions.getOpen())?.overrides.joins).toEqual([]))
  })
})
