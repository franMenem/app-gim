import { render } from '@testing-library/react'
import { SlashBreaks } from './SlashBreaks'

test('permite cortar después de cada "/" sin cambiar el texto', () => {
  const { container } = render(<p><SlashBreaks text="Objetivo 70/75/80%" /></p>)
  const paragraph = container.querySelector('p')!
  expect(paragraph.textContent).toBe('Objetivo 70/75/80%')
  expect(paragraph.innerHTML).toBe('Objetivo 70/<wbr>75/<wbr>80%')
})

test('sin barras queda como texto solo', () => {
  const { container } = render(<p><SlashBreaks text="75 kg" /></p>)
  expect(container.querySelector('p')!.innerHTML).toBe('75 kg')
})
