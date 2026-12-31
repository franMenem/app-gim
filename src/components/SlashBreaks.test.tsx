import { render } from '@testing-library/react'
import { SlashBreaks } from './SlashBreaks'

test('allows a break after each "/" without changing the text', () => {
  const { container } = render(<p><SlashBreaks text="Objetivo 70/75/80%" /></p>)
  const paragraph = container.querySelector('p')!
  expect(paragraph.textContent).toBe('Objetivo 70/75/80%')
  expect(paragraph.innerHTML).toBe('Objetivo 70/<wbr>75/<wbr>80%')
})

test('without slashes it stays as plain text', () => {
  const { container } = render(<p><SlashBreaks text="75 kg" /></p>)
  expect(container.querySelector('p')!.innerHTML).toBe('75 kg')
})
