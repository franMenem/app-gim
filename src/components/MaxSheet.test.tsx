import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MaxSheet } from './MaxSheet'
import { ReposProvider } from '../data/ReposProvider'
import type { Estimate } from '../domain/rm'
import { DOUBLE_TAP_MS } from '../lib/touch'
import { repos, resetDb } from '../test/renderScreen'

const estimate: Estimate = { kg: 64, weightKg: 55, reps: 5, doneAt: '2026-12-27T12:00:00.000Z', rough: false }
const ROUGH = 'Con más de 10 repeticiones el cálculo es menos preciso.'

/** Como si la hoja llevara abierta lo suficiente para responder. */
function afterDoubleTap() {
  const now = Date.now.bind(Date)
  vi.spyOn(Date, 'now').mockImplementation(() => now() + DOUBLE_TAP_MS)
}

function setup(props: Partial<React.ComponentProps<typeof MaxSheet>> = {}, { justOpened = false } = {}) {
  const onClose = vi.fn()
  const user = userEvent.setup()
  render(
    <ReposProvider repos={repos}>
      <MaxSheet exerciseName="Back Squat" targetLoads={[]} onClose={onClose} {...props} />
    </ReposProvider>,
  )
  const dialog = screen.getByRole('dialog')
  if (!justOpened) afterDoubleTap()
  return { user, onClose, dialog, backdrop: dialog.parentElement!, input: screen.getByLabelText('RM (kg)') }
}

const saved = () => repos.maxes.forExercise('back squat')
const save = () => screen.getByRole('button', { name: 'Guardar RM' })

beforeEach(resetDb)
afterEach(() => vi.restoreAllMocks())

describe('hoja del RM', () => {
  test('tiene título, explicación, foco en el campo y es un diálogo modal', () => {
    const { dialog, input } = setup()
    expect(dialog).toHaveAccessibleName('Tu RM de Back Squat')
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(screen.getByText('Es el peso máximo que podés levantar una sola vez. Usá los mismos kilos que anotás en las series. Si no lo sabés, usá el estimado: no hace falta probar tu máximo.')).toBeInTheDocument()
    expect(input).toHaveFocus()
    expect(input).toHaveValue('')
    expect(screen.queryByText(/Estimado con/)).not.toBeInTheDocument()
  })

  test('con propuesta trae el estimado, aunque ya haya un RM', () => {
    const { input } = setup({ estimate, currentKg: 61 })
    expect(input).toHaveValue('64')
    expect(screen.getByText('Estimado con 55 kg × 5')).toBeInTheDocument()
    expect(screen.queryByText(ROUGH)).not.toBeInTheDocument()
  })

  test('una estimación con muchas repeticiones avisa que es menos precisa', () => {
    setup({ estimate: { ...estimate, reps: 12, rough: true } })
    expect(screen.getByText('Estimado con 55 kg × 12')).toBeInTheDocument()
    expect(screen.getByText(ROUGH)).toBeInTheDocument()
  })

  test('sin estimación trae el RM vigente con coma', () => {
    const { input } = setup({ currentKg: 72.5 })
    expect(input).toHaveValue('72,5')
  })

  test.each(['', 'abc', '0', '1001'])('%j no se guarda', async (text) => {
    const { user, input, onClose } = setup()
    if (text) await user.type(input, text)
    await user.click(save())
    expect(screen.getByRole('alert')).toHaveTextContent('Escribí el RM con números, por ejemplo 72,5.')
    expect(await saved()).toEqual([])
    expect(onClose).not.toHaveBeenCalled()
  })

  test('guardar el estimado sin tocarlo lo marca como estimado y cierra', async () => {
    const { user, onClose } = setup({ estimate })
    await user.click(save())
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(await saved()).toMatchObject([{ exerciseName: 'Back Squat', weightKg: 64, source: 'estimated' }])
  })

  test('cambiar el número lo marca como a mano', async () => {
    const { user, input, onClose } = setup({ estimate })
    await user.clear(input)
    await user.type(input, '66,5')
    await user.click(save())
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(await saved()).toMatchObject([{ weightKg: 66.5, source: 'manual' }])
  })

  test('acepta 1000', async () => {
    const { user, input, onClose } = setup()
    await user.type(input, '1000')
    await user.click(save())
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect((await saved())[0].weightKg).toBe(1000)
  })

  test('un toque doble guarda una sola fila', async () => {
    const { user, onClose } = setup({ estimate })
    await user.dblClick(save())
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 50))
    expect(await saved()).toHaveLength(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  test('recién abierta ignora guardar y el toque afuera: es el segundo toque del gesto que la abrió', async () => {
    const { user, onClose, backdrop } = setup({ estimate }, { justOpened: true })
    await user.click(save())
    await user.click(backdrop)
    await new Promise((r) => setTimeout(r, 50))
    expect(await saved()).toEqual([])
    expect(onClose).not.toHaveBeenCalled()
    afterDoubleTap()
    await user.click(save())
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(await saved()).toHaveLength(1)
  })

  test.each(['61', '61,0'])('guardar el RM vigente sin cambiarlo (%s) solo cierra: no crea otra fila', async (typed) => {
    const { user, input, onClose } = setup({ currentKg: 61 })
    await user.clear(input)
    await user.type(input, typed)
    await user.click(save())
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(await saved()).toEqual([])
  })

  test('si no se puede guardar avisa, no se cierra y deja reintentar', async () => {
    const add = vi.spyOn(repos.maxes, 'add').mockRejectedValueOnce(new Error('sin espacio'))
    const { user, onClose } = setup({ estimate })
    await user.click(save())
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo guardar el RM. Probá de nuevo.')
    expect(onClose).not.toHaveBeenCalled()
    await user.click(save())
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(add).toHaveBeenCalledTimes(2)
  })

  test('muestra el efecto en la carga y lo actualiza mientras se escribe', async () => {
    const { user, input } = setup({ estimate, currentKg: 61, targetLoads: ['Sem 1-2: 75%'], week: 1 })
    expect(screen.getByText('Tu carga de esta semana (75%) pasa de 45 a 47,5 kg.')).toBeInTheDocument()
    await user.clear(input)
    expect(screen.queryByText(/Tu carga/)).not.toBeInTheDocument()
    await user.type(input, '80')
    expect(screen.getByText('Tu carga de esta semana (75%) pasa de 45 a 60 kg.')).toBeInTheDocument()
    await user.clear(input)
    await user.type(input, '61')
    expect(screen.queryByText(/Tu carga/)).not.toBeInTheDocument()
  })

  test('al cerrarse devuelve el foco al botón que la abrió, si sigue en pantalla', async () => {
    const opener = document.body.appendChild(document.createElement('button'))
    const gone = document.body.appendChild(document.createElement('button'))
    const sheet = (
      <ReposProvider repos={repos}>
        <MaxSheet exerciseName="Back Squat" targetLoads={[]} onClose={() => undefined} />
      </ReposProvider>
    )
    opener.focus()
    render(sheet).unmount()
    expect(opener).toHaveFocus()
    gone.focus()
    const second = render(sheet)
    gone.remove()
    second.unmount()
    expect(document.body).toHaveFocus()
    opener.remove()
  })

  test('se cierra con Escape, con Cancelar y tocando afuera si no se escribió nada', async () => {
    const { user, input, backdrop, onClose } = setup({ estimate })
    await user.click(backdrop)
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    await user.click(input)
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(3)
    await user.type(input, '5')
    await user.click(backdrop)
    expect(onClose).toHaveBeenCalledTimes(3)
  })
})
