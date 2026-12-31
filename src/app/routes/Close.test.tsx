import { beforeEach, describe, expect, test, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { Close } from './Close'
import { repos, renderScreen, resetDb } from '../../test/renderScreen'
import { db } from '../../data/db'
import { swap } from '../../domain/overrides'
import { DOUBLE_TAP_MS } from '../../lib/touch'
import type { RoutineDraft, RoutineItem, RoutineTree, Session } from '../../domain/types'

const draft = (): RoutineDraft => ({
  days: [
    {
      name: 'Lunes',
      title: 'Gym A',
      items: [
        { block: 'Fuerza', name: 'Back Squat', sets: 2, reps: '5', alternatives: [] },
        { block: 'Fuerza', name: 'Box Jump', sets: 2, reps: '3', alternatives: [{ name: 'Sprint en bici' }] },
        { block: 'Core', name: 'Ab Wheel', sets: 2, reps: '8', alternatives: [] },
      ],
    },
  ],
})

let tree: RoutineTree
let session: Session
let squat: RoutineItem, jump: RoutineItem

const logAll = async (item: RoutineItem, name = item.name) => {
  for (let n = 1; n <= item.sets; n++) {
    await repos.sessions.logSet({ sessionId: session.id, itemId: item.id, exerciseName: name, setNumber: n, reps: 5, doneAt: new Date().toISOString() })
  }
}

function renderClose() {
  return renderScreen('/cierre', {
    '/cierre': <Close />,
    '/': <div>Inicio</div>,
    '/dia/:dayId': <div>Pantalla del día</div>,
  })
}

beforeEach(async () => {
  await resetDb()
  const routine = await repos.routines.importDraft(draft(), 'Rutina')
  tree = (await repos.routines.getTree(routine.id))!
  ;[squat, jump] = tree.days[0].items
  session = await repos.sessions.start(routine.id, tree.days[0].id)
  // as for someone who had already been logging those two pains
  const at = session.createdAt
  await db.injuries.bulkAdd([
    { id: 'heel', name: 'Talón', isActive: true, createdAt: at, updatedAt: at },
    { id: 'knee', name: 'Rodilla', isActive: true, createdAt: at, updatedAt: at },
  ])
})

describe('summary', () => {
  test('shows minutes, exercises done, swaps and what was left undone', async () => {
    await db.sessions.update(session.id, { startedAt: new Date(Date.now() - 86 * 60000).toISOString() })
    await repos.sessions.setOverrides(session.id, swap(session.overrides, jump.id, 'Sprint en bici'))
    await logAll(squat)
    await logAll(jump, 'Sprint en bici')
    renderClose()

    expect(await screen.findByRole('heading', { name: 'Lunes · Gym A', level: 1 })).toBeInTheDocument()
    const stats = screen.getByRole('list', { name: 'Resumen de la sesión' })
    expect(within(stats).getByText('86')).toBeInTheDocument()
    expect(within(stats).getByText('minutos')).toBeInTheDocument()
    expect(within(stats).getByText('2/3')).toBeInTheDocument()
    expect(within(stats).getByText('ejercicios')).toBeInTheDocument()
    expect(within(stats).getByText('1')).toBeInTheDocument()
    expect(within(stats).getByText('cambio')).toBeInTheDocument()
    expect(screen.getByText('Cambiaste Box Jump por Sprint en bici. Quedó sin hacer: Ab Wheel.')).toBeInTheDocument()
  })

  test('if everything was done and there were no swaps it says so', async () => {
    for (const item of tree.days[0].items) await logAll(item)
    renderClose()
    expect(await screen.findByText('Hiciste todos los ejercicios.')).toBeInTheDocument()
    expect(screen.getByText('3/3')).toBeInTheDocument()
    expect(screen.getByText('cambios')).toBeInTheDocument()
  })

  test('an exercise with only some sets done counts as not done', async () => {
    await repos.sessions.logSet({ sessionId: session.id, itemId: squat.id, exerciseName: 'Back Squat', setNumber: 1, reps: 5, doneAt: new Date().toISOString() })
    renderClose()
    expect(await screen.findByText('Quedó sin hacer: Back Squat, Box Jump, Ab Wheel.')).toBeInTheDocument()
    expect(screen.getByText('0/3')).toBeInTheDocument()
  })
})

describe('closing the session', () => {
  test('saving and finishing closes the session with heel 3 and knee 1', async () => {
    await logAll(squat)
    const { user, currentPath } = renderClose()
    await user.click(await screen.findByRole('button', { name: 'Subir dolor de talón' }))
    await user.click(screen.getByRole('button', { name: 'Subir dolor de talón' }))
    await user.click(screen.getByRole('button', { name: 'Subir dolor de talón' }))
    await user.click(screen.getByRole('button', { name: 'Subir dolor de rodilla' }))
    await user.type(screen.getByLabelText('Nota de la sesión'), 'Costó la última serie')
    await user.click(screen.getByRole('button', { name: 'Guardar y terminar' }))

    await screen.findByText('Inicio')
    expect(currentPath()).toBe('/')
    const saved = (await db.sessions.get(session.id))!
    expect(saved.finishedAt).toBeDefined()
    expect(saved).toMatchObject({ heelPain: 3, kneePain: 1, notes: 'Costó la última serie' })
    expect(await repos.sessions.getOpen()).toBeUndefined()
  })

  test('finishing without answering closes the session with no pain and no note', async () => {
    await logAll(squat)
    const { user } = renderClose()
    await user.click(await screen.findByRole('button', { name: 'Subir dolor de talón' }))
    await user.type(screen.getByLabelText('Nota de la sesión'), 'esto no se guarda')
    await user.click(screen.getByRole('button', { name: 'Terminar sin responder' }))

    await screen.findByText('Inicio')
    const saved = (await db.sessions.get(session.id))!
    expect(saved.finishedAt).toBeDefined()
    expect(saved).not.toHaveProperty('heelPain')
    expect(saved).not.toHaveProperty('kneePain')
    expect(saved).not.toHaveProperty('notes')
  })

  test('saving only one of the pains leaves the other without a value', async () => {
    await logAll(squat)
    const { user } = renderClose()
    await user.click(await screen.findByRole('button', { name: 'Bajar dolor de rodilla' }))
    await user.click(screen.getByRole('button', { name: 'Guardar y terminar' }))
    await screen.findByText('Inicio')
    const saved = (await db.sessions.get(session.id))!
    expect(saved.kneePain).toBe(0)
    expect(saved).not.toHaveProperty('heelPain')
  })

  test('tapping twice in a row closes the session only once', async () => {
    await logAll(squat)
    const { user } = renderClose()
    const button = await screen.findByRole('button', { name: 'Terminar sin responder' })
    await user.dblClick(button)
    await screen.findByText('Inicio')
    expect((await db.sessions.toArray()).filter((s) => s.finishedAt)).toHaveLength(1)
  })

  test('finishing clears a rest that was left saved', async () => {
    await logAll(squat)
    await repos.meta.set('restEndAt', new Date(Date.now() + 60000).toISOString())
    const { user } = renderClose()
    await user.click(await screen.findByRole('button', { name: 'Terminar sin responder' }))
    await screen.findByText('Inicio')
    expect(await repos.meta.get('restEndAt')).toBeUndefined()
  })

  test('closing with sets pending deletes no completed set', async () => {
    await logAll(squat)
    const { user } = renderClose()
    await user.click(await screen.findByRole('button', { name: 'Terminar sin responder' }))
    await screen.findByText('Inicio')
    expect(await repos.sessions.logsForSession(session.id)).toHaveLength(squat.sets)
  })

  test('finishing records the week that was being viewed', async () => {
    await repos.routines.setDuration(tree.routine.id, 6)
    await repos.routines.setWeek(tree.routine.id, 3)
    await logAll(squat)
    const { user } = renderClose()
    await user.click(await screen.findByRole('button', { name: 'Terminar sin responder' }))
    await screen.findByText('Inicio')
    expect((await db.sessions.get(session.id))?.week).toBe(3)
  })

  test('without an open session it goes back home and does not show the summary while loading', async () => {
    await repos.sessions.finish(session.id, {})
    renderClose()
    expect(screen.queryByText('Inicio')).not.toBeInTheDocument()
    expect(await screen.findByText('Inicio')).toBeInTheDocument()
  })

  test('the back button leads to the day', async () => {
    const { user, currentPath } = renderClose()
    await user.click(await screen.findByRole('link', { name: 'Volver al día' }))
    expect(currentPath()).toBe(`/dia/${tree.days[0].id}`)
    expect(await repos.sessions.getOpen()).toBeDefined()
  })
})

describe('heel and knee pain', () => {
  test('starts empty with "—" and fills on tapping; the labels follow the scale', async () => {
    await logAll(squat)
    const { user } = renderClose()
    const heel = within(await screen.findByRole('group', { name: 'Talón' }))
    expect(heel.getByText('—')).toBeInTheDocument()
    expect(heel.getByText('Sin responder')).toBeInTheDocument()

    const up = heel.getByRole('button', { name: 'Subir dolor de talón' })
    const labels = ['Casi nada', 'Casi nada', 'Molestia leve', 'Molestia leve', 'Molestia moderada', 'Molestia moderada', 'Dolor fuerte', 'Dolor fuerte', 'Dolor muy fuerte', 'Dolor muy fuerte']
    for (let n = 1; n <= 10; n++) {
      await user.click(up)
      expect(heel.getByText(String(n))).toBeInTheDocument()
      expect(heel.getByText(labels[n - 1])).toBeInTheDocument()
    }
    await user.click(heel.getByRole('button', { name: 'Bajar dolor de talón' }))
    await user.click(heel.getByRole('button', { name: 'Bajar dolor de talón' }))
    expect(heel.getByText('8')).toBeInTheDocument()
  })

  test('the stepper does not go below 0 or above 10', async () => {
    await logAll(squat)
    const { user } = renderClose()
    const knee = within(await screen.findByRole('group', { name: 'Rodilla' }))
    const down = knee.getByRole('button', { name: 'Bajar dolor de rodilla' })
    const up = knee.getByRole('button', { name: 'Subir dolor de rodilla' })

    await user.click(down)
    await user.click(down)
    await user.click(down)
    expect(knee.getByText('0')).toBeInTheDocument()
    expect(knee.getByText('Nada')).toBeInTheDocument()
    expect(down).toBeDisabled()

    for (let i = 0; i < 14; i++) await user.click(up)
    expect(knee.getByText('10')).toBeInTheDocument()
    expect(up).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Guardar y terminar' }))
    await waitFor(async () => expect((await db.sessions.get(session.id))?.kneePain).toBe(10))
  })
})

describe('session without any set', () => {
  test('instead of finishing it offers to discard it', async () => {
    renderClose()
    expect(await screen.findByText('No registraste ninguna serie')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Descartar sesión' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Guardar y terminar' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Terminar sin responder' })).not.toBeInTheDocument()
  })

  test('"Descartar sesión" deletes it and goes back home', async () => {
    const { user, currentPath } = renderClose()
    await user.click(await screen.findByRole('button', { name: 'Descartar sesión' }))
    await waitFor(() => expect(currentPath()).toBe('/'))
    expect(await repos.sessions.getOpen()).toBeUndefined()
    expect(await db.sessions.count()).toBe(0)
  })

  test('with at least one set it can be finished as usual', async () => {
    await logAll(squat)
    renderClose()
    expect(await screen.findByRole('button', { name: 'Guardar y terminar' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Descartar sesión' })).not.toBeInTheDocument()
  })

  test('if it cannot be discarded, it warns and the session stays', async () => {
    vi.spyOn(repos.sessions, 'discard').mockRejectedValue(new Error('failure'))
    const { user } = renderClose()
    await user.click(await screen.findByRole('button', { name: 'Descartar sesión' }))
    expect(await screen.findByText('No se pudo descartar la sesión. Probá de nuevo.')).toBeInTheDocument()
    expect(await repos.sessions.getOpen()).toBeDefined()
    vi.restoreAllMocks()
  })
})

describe('with another routine active', () => {
  test('summarizes and saves the session with the exercises of its own routine', async () => {
    await repos.routines.importDraft(draft(), 'Otra rutina') // remains active
    await logAll(squat)
    const { user, currentPath } = renderClose()
    expect(await screen.findByRole('heading', { name: 'Lunes · Gym A', level: 1 })).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'Resumen de la sesión' })).getByText('1/3')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Guardar y terminar' }))
    await waitFor(() => expect(currentPath()).toBe('/'))
    expect((await db.sessions.get(session.id))?.finishedAt).toBeDefined()
  })
})

describe('1RM suggestion', () => {
  const lift = async (item: RoutineItem, weightKg: number, reps = 5) => {
    await repos.sessions.logSet({ sessionId: session.id, itemId: item.id, exerciseName: item.name, setNumber: 1, weightKg, reps, doneAt: new Date().toISOString() })
  }
  const card = async (name: string) => within(await screen.findByRole('listitem', { name }))
  const cardNames = () => within(screen.getByRole('region', { name: '¿Actualizás tu RM?' })).getAllByRole('listitem').map((li) => li.getAttribute('aria-label'))
  const stored = () => db.exerciseMaxes.toArray()

  beforeEach(async () => {
    await repos.routines.updateItem({ ...squat, targetLoad: '75%' })
    // entered before today's sets, otherwise the proposal does not look at them
    await db.exerciseMaxes.add({
      id: 'viejo', exerciseName: 'Back Squat', exerciseKey: 'back squat', weightKg: 61, source: 'manual',
      setAt: '2020-01-01T00:00:00.000Z', createdAt: '2020-01-01T00:00:00.000Z', updatedAt: '2020-01-01T00:00:00.000Z',
    })
    await lift(squat, 55)
  })

  test('shows the previous 1RM and the new one, which set it comes from and how much the load changes', async () => {
    renderClose()
    const squatCard = await card('Back Squat')
    expect(squatCard.getByText('61 → 64 kg')).toBeInTheDocument()
    expect(squatCard.getByText('Estimado con 55 kg × 5')).toBeInTheDocument()
    expect(squatCard.getByText('Tu carga (75%) pasa de 45 a 47,5 kg.')).toBeInTheDocument()
    expect(screen.getByText('Los kilos de tu rutina cambian solo si actualizás.')).toBeInTheDocument()
    expect(await stored()).toHaveLength(1)
  })

  test('updating saves a single row, the card stays in place and undoing deletes it', async () => {
    await repos.routines.updateItem({ ...jump, targetLoad: '50%' })
    await lift(jump, 40)
    const { user } = renderClose()
    const squatCard = await card('Back Squat')
    expect((await card('Box Jump')).getByText('46,5 kg')).toBeInTheDocument()

    await user.dblClick(squatCard.getByRole('button', { name: 'Actualizar' }))
    expect(await squatCard.findByText('RM actualizado a 64 kg')).toBeInTheDocument()
    expect(cardNames()).toEqual(['Back Squat', 'Box Jump'])
    const rows = await stored()
    expect(rows).toHaveLength(2)
    expect(rows.find((r) => r.id !== 'viejo')).toMatchObject({ weightKg: 64, source: 'estimated', exerciseName: 'Back Squat' })

    await user.click(squatCard.getByRole('button', { name: 'Deshacer' }))
    expect(await squatCard.findByText('61 → 64 kg')).toBeInTheDocument()
    expect((await stored()).map((r) => r.id)).toEqual(['viejo'])
    expect(cardNames()).toEqual(['Back Squat', 'Box Jump'])
  })

  // on answering one, the ones below shift and the second tap of a double tap falls on them
  test.each(['Actualizar', 'Ahora no'])('a double tap on "%s" does not answer another exercise\'s card', async (first) => {
    await repos.routines.updateItem({ ...jump, targetLoad: '50%' })
    await lift(jump, 40)
    const { user } = renderClose()
    const jumpCard = await card('Box Jump')

    await user.click((await card('Back Squat')).getByRole('button', { name: first }))
    if (first === 'Actualizar') await screen.findByText('RM actualizado a 64 kg')
    const before = await stored()
    await user.click(jumpCard.getByRole('button', { name: 'Actualizar' }))
    await user.click(jumpCard.getByRole('button', { name: 'Ahora no' }))
    expect(jumpCard.getByText('46,5 kg')).toBeInTheDocument()
    expect(await stored()).toEqual(before)

    await new Promise((done) => setTimeout(done, DOUBLE_TAP_MS))
    await user.click(jumpCard.getByRole('button', { name: 'Actualizar' }))
    expect(await jumpCard.findByText('RM actualizado a 46,5 kg')).toBeInTheDocument()
  })

  test('"Ahora no" removes the card without saving anything, and with no cards the section goes away', async () => {
    const { user } = renderClose()
    await user.click((await card('Back Squat')).getByRole('button', { name: 'Ahora no' }))
    expect(screen.queryByRole('region', { name: '¿Actualizás tu RM?' })).not.toBeInTheDocument()
    expect(await stored()).toHaveLength(1)
  })

  test('if it cannot be saved it warns and lets you retry', async () => {
    const add = vi.spyOn(repos.maxes, 'add').mockRejectedValueOnce(new Error('failure'))
    const { user } = renderClose()
    const squatCard = await card('Back Squat')
    await user.click(squatCard.getByRole('button', { name: 'Actualizar' }))
    expect(await squatCard.findByRole('alert')).toHaveTextContent('No se pudo guardar el RM. Probá de nuevo.')
    await user.click(squatCard.getByRole('button', { name: 'Actualizar' }))
    expect(await squatCard.findByText('RM actualizado a 64 kg')).toBeInTheDocument()
    add.mockRestore()
  })

  test('can finish without answering', async () => {
    const { user, currentPath } = renderClose()
    await card('Back Squat')
    await user.click(screen.getByRole('button', { name: 'Terminar sin responder' }))
    await waitFor(() => expect(currentPath()).toBe('/'))
    expect(await stored()).toHaveLength(1)
  })

  test('if the 1RMs cannot be read, it suggests nothing and closing the workout still works', async () => {
    const list = vi.spyOn(repos.maxes, 'list').mockRejectedValue(new Error('failure'))
    const { user, currentPath } = renderClose()
    await user.click(await screen.findByRole('button', { name: 'Guardar y terminar' }))
    await waitFor(() => expect(currentPath()).toBe('/'))
    expect(screen.queryByText('¿Actualizás tu RM?')).not.toBeInTheDocument()
    list.mockRestore()
  })
})
