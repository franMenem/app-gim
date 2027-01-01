import { describe, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ListCard, ListRow } from './ListCard'

const inCard = (row: React.ReactElement) => render(<><p id="notice">Hay un entrenamiento abierto.</p><ListCard>{row}</ListCard></>)

describe('ListRow', () => {
  test('is named by its label; the detail and describedBy describe it', async () => {
    const onClick = vi.fn()
    const user = userEvent.setup()
    inCard(<ListRow label="Hacer respaldo" detail="Último: hoy" describedBy="notice" onClick={onClick} />)
    const button = screen.getByRole('button', { name: 'Hacer respaldo' })
    expect(button).toHaveAccessibleDescription('Último: hoy Hay un entrenamiento abierto.')
    expect(button).not.toHaveAttribute('aria-expanded')
    await user.click(button)
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('listitem')).toContainElement(button)
  })

  test('without detail it has no description, and disabled it does not respond', async () => {
    const onClick = vi.fn()
    const user = userEvent.setup()
    inCard(<ListRow label="Salir" disabled danger onClick={onClick} />)
    const button = screen.getByRole('button', { name: 'Salir' })
    expect(button).not.toHaveAttribute('aria-describedby')
    expect(button).toBeDisabled()
    await user.click(button)
    expect(onClick).not.toHaveBeenCalled()
  })

  test('collapsible: says whether it is open and shows the content in the same row', () => {
    const view = inCard(<ListRow label="Personas" chevron expanded={false} onClick={() => {}}>{false}</ListRow>)
    expect(screen.getByRole('button', { name: 'Personas' })).toHaveAttribute('aria-expanded', 'false')
    view.unmount()

    inCard(<ListRow label="Personas" chevron expanded onClick={() => {}}><p>Lista</p></ListRow>)
    expect(screen.getByRole('button', { name: 'Personas' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('listitem')).toContainElement(screen.getByText('Lista'))
  })
})
