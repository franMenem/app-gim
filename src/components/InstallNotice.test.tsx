import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { INSTALL_NOTICE_KEY, InstallNotice } from './InstallNotice'

const nav = navigator as unknown as Record<string, unknown>
const TEXT = 'Instalá la app: Compartir → Agregar a inicio.'

beforeEach(() => localStorage.clear())
afterEach(() => {
  Reflect.deleteProperty(nav, 'standalone')
  vi.restoreAllMocks()
})

describe('aviso para instalar en la pantalla de inicio', () => {
  test('en Safari de iPhone sin instalar (standalone === false) se muestra', () => {
    nav.standalone = false
    render(<InstallNotice>{TEXT}</InstallNotice>)
    expect(screen.getByText(TEXT)).toBeInTheDocument()
  })

  test('con la app instalada (standalone === true) no aparece', () => {
    nav.standalone = true
    render(<InstallNotice>{TEXT}</InstallNotice>)
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument()
  })

  test('en computadoras y Android (standalone no existe) no aparece', () => {
    render(<InstallNotice>{TEXT}</InstallNotice>)
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument()
  })

  test('se puede cerrar y el cierre se recuerda', async () => {
    nav.standalone = false
    const user = userEvent.setup()
    const first = render(<InstallNotice>{TEXT}</InstallNotice>)
    await user.click(screen.getByRole('button', { name: 'Cerrar aviso' }))
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument()
    expect(localStorage.getItem(INSTALL_NOTICE_KEY)).toBe('1')
    first.unmount()

    render(<InstallNotice>{TEXT}</InstallNotice>)
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument()
  })

  test('si localStorage falla, el aviso igual se muestra y se cierra', async () => {
    nav.standalone = false
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('bloqueado') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('bloqueado') })
    const user = userEvent.setup()
    render(<InstallNotice>{TEXT}</InstallNotice>)
    expect(screen.getByText(TEXT)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cerrar aviso' }))
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument()
  })
})
