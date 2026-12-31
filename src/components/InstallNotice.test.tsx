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

describe('notice to add to the home screen', () => {
  test('in Safari on an iPhone without the app installed (standalone === false) it shows', () => {
    nav.standalone = false
    render(<InstallNotice>{TEXT}</InstallNotice>)
    expect(screen.getByText(TEXT)).toBeInTheDocument()
  })

  test('with the app installed (standalone === true) it does not show', () => {
    nav.standalone = true
    render(<InstallNotice>{TEXT}</InstallNotice>)
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument()
  })

  test('on computers and Android (standalone does not exist) it does not show', () => {
    render(<InstallNotice>{TEXT}</InstallNotice>)
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument()
  })

  test('can be closed and the closing is remembered', async () => {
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

  test('if localStorage fails, the notice still shows and closes', async () => {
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
