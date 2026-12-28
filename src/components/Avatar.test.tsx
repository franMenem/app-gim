import { expect, test } from 'vitest'
import { render } from '@testing-library/react'
import { Avatar } from './Avatar'

test('muestra la inicial en mayúscula y no la anuncia', () => {
  const { container } = render(<Avatar username="ana" size="small" />)
  expect(container.firstChild).toHaveTextContent(/^A$/)
  expect(container.firstChild).toHaveAttribute('aria-hidden', 'true')
})
