import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import HowToSheet from './HowToSheet'
import { Day } from '../app/routes/Day'
import { repos, renderScreen, resetDb } from '../test/renderScreen'
import { swap } from '../domain/overrides'

afterEach(() => vi.unstubAllGlobals())

const reducedMotion = (matches: boolean) => vi.stubGlobal('matchMedia', () => ({ matches }))

describe('HowToSheet', () => {
  test("shows the name, the figure, the phase, the cautions and the routine's note", () => {
    render(<HowToSheet name="Back Squat" note="Excéntrico 3 seg" onClose={vi.fn()} />)
    const dialog = within(screen.getByRole('dialog', { name: 'Cómo se hace' }))
    expect(dialog.getByRole('heading', { name: 'Back Squat' })).toBeInTheDocument()
    expect(dialog.getByRole('img', { name: 'Dibujo de Back Squat' })).toBeInTheDocument()
    expect(dialog.getByText('Bajá en 3 segundos')).toBeInTheDocument()
    expect(dialog.getByRole('heading', { name: 'Cuidados' })).toBeInTheDocument()
    expect(dialog.getAllByRole('listitem')).toHaveLength(3)
    expect(dialog.getByText('Nota de tu rutina')).toBeInTheDocument()
    expect(dialog.getByText('Excéntrico 3 seg')).toBeInTheDocument()
  })

  test.each([
    ['Frog stretch', 'Visto desde arriba'],
    ['CARs de tobillo', 'Primer plano del pie'],
  ])('%s says where it is seen from', (name, label) => {
    render(<HowToSheet name={name} onClose={vi.fn()} />)
    expect(screen.getByText(label)).toBeInTheDocument()
  })

  test('a side view has no label', () => {
    render(<HowToSheet name="Back Squat" onClose={vi.fn()} />)
    expect(screen.queryByText(/Visto desde|Primer plano/)).not.toBeInTheDocument()
  })

  test('can be paused and watched again', async () => {
    const user = userEvent.setup()
    render(<HowToSheet name="Back Squat" onClose={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Pausar' }))
    await user.click(screen.getByRole('button', { name: 'Ver movimiento' }))
    expect(screen.getByRole('button', { name: 'Pausar' })).toBeInTheDocument()
  })

  test('with reduced motion it starts still', () => {
    reducedMotion(true)
    const frames = vi.spyOn(window, 'requestAnimationFrame')
    render(<HowToSheet name="Back Squat" onClose={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Ver movimiento' })).toBeInTheDocument()
    expect(frames).not.toHaveBeenCalled()
    frames.mockRestore()
  })

  test('on closing the bottom sheet the animation stops', () => {
    const cancel = vi.spyOn(window, 'cancelAnimationFrame')
    const { unmount } = render(<HowToSheet name="Back Squat" onClose={vi.fn()} />)
    cancel.mockClear()
    unmount()
    expect(cancel).toHaveBeenCalled()
    cancel.mockRestore()
  })

  test('an exercise that is held does not offer to pause', () => {
    render(<HowToSheet name="Spanish Squat isométrico (banda detrás de las rodillas)" onClose={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /Pausar|Ver movimiento/ })).not.toBeInTheDocument()
  })

  test('without a figure it says so and shows the note', async () => {
    const onClose = vi.fn()
    const user = userEvent.setup()
    render(<HowToSheet name="Remo invertido en anillas" note="Lumbar neutra" onClose={onClose} />)
    expect(screen.getByText('Todavía no hay dibujo de este ejercicio.')).toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    expect(screen.getByText('Lumbar neutra')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cerrar' }))
    expect(onClose).toHaveBeenCalled()
  })
})

describe('how to do it from the day', () => {
  beforeEach(async () => {
    await resetDb()
    const routine = await repos.routines.importDraft({
      days: [{
        name: 'Lunes',
        items: [{ block: 'Fuerza', name: 'Box Jump al cajón', sets: 3, reps: '3', notes: 'Bajar caminando', alternatives: [{ name: 'Back Squat' }] }],
      }],
    }, 'Rutina')
    const tree = (await repos.routines.getTree(routine.id))!
    await repos.sessions.start(routine.id, tree.days[0].id)
  })

  const open = async (exercise: string) => {
    const session = (await repos.sessions.getOpen())!
    const { user } = renderScreen(`/dia/${session.dayId}`, { '/dia/:dayId': <Day /> })
    await user.click(within(await screen.findByRole('article', { name: exercise })).getByRole('button', { name: 'Cómo se hace' }))
    return within(await screen.findByRole('dialog', { name: 'Cómo se hace' }))
  }

  test("opens the exercise's bottom sheet", async () => {
    const dialog = await open('Box Jump al cajón')
    expect(dialog.getByRole('img', { name: 'Dibujo de Box Jump al cajón' })).toBeInTheDocument()
    expect(dialog.getByText('Nota de tu rutina')).toBeInTheDocument()
  })

  test("with the exercise swapped it shows the alternative's figure and says whose note it is", async () => {
    const session = (await repos.sessions.getOpen())!
    const tree = (await repos.routines.getTree(session.routineId))!
    await repos.sessions.setOverrides(session.id, swap(session.overrides, tree.days[0].items[0].id, 'Back Squat'))
    const dialog = await open('Back Squat')
    expect(dialog.getByRole('img', { name: 'Dibujo de Back Squat' })).toBeInTheDocument()
    expect(dialog.getByText('Nota de tu rutina para Box Jump al cajón')).toBeInTheDocument()
  })
})
