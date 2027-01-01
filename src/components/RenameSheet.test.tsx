import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RenameSheet } from './RenameSheet'
import type { RenameQuestion } from '../data/repositories'
import { DOUBLE_TAP_MS } from '../lib/touch'

const place = (day: string, routineId = 'r1') => ({ routineId, routine: routineId, day })
const base: RenameQuestion = {
  kind: 'ask', from: 'Sentadila', to: 'Sentadilla', current: 'Sentadilla',
  places: [place('Lunes'), place('Jueves'), place('Viernes', 'r2')],
  old: { sessions: 12, maxKg: 80 }, next: { sessions: 0 }, joinedMaxKg: 80,
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-28T10:00:00.000Z'))
})
afterEach(() => vi.useRealTimers())

function show(question: Partial<RenameQuestion> = {}) {
  const handlers = { onAnswer: vi.fn(), onClose: vi.fn() }
  render(<RenameSheet question={{ ...base, ...question }} routineId="r1" {...handlers} />)
  const user = userEvent.setup()
  const later = () => vi.setSystemTime(new Date(Date.now() + DOUBLE_TAP_MS + 1))
  return { user, later, dialog: within(screen.getByRole('dialog')), ...handlers }
}

describe('the name changes', () => {
  test('asks whether it is the same one, with what it has logged and where it changes', () => {
    const { dialog } = show()
    expect(dialog.getByRole('heading', { name: 'Cambiaste el nombre' })).toBeInTheDocument()
    expect(dialog.getByText('"Sentadila" ahora es "Sentadilla".')).toBeInTheDocument()
    expect(dialog.getByText('¿Es el mismo ejercicio?')).toBeInTheDocument()
    expect(dialog.getByText('Tiene 12 sesiones y un RM de 80 kg.')).toBeInTheDocument()
    expect(dialog.getByText('Se cambia en 3 lugares: Lunes, Jueves y 1 rutina más.')).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: /Sí, solo cambia el nombre/ })).toHaveTextContent('Conserva historial, RM y dibujo.')
    expect(dialog.getByRole('button', { name: /No, es otro ejercicio/ })).toHaveTextContent('"Sentadilla" arranca de cero.')
  })

  test('with nothing logged and a single place it omits those lines', () => {
    const { dialog } = show({ old: { sessions: 0 }, places: [place('Lunes')] })
    expect(dialog.queryByText(/Tiene/)).not.toBeInTheDocument()
    expect(dialog.queryByText(/Se cambia en/)).not.toBeInTheDocument()
  })

  test('a double tap on "Guardar cambios" does not answer', async () => {
    const { user, later, dialog, onAnswer } = show()
    await user.click(dialog.getByRole('button', { name: /Sí, solo/ }))
    expect(onAnswer).not.toHaveBeenCalled()
    later()
    await user.click(dialog.getByRole('button', { name: /Sí, solo/ }))
    await user.click(dialog.getByRole('button', { name: /No, es otro/ }))
    expect(onAnswer.mock.calls).toEqual([[true], [false]])
  })

  test('cancelling closes without answering', async () => {
    const { user, dialog, onAnswer, onClose } = show()
    await user.click(dialog.getByRole('button', { name: 'Cancelar' }))
    expect(onClose).toHaveBeenCalled()
    expect(onAnswer).not.toHaveBeenCalled()
  })
})

describe('the new name already has history', () => {
  const taken = {
    from: 'Press inclinadoo', to: 'Press inclinado', old: { sessions: 2 }, next: { sessions: 8, maxKg: 60 }, joinedMaxKg: 60,
  }

  test('warns before joining', () => {
    const { dialog } = show(taken)
    expect(dialog.getByRole('heading', { name: 'Ya tenés "Press inclinado"' })).toBeInTheDocument()
    expect(dialog.getByText('Tiene 8 sesiones y un RM de 60 kg.')).toBeInTheDocument()
    expect(dialog.getByText('"Press inclinadoo" tiene 2 sesiones.')).toBeInTheDocument()
    expect(dialog.getByText('Se cambia en 3 lugares.')).toBeInTheDocument()
    expect(dialog.getByText('Si los juntás se ven como uno solo. Vale el RM cargado más nuevo: 60 kg. Podés separarlos después.')).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: 'Juntar los historiales' })).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: /No, es otro ejercicio/ })).toHaveTextContent('"Press inclinado" sigue con su historial.')
  })

  test('says when the old name has nothing on this phone', () => {
    const { dialog } = show({ ...taken, old: { sessions: 0 } })
    expect(dialog.getByText('"Press inclinadoo" no tiene nada anotado en este teléfono.')).toBeInTheDocument()
  })
})

test('with a previous name of another exercise it only lets you join or cancel', async () => {
  const { user, later, dialog, onAnswer } = show({ kind: 'reserved', to: 'Press', current: 'Press inclinado' })
  expect(dialog.getByRole('heading', { name: 'Ese nombre ya se usó' })).toBeInTheDocument()
  expect(dialog.getByText('"Press" es como se llamaba antes "Press inclinado". Podés juntarlos y queda "Press inclinado", o cancelar y elegir otro nombre.')).toBeInTheDocument()
  expect(dialog.getByText('Se cambia en 3 lugares.')).toBeInTheDocument()
  expect(dialog.getAllByRole('button').map((b) => b.textContent)).toEqual(['Juntar con "Press inclinado"', 'Cancelar'])
  later()
  await user.click(dialog.getByRole('button', { name: 'Juntar con "Press inclinado"' }))
  expect(onAnswer).toHaveBeenCalledWith(true)
})

describe('a bodyweight exercise', () => {
  test('states the 1RM like the rest of the app, also with 0 added weight', () => {
    const { dialog } = show({ old: { sessions: 2, maxKg: 0, totalKg: 80 } })
    expect(dialog.getByText('Tiene 2 sesiones y un RM de 0 kg de lastre (80 kg en total).')).toBeInTheDocument()
  })

  test('on joining, also the one that would apply', () => {
    const { dialog } = show({ next: { sessions: 8, maxKg: 30, totalKg: 110 }, joinedMaxKg: 30, joinedTotalKg: 110 })
    expect(dialog.getByText(/Vale el RM cargado más nuevo: 30 kg de lastre \(110 kg en total\)\./)).toBeInTheDocument()
  })
})

describe('joining one that counts bodyweight with one that does not', () => {
  const WARNING = 'Uno cuenta tu peso corporal y el otro no: juntos lo cuentan y los kilos pueden cambiar, también subir. Revisalos antes de entrenar.'
  const taken = { next: { sessions: 8, maxKg: 100 }, joinedMaxKg: 100 }

  test('warns', () => {
    expect(show({ ...taken, mixedBody: true }).dialog.getByText(WARNING)).toBeInTheDocument()
  })

  test('without a mix, it does not', () => {
    expect(show(taken).dialog.queryByText(WARNING)).not.toBeInTheDocument()
  })
})
