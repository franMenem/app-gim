/** How what was read from the photo of a label is poured into the form. */
import type { CustomDraft } from './customFood'
import { formatExact } from './numbers'

/** The route's response: the server's same `LabelResult`. */
export type LabelResult = { name: string | null; basis: 'portion' | 'hundred'; measure: 'g' | 'ml'
  portion: number | null; kcal: number | null; protein: number | null; mismatch: boolean }

export type UnreadField = 'portion' | 'kcal' | 'protein'
const NUMBERS: UnreadField[] = ['portion', 'kcal', 'protein']

/** Basis, measure and numbers are replaced together, so two bases never mix. The name, only if it was empty. */
export function applyReading(draft: CustomDraft, result: LabelResult): { draft: CustomDraft; unread: UnreadField[] } {
  const text = (value: number | null) => (value === null ? '' : formatExact(value))
  return {
    draft: {
      name: draft.name.trim() === '' && result.name ? result.name : draft.name,
      basis: result.basis,
      measure: result.measure,
      portion: text(result.portion),
      kcal: text(result.kcal),
      protein: text(result.protein),
    },
    unread: NUMBERS.filter((field) => result[field] === null),
  }
}
