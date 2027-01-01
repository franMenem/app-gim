import { expect, test } from 'vitest'
import { render } from '@testing-library/react'
import { Avatar } from './Avatar'

test('shows the initial in uppercase and does not announce it', () => {
  const { container } = render(<Avatar username="ana" size="small" />)
  expect(container.firstChild).toHaveTextContent(/^A$/)
  expect(container.firstChild).toHaveAttribute('aria-hidden', 'true')
})
