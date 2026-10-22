import { afterEach, describe, expect, test, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SetEditor } from './SetEditor'

function setup(props: Partial<React.ComponentProps<typeof SetEditor>> = {}) {
  const onSave = vi.fn()
  const onClose = vi.fn()
  const onRemove = vi.fn()
  const user = userEvent.setup()
  render(
    <SetEditor
      title="Serie 1 · Back Squat"
      timed={false}
      initial={{ weightKg: 70, reps: 5 }}
      done={false}
      onSave={onSave}
      onClose={onClose}
      onRemove={onRemove}
      {...props}
    />,
  )
  const backdrop = screen.getByRole('dialog').parentElement!
  return { user, onSave, onClose, onRemove, backdrop }
}

afterEach(() => vi.unstubAllGlobals())

describe('hoja de la serie', () => {
  test('tocar el fondo la cierra si no se cambió nada', async () => {
    const { user, backdrop, onClose } = setup()
    await user.click(backdrop)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  test('si se modificó algún campo, tocar el fondo no la cierra; Cancelar sí', async () => {
    const { user, backdrop, onClose } = setup()
    await user.type(screen.getByLabelText('Peso (kg)'), '5')
    await user.click(backdrop)
    expect(onClose).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  test('modificar las repeticiones también la protege del toque en el fondo', async () => {
    const { user, backdrop, onClose } = setup()
    await user.clear(screen.getByLabelText('Repeticiones'))
    await user.type(screen.getByLabelText('Repeticiones'), '6')
    await user.click(backdrop)
    expect(onClose).not.toHaveBeenCalled()
  })

  test('volver al valor original la deja cerrarse con el fondo', async () => {
    const { user, backdrop, onClose } = setup()
    await user.type(screen.getByLabelText('Peso (kg)'), '5')
    await user.type(screen.getByLabelText('Peso (kg)'), '{Backspace}')
    await user.click(backdrop)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  test('la hoja va anclada arriba para que el teclado no tape Guardar', () => {
    const { backdrop } = setup()
    expect(backdrop).toHaveClass('items-start')
    expect(backdrop).not.toHaveClass('items-end')
  })

  test('sigue el área visible del iPhone (visualViewport) cuando aparece el teclado', () => {
    const listeners: Record<string, () => void> = {}
    const viewport = {
      height: 420, offsetTop: 0,
      addEventListener: (type: string, fn: () => void) => { listeners[type] = fn },
      removeEventListener: vi.fn(),
    }
    vi.stubGlobal('visualViewport', viewport)
    const { backdrop } = setup()
    expect(backdrop.style.height).toBe('420px')
    act(() => { viewport.height = 380; viewport.offsetTop = 40; listeners.resize() })
    expect(backdrop.style.height).toBe('380px')
    expect(backdrop.style.top).toBe('40px')
  })

  test('Guardar queda fuera de la zona que se desplaza, siempre visible', () => {
    setup()
    const save = screen.getByRole('button', { name: 'Guardar' })
    expect(save.closest('[data-scroll]')).toBeNull()
    expect(screen.getByLabelText('Peso (kg)').closest('[data-scroll]')).not.toBeNull()
  })

  test('guarda los valores escritos con coma', async () => {
    const { user, onSave } = setup()
    await user.clear(screen.getByLabelText('Peso (kg)'))
    await user.type(screen.getByLabelText('Peso (kg)'), '72,5')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(onSave).toHaveBeenCalledWith({ weightKg: 72.5, reps: 5 })
  })
})
