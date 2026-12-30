import { expect, test } from 'vitest'
import type { CustomDraft } from './customFood'
import { applyReading, type LabelResult } from './labelReading'

const written: CustomDraft = { name: 'Turroncito', basis: 'portion', measure: 'g', portion: '30', kcal: '132', protein: '2' }
const reading = (over: Partial<LabelResult> = {}): LabelResult => ({
  name: 'Galletitas de ejemplo', basis: 'portion', measure: 'g', portion: 30, kcal: 135, protein: 2, mismatch: false, ...over,
})

test('reemplaza juntos base, medida, porción, calorías y proteínas', () => {
  const { draft, unread } = applyReading(written, reading({ basis: 'hundred', measure: 'ml', portion: null, kcal: 45, protein: null }))
  expect(draft).toEqual({ name: 'Turroncito', basis: 'hundred', measure: 'ml', portion: '', kcal: '45', protein: '' })
  expect(unread).toEqual(['portion', 'protein'])
})

test.each([
  ['', 'Galletitas de ejemplo'],
  ['   ', 'Galletitas de ejemplo'],
  ['Turroncito', 'Turroncito'],
])('el nombre solo si estaba vacío: «%s»', (name, expected) => {
  expect(applyReading({ ...written, name }, reading()).draft.name).toBe(expected)
})

test('sin nombre leído queda el que había', () => {
  expect(applyReading({ ...written, name: ' ' }, reading({ name: null })).draft.name).toBe(' ')
})

test('los ceros se escriben', () => {
  const zero = applyReading(written, reading({ kcal: 0 }))
  expect(zero.draft.kcal).toBe('0')
  expect(zero.unread).toEqual([])
  expect(applyReading(written, reading({ kcal: 119.5 })).draft.kcal).toBe('119,5')
})
