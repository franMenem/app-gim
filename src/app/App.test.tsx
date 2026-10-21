import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { ReposProvider } from '../data/ReposProvider'
import { App } from './App'

test('la navegación inferior lleva a cada sección', async () => {
  const user = userEvent.setup()
  render(
    <ReposProvider>
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>
    </ReposProvider>,
  )
  await user.click(screen.getByRole('link', { name: 'Mis rutinas' }))
  expect(screen.getByRole('heading', { name: 'Mis rutinas' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Mis rutinas' })).toHaveAttribute('aria-current', 'page')
})
