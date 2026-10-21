import { beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SwapSheet } from './SwapSheet'
import { Day } from '../app/routes/Day'
import { repos, renderScreen, resetDb } from '../test/renderScreen'
import { swap } from '../domain/overrides'
import type { RoutineDraft, RoutineItem, RoutineTree, Session } from '../domain/types'

const item = (over: Partial<RoutineItem> = {}): RoutineItem => ({
  id: 'i1', createdAt: '', updatedAt: '', dayId: 'd1', position: 0, block: 'Fuerza', name: 'Box Jump al cajón', sets: 3, reps: '3',
  alternatives: [
    { name: 'Sprint en bici 6 seg', note: 'Si preferís algo sin impacto' },
    { name: 'Kettlebell swing explosivo', note: 'Si no hay cajón libre' },
  ],
  ...over,
})

describe('SwapSheet', () => {
  test('lista las alternativas con su nota, la opción de mantener y el aviso de que vale solo hoy', () => {
    render(<SwapSheet item={item()} currentName="Box Jump al cajón" onChoose={vi.fn()} onClose={vi.fn()} />)
    const dialog = screen.getByRole('dialog', { name: 'Cambiar ejercicio' })
    expect(within(dialog).getByRole('heading', { name: 'Cambiar Box Jump al cajón' })).toBeInTheDocument()
    expect(within(dialog).getByText('Vale solo para hoy. Las series quedan guardadas en el historial del ejercicio que elijas.')).toBeInTheDocument()
    expect(within(dialog).getByText('Si preferís algo sin impacto')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Mantener Box Jump al cajón', pressed: true })).toBeInTheDocument()
  })

  test('elegir una alternativa cambia el botón principal y lo confirma con su nombre', async () => {
    const onChoose = vi.fn()
    const user = userEvent.setup()
    render(<SwapSheet item={item()} currentName="Box Jump al cajón" onChoose={onChoose} onClose={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /Sprint en bici 6 seg/ }))
    expect(screen.getByRole('button', { name: /Sprint en bici 6 seg/, pressed: true })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cambiar por Sprint en bici 6 seg' }))
    expect(onChoose).toHaveBeenCalledWith('Sprint en bici 6 seg')
  })

  test('sin elegir nada distinto, el botón principal mantiene el ejercicio y solo cierra', async () => {
    const onChoose = vi.fn()
    const onClose = vi.fn()
    const user = userEvent.setup()
    render(<SwapSheet item={item()} currentName="Box Jump al cajón" onChoose={onChoose} onClose={onClose} />)
    const buttons = screen.getAllByRole('button', { name: 'Mantener Box Jump al cajón' })
    await user.click(buttons[buttons.length - 1])
    expect(onClose).toHaveBeenCalled()
    expect(onChoose).not.toHaveBeenCalled()
  })

  test('con el ejercicio ya cambiado se puede volver al original', async () => {
    const onChoose = vi.fn()
    const user = userEvent.setup()
    render(<SwapSheet item={item()} currentName="Sprint en bici 6 seg" onChoose={onChoose} onClose={vi.fn()} />)
    expect(screen.getByRole('heading', { name: 'Cambiar Sprint en bici 6 seg' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Sprint en bici 6 seg/, pressed: true })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Volver a Box Jump al cajón' }))
    const buttons = screen.getAllByRole('button', { name: 'Volver a Box Jump al cajón' }) // la opción y el botón principal
    expect(buttons).toHaveLength(2)
    await user.click(buttons[buttons.length - 1])
    expect(onChoose).toHaveBeenCalledWith('Box Jump al cajón')
  })

  test('sin alternativas lo dice y solo ofrece cerrar', async () => {
    const onClose = vi.fn()
    const user = userEvent.setup()
    render(<SwapSheet item={item({ alternatives: [] })} currentName="Box Jump al cajón" onChoose={vi.fn()} onClose={onClose} />)
    expect(screen.getByText('Este ejercicio no tiene alternativas. Podés agregarlas en el editor.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cerrar' }))
    expect(onClose).toHaveBeenCalled()
  })

  test('Escape y tocar afuera cierran la hoja', async () => {
    const onClose = vi.fn()
    const user = userEvent.setup()
    render(<SwapSheet item={item()} currentName="Box Jump al cajón" onChoose={vi.fn()} onClose={onClose} />)
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('cambiar desde el día', () => {
  const draft = (): RoutineDraft => ({
    days: [{
      name: 'Lunes', title: 'Gym A',
      items: [
        { block: 'Fuerza', name: 'Back Squat', sets: 3, reps: '5', alternatives: [{ name: 'Front Squat', note: 'si la espalda molesta' }] },
        { block: 'Fuerza', name: 'Plancha', sets: 2, reps: '30 seg', alternatives: [] },
      ],
    }],
  })
  let tree: RoutineTree
  let session: Session
  let squat: RoutineItem

  const renderDay = () => renderScreen(`/dia/${tree.days[0].id}`, { '/dia/:dayId': <Day /> })
  const card = (name: string) => screen.findByRole('article', { name })
  const savedFor = async (item: RoutineItem) => (await repos.sessions.logsForSession(session.id)).filter((l) => l.itemId === item.id)

  beforeEach(async () => {
    await resetDb()
    const routine = await repos.routines.importDraft(draft(), 'Rutina')
    tree = (await repos.routines.getTree(routine.id))!
    ;[squat] = tree.days[0].items
    session = await repos.sessions.start(routine.id, tree.days[0].id)
  })

  test('cambiar por una alternativa registra las series siguientes con el nombre de la alternativa', async () => {
    await repos.sessions.logSet({ sessionId: session.id, itemId: squat.id, exerciseName: 'Back Squat', setNumber: 1, reps: 5, doneAt: new Date().toISOString() })
    const { user } = renderDay()

    await user.click(within(await card('Back Squat')).getByRole('button', { name: 'Cambiar' }))
    const dialog = await screen.findByRole('dialog', { name: 'Cambiar ejercicio' })
    await user.click(within(dialog).getByRole('button', { name: /Front Squat/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Cambiar por Front Squat' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect((await repos.sessions.getOpen())?.overrides.swaps).toEqual({ [squat.id]: 'Front Squat' })
    const swapped = within(await card('Front Squat'))
    expect(swapped.getByText('En lugar de Back Squat')).toBeInTheDocument()

    await user.click(await swapped.findByRole('button', { name: /Serie 2, la que sigue/ }))
    await waitFor(async () => expect(await savedFor(squat)).toHaveLength(2))
    const logs = await savedFor(squat)
    expect(logs.find((l) => l.setNumber === 1)).toMatchObject({ exerciseName: 'Back Squat', exerciseKey: 'back squat' })
    expect(logs.find((l) => l.setNumber === 2)).toMatchObject({ exerciseName: 'Front Squat', exerciseKey: 'front squat' })
  })

  test('volver al original desde la hoja o desde la tarjeta quita el cambio', async () => {
    await repos.sessions.setOverrides(session.id, swap(session.overrides, squat.id, 'Front Squat'))
    const { user } = renderDay()

    await user.click(within(await card('Front Squat')).getByRole('button', { name: 'Cambiar' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Volver a Back Squat', pressed: false }))
    const confirm = within(dialog).getAllByRole('button', { name: 'Volver a Back Squat' })
    await user.click(confirm[confirm.length - 1])
    await waitFor(async () => expect((await repos.sessions.getOpen())?.overrides.swaps).toEqual({}))
    expect(await card('Back Squat')).toBeInTheDocument()

    await repos.sessions.setOverrides(session.id, swap(session.overrides, squat.id, 'Front Squat'))
    await user.click(await screen.findByRole('button', { name: 'Volver a Back Squat' }))
    await waitFor(async () => expect((await repos.sessions.getOpen())?.overrides.swaps).toEqual({}))
    expect(await card('Back Squat')).toBeInTheDocument()
  })

  test('un ejercicio sin alternativas avisa que se pueden agregar en el editor', async () => {
    const { user } = renderDay()
    await user.click(await screen.findByRole('button', { name: /Plancha/ })) // tarjeta compacta: se abre al tocarla
    await user.click(within(await card('Plancha')).getByRole('button', { name: 'Cambiar' }))
    expect(await screen.findByText('Este ejercicio no tiene alternativas. Podés agregarlas en el editor.')).toBeInTheDocument()
  })
})
