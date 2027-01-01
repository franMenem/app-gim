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

describe('set bottom sheet', () => {
  test('tapping the backdrop closes it if nothing was changed', async () => {
    const { user, backdrop, onClose } = setup()
    await user.click(backdrop)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  test('if any field was modified, tapping the backdrop does not close it; "Cancelar" does', async () => {
    const { user, backdrop, onClose } = setup()
    await user.type(screen.getByLabelText('Peso (kg)'), '5')
    await user.click(backdrop)
    expect(onClose).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  test('modifying the reps also protects it from a tap on the backdrop', async () => {
    const { user, backdrop, onClose } = setup()
    await user.clear(screen.getByLabelText('Repeticiones'))
    await user.type(screen.getByLabelText('Repeticiones'), '6')
    await user.click(backdrop)
    expect(onClose).not.toHaveBeenCalled()
  })

  test('going back to the original value lets the backdrop close it', async () => {
    const { user, backdrop, onClose } = setup()
    await user.type(screen.getByLabelText('Peso (kg)'), '5')
    await user.type(screen.getByLabelText('Peso (kg)'), '{Backspace}')
    await user.click(backdrop)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  test('the bottom sheet is anchored at the top so the keyboard does not cover "Guardar"', () => {
    const { backdrop } = setup()
    expect(backdrop).toHaveClass('items-start')
    expect(backdrop).not.toHaveClass('items-end')
  })

  test('follows the iPhone visible area (visualViewport) when the keyboard appears', () => {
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

  test('"Guardar" stays outside the scrolling area, always visible', () => {
    setup()
    const save = screen.getByRole('button', { name: 'Guardar' })
    expect(save.closest('[data-scroll]')).toBeNull()
    expect(screen.getByLabelText('Peso (kg)').closest('[data-scroll]')).not.toBeNull()
  })

  test('saves the values typed with a decimal comma', async () => {
    const { user, onSave } = setup()
    await user.clear(screen.getByLabelText('Peso (kg)'))
    await user.type(screen.getByLabelText('Peso (kg)'), '72,5')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(onSave).toHaveBeenCalledWith({ weightKg: 72.5, reps: 5 })
  })
})
